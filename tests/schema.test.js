// 視覺化表單欄位建構器 API 測試（getFormSchema / saveFormSchema）。
// 執行：TZ=Asia/Taipei node --test tests/schema.test.js
const test = require('node:test');
const assert = require('node:assert');
const { load, FORMS, STAFF } = require('./harness');

function boot() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'], head = sh.d[0];
  h.run('staffTable_()');
  const row = n => sh.d.findIndex(r => r[0] === n) + 1, col = n => head.indexOf(n) + 1;
  [['張大明', 'admin'], ['王小明', 'wang']].forEach(([n, id]) => {
    sh.set(row(n), col('帳號'), id);
    sh.set(row(n), col('密碼'), 'pass1234');
  });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  return {
    h,
    admin: h.login('admin', 'pass1234').token,
    wang: h.login('wang', 'pass1234').token
  };
}

test('新增表單並透過 saveFormSchema 建立填寫頁、開放填寫與偵測歷史紀錄', () => {
  const { h, admin, wang } = boot();
  const list = h.api(admin, 'addFormItem', { item: 'D9', name: '消防設備月檢表（測試）', cycle: '每月', resp: '全體' });
  const created = list.find(x => x.name === '消防設備月檢表（測試）');
  assert.ok(created, '新表單應存在');
  assert.strictEqual(created.hasSchema, false);

  const init = h.api(admin, 'getFormSchema', created.no);
  assert.strictEqual(init.no, created.no);
  assert.strictEqual(init.hasRecords, false);
  assert.strictEqual(init.hasCustom, false);
  assert.ok(Array.isArray(init.schema.sections) && init.schema.sections.length === 1);
  assert.ok(Array.isArray(init.builtInPresets) && init.builtInPresets.length > 0);

  const schema = {
    sections: [
      {
        title: '基本資料',
        fields: [
          { k: 'date', label: '檢查日期', type: 'date', auto: 'today', req: true },
          { k: 'who', label: '檢查人員', type: 'staff', auto: 'me', req: true },
          { k: 'temp', label: '室溫', type: 'number', unit: '°C', min: 0, max: 50 },
          { k: 'result', label: '總評', type: 'radio', options: ['正常', '異常'], req: true },
          { k: 'fix', label: '改善措施', type: 'textarea', show: { k: 'result', eq: '異常' } }
        ]
      },
      {
        title: '檢查項目',
        fields: [
          {
            k: 'chk', label: '消防檢查', type: 'checklist',
            options: ['符合', '不符合', '不適用'], noteOn: '不符合', req: true,
            items: [
              { k: 'i1', g: '滅火器', label: '壓力表指針位於綠色區域' },
              { k: 'i2', g: '警報', label: '火警受信總機正常' }
            ]
          },
          {
            k: 'log', label: '異常設備明細', type: 'table',
            cols: [
              { k: 'area', label: '樓層', type: 'text', req: true },
              { k: 'ok', label: '已處理', type: 'select', options: ['✓', '×'] }
            ]
          }
        ]
      }
    ]
  };

  const saved = h.api(admin, 'saveFormSchema', { no: created.no, schema, enableReady: true });
  assert.strictEqual(saved.hasCustom, true);
  assert.strictEqual(saved.ready, true);
  assert.strictEqual(saved.schema.sections.length, 2);

  // 啟用後，同仁就能開啟這張表單填寫並存成草稿
  const label = h.run('today_()').slice(0, 7);
  const rec = h.api(admin, 'openRecord', { no: created.no, cycle: '每月', label });
  assert.strictEqual(rec.schema.sections.length, 2);
  h.api(admin, 'saveRecord', {
    no: created.no, cycle: '每月', label,
    data: { date: h.run('today_()'), who: '張大明', result: '正常', chk: { i1: { v: '符合' }, i2: { v: '符合' } } },
    submit: false
  });

  // 有紀錄後 hasRecords 會變 true
  const afterRec = h.api(admin, 'getFormSchema', created.no);
  assert.strictEqual(afterRec.hasRecords, true);

  // 一般同仁無權限讀寫欄位設定
  assert.throws(() => h.api(wang, 'getFormSchema', created.no), /forbidden/);
  assert.throws(() => h.api(wang, 'saveFormSchema', { no: created.no, schema }), /forbidden/);
});

test('saveFormSchema 拒絕不合法結構（空區段、重複代碼、錯誤正規表示式、空選項）', () => {
  const { h, admin } = boot();
  assert.throws(() => h.api(admin, 'saveFormSchema', { no: '211', schema: { sections: [] } }), /bad_schema/);
  assert.throws(() => h.api(admin, 'saveFormSchema', {
    no: '211',
    schema: { sections: [{ title: '重複', fields: [{ k: 'a', label: '甲', type: 'text' }, { k: 'a', label: '乙', type: 'text' }] }] }
  }), /bad_schema/);
  assert.throws(() => h.api(admin, 'saveFormSchema', {
    no: '211',
    schema: { sections: [{ title: '格式錯', fields: [{ k: 'code', label: '代碼', type: 'text', pattern: '([' }] }] }
  }), /bad_schema/);
  assert.throws(() => h.api(admin, 'saveFormSchema', {
    no: '211',
    schema: { sections: [{ title: '無選項', fields: [{ k: 'r', label: '單選', type: 'radio', options: [] }] }] }
  }), /bad_schema/);
  assert.throws(() => h.api(admin, 'saveFormSchema', {
    no: '211',
    schema: { sections: [{ title: '無欄', fields: [{ k: 'tb', label: '表格', type: 'table', cols: [] }] }] }
  }), /bad_schema/);
});

test('parseTemplateBlocks_ 自動解析段落、檢查表、鍵值表、明細表與佔位符', () => {
  const { h } = boot();
  const parse = (blocks, name) => JSON.parse(JSON.stringify(h.run(`parseTemplateBlocks_(${JSON.stringify(blocks)}, ${JSON.stringify(name || '')})`)));

  // 1) 段落＋分組檢查表
  const s1 = parse([
    { t: 'p', text: '測試檢查表' },
    { t: 'p', text: '檢查日期：　年　月　日　　填寫人：______' },
    { t: 'p', text: '檢查項目' },
    {
      t: 'table',
      rows: [
        ['項目', '正常', '異常', '說明'],
        ['用火', '', '', ''],
        ['瓦斯開關已關閉', '', '', ''],
        ['用電', '', '', ''],
        ['延長線未過載', '', '', '']
      ]
    }
  ], '測試檢查表');
  assert.ok(s1 && s1.sections.length === 2);
  assert.strictEqual(s1.sections[0].fields[0].type, 'date');
  assert.strictEqual(s1.sections[0].fields[1].type, 'staff');
  const cl = s1.sections[1].fields[0];
  assert.strictEqual(cl.type, 'checklist');
  assert.deepStrictEqual(cl.options, ['正常', '異常']);
  assert.strictEqual(cl.noteOn, '異常');
  assert.strictEqual(cl.items.length, 2);
  assert.strictEqual(cl.items[0].g, '用火');
  assert.strictEqual(cl.items[1].g, '用電');

  // 2) 四欄鍵值表（含 □ 單選）
  const s2 = parse([
    {
      t: 'table',
      rows: [
        ['發生日期', '', '填寫人', ''],
        ['總評', '□正常 □異常', '備註', '']
      ]
    }
  ]);
  assert.ok(s2 && s2.sections[0].fields.length === 4);
  assert.strictEqual(s2.sections[0].fields[2].type, 'radio');
  assert.deepStrictEqual(s2.sections[0].fields[2].options, ['正常', '異常']);
  assert.strictEqual(s2.sections[0].fields[3].type, 'textarea');

  // 3) 明確 {{佔位符}} 範本保留原代碼
  const s3 = parse([
    { t: 'p', text: '日期：{{date}}  結果：{{result:框}}' },
    { t: 'p', text: '{{chk.i1}} {{chk.i1.說明}}' }
  ]);
  assert.ok(s3);
  const ks = s3.sections[0].fields.map(f => f.k);
  assert.ok(ks.includes('date') && ks.includes('result') && ks.includes('chk'));

  // 4) 明細表格自動推斷欄型別
  const s4 = parse([
    { t: 'table', rows: [['日期', '室溫', '確認'], ['', '', '']] }
  ]);
  assert.strictEqual(s4.sections[0].fields[0].type, 'table');
  assert.deepStrictEqual(s4.sections[0].fields[0].cols.map(c => c.type), ['date', 'number', 'select']);
});

test('uploadTemplate 寫入 D1 同步 ops（即使 setNumberFormat 回傳新代理）且無填寫頁時自動解析建立', () => {
  const { h, admin } = boot();
  const list = h.api(admin, 'addFormItem', { item: 'T1', name: '測試表單', cycle: '發生時', resp: '副主任' });
  const created = list.find(x => x.name === '測試表單');
  assert.strictEqual(created.hasSchema, false);

  // 模擬 Apps Script V8：setNumberFormat 回傳新物件（o !== x），測試 capSheet_ 仍能攔到 setValue 並輸出表單清單 ops
  const formsSh = h.sheets['表單清單'];
  const origGetRange = formsSh.getRange.bind(formsSh);
  formsSh.getRange = (r, c, nr, nc) => {
    const rg = origGetRange(r, c, nr, nc);
    rg.setNumberFormat = () => ({ setValue: v => rg.setValue(v), setValues: v => rg.setValues(v) });
    return rg;
  };
  // 模擬 Google Docs 轉換後的範本內容
  const mkText = s => ({ getText: () => s });
  const mkP = s => ({ getType: () => 'PARAGRAPH', asText: () => mkText(s) });
  const mkTbl = rows => ({
    getType: () => 'TABLE',
    asTable: () => ({
      getNumRows: () => rows.length,
      getRow: r => ({ getNumCells: () => rows[r].length, getCell: c => mkText(rows[r][c]) })
    })
  });
  const docChildren = [
    mkP('日期：____    填寫人：____'),
    mkTbl([['項目', '符合', '不符合', '說明'], ['消防設備正常', '', '', '']])
  ];
  h.ctx.DocumentApp = {
    ElementType: { PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM', TABLE: 'TABLE' },
    openById: () => ({
      getBody: () => ({ getNumChildren: () => docChildren.length, getChild: i => docChildren[i] })
    })
  };
  // 透過 syncPost_('_call') 模擬 Worker 轉呼 uploadTemplate
  h.run("props_().setProperty('syncKey', '01234567890123456789abcdef')");
  const b64 = Buffer.from('docx-bytes').toString('base64');
  const out = h.run(`syncPost_(${JSON.stringify({
    key: '01234567890123456789abcdef',
    fn: '_call',
    user: 'admin',
    name: 'uploadTemplate',
    args: [{ no: created.no, name: '測試表單.docx', type: '', b64 }]
  })})`);

  // 1) ops 一定要包含表單清單 grid（不能漏同步導致回到頁面變未上傳）
  const formsOp = out.ops.find(op => op.t === 'grid' && op.sheet === '表單清單');
  assert.ok(formsOp, 'uploadTemplate 的 _call 回傳必須包含表單清單 grid ops 給 D1 寫回');
  const head = formsOp.grid[0];
  const row = formsOp.grid.find(r => String(r[0]) === String(created.no));
  assert.strictEqual(row[head.indexOf('範本檔ID')], 'DOC1');
  assert.strictEqual(row[head.indexOf('範本檔名')], '測試表單.docx');
  assert.ok(row[head.indexOf('欄位設定')], '應自動寫入解析後的欄位設定 JSON');

  // 2) 回傳的表單清單裡該表應已上傳且自動建立填寫頁
  const after = out.res.find(x => x.no === created.no);
  assert.strictEqual(after.tpl, 'DOC1');
  assert.strictEqual(after.hasSchema, true);
  assert.strictEqual(after.ready, true);

  // 3) parseTemplateSchema API 可重複解析供建構器預覽
  const parsed = h.api(admin, 'parseTemplateSchema', created.no);
  assert.ok(parsed.count >= 3);

  // 4) addFormItem 支援直接指定個別填寫人與審核人（合併欄位用）
  const list2 = h.api(admin, 'addFormItem', { item: 'T2', name: '指派測試表', cycle: '每月', fill: 'wang', review: 'admin' });
  const created2 = list2.find(x => x.name === '指派測試表');
  assert.ok(created2);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(created2.assignees)), ['王小明']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(created2.reviewers)), ['張大明']);
});

test('全題型綜合測試表單（8 大區塊、13 種題型＋PDF OCR 上傳自動建立填寫頁）', () => {
  const { h, admin } = boot();
  const blocks = [
    { t: 'p', text: '一、基本資料（日期、時間、單行文字、數值、單位、格式驗證、人員單選）' },
    {
      t: 'table',
      rows: [
        ['填寫日期 * date', '______ 年 ____ 月 ____ 日\n格式：YYYY-MM-DD（預設今日）', '填寫時間 * time', '____ 時 ____ 分（24 小時制）\n格式：HH:MM'],
        ['起訖期間 date×2', '自 ____/____/____ 至 ____/____/____', '執行時段 time×2', '開始 ____:____ 結束 ____:____'],
        ['住民姓名 * text', '一般單行文字（最多 20 字）', '負責人員 * staff單選', '▼ 請選擇同仁（姓名／職稱）'],
        ['聯絡電話 pattern', '09____-______\n格式驗證：手機 09 開頭 10 碼', '身分證字號 pattern', '______________________\n格式驗證：1 碼英文＋9 碼數字'],
        ['參與住民人數 * number整數', '____________ 人\n整數限制：0 ～ 200', '量測體溫 number小數', '____________ ℃\n數值範圍：34.0 ～ 42.0（含單位）'],
        ['純數字編號 digits', '______________________\n僅限填寫數字（如床號／案號）', '使用設備類別 * select下拉', '▼ 請選擇\n選項：腳踏器／手足復健機／手拉架／平衡桿／助步車／腳底按摩機／其他']
      ]
    },
    { t: 'p', text: '二、選項與條件展開題（單選 2 選 1、單選多項、複選、條件顯示、人員多選）' },
    {
      t: 'table',
      rows: [
        ['本次檢查結果 * radio 2選1', '○ 全部正常 ○ 有異常（選此項請填下方異常說明）'],
        ['異常原因與處置 show條件題', '※ 條件顯示欄位：僅於上方勾選「有異常」時顯示並必填。'],
        ['意識狀態評估 * radio 4選1', '○ 清醒 ○ 混亂 ○ 嗜睡 ○ 昏迷'],
        ['整體滿意度 radio 5選1', '○ 非常滿意 ○ 滿意 ○ 普通 ○ 不滿意 ○ 非常不滿意'],
        ['評估理由／導因 * checks複選', '☐ 預防跌倒 ☐ 預防自拔管路 ☐ 認知障礙 ☐ 生命徵象不穩 ☐ 虛弱無力 ☐ 其他（請說明： ）'],
        ['參與工作人員 staff多選', '☐ 周小雲 ☐ 陳小珍 ☐ 李小華 ☐ 洪小安']
      ]
    },
    { t: 'p', text: '三、多行文字與唯讀說明區塊' },
    { t: 'p', text: '【填寫說明（note 唯讀提示）】高架床每二天消毒一次；異常或未完成項目請務必於說明欄詳述原因。' },
    {
      t: 'table',
      rows: [
        ['執行過程摘要 * textarea', '多行文字輸入區（建議最多 500 字）'],
        ['檢討與改善措施 textarea', '選填多行文字輸入區']
      ]
    },
    { t: 'p', text: '四、分組檢核表' },
    {
      t: 'table',
      rows: [
        ['檢查項目 *', '檢查結果（單選）', '異常／未完成說明（異常時必填）'],
        ['群組 A：室內環境與設備', '', ''],
        ['1. 冷氣機運作及濾網清潔', '○ 正常 ○ 異常', ''],
        ['2. 延長線無過載、電線無破損', '○ 正常 ○ 異常', ''],
        ['群組 B：室外與防災設施', '', ''],
        ['4. 排水溝暢通無阻塞', '○ 已完備 ○ 需補強', '']
      ]
    },
    { t: 'p', text: '五、固定列符號打勾矩陣表' },
    {
      t: 'table',
      rows: [
        ['房號', '打火機', '刀子', '備註'],
        ['鳳梨房', '✓ / ×', '✓ / ×', ''],
        ['蘋果房', '✓ / ×', '✓ / ×', '']
      ]
    },
    { t: 'p', text: '六、固定列數值統計矩陣表' },
    {
      t: 'table',
      rows: [
        ['調查面向（請填入人數）', '非常滿意', '滿意', '普通'],
        ['伙食服務', '', '', ''],
        ['員工服務態度', '', '', '']
      ]
    },
    { t: 'p', text: '七、動態增列明細表' },
    {
      t: 'table',
      rows: [
        ['日期 date', '時間 time', '住民姓名 text', '執行項目 select下拉', '時段 seg 2選1', '完成 tap ✓/×', '反應／備註 text'],
        ['', '', '', '', '上午／下午', '☐', '']
      ]
    },
    { t: 'p', text: '八、佐證附件與紙本簽章區' },
    { t: 'p', text: '【附件／照片／紙本掃描檔浮貼區（對應系統 files 欄位，支援多張圖片或 PDF，單檔上限 10 MB）】' },
    { t: 'table', rows: [['填寫人簽章', '家屬／同意人簽章（選填）', '單位主管審核', '主任／院長複核'], ['日期：____', '日期：____', '日期：____', '日期：____']] }
  ];

  const schema = JSON.parse(JSON.stringify(h.run(`parseTemplateBlocks_(${JSON.stringify(blocks)}, '全題型綜合測試表單')`)));
  assert.ok(schema && schema.sections.length === 8, '應解析出全部 8 個章節');
  const all = schema.sections.flatMap(s => s.fields);
  const byType = tp => all.filter(f => f.type === tp);
  assert.ok(byType('date').length >= 3, '含填寫日期與起訖雙日期');
  assert.ok(byType('time').length >= 3, '含填寫時間與執行時段雙時間');
  assert.ok(all.some(f => f.label === '住民姓名' && f.maxLen === 20 && f.req), '住民姓名必填且限 20 字');
  assert.ok(all.some(f => f.label === '聯絡電話' && f.pattern === '^09\\d{8}$'), '手機驗證規則');
  assert.ok(all.some(f => f.label === '身分證字號' && f.pattern === '^[A-Z][12]\\d{8}$'), '身分證驗證規則');
  assert.ok(all.some(f => f.label === '參與住民人數' && f.int && f.min === 0 && f.max === 200), '人數整數範圍');
  assert.ok(all.some(f => f.label === '量測體溫' && f.min === 34 && f.max === 42), '體溫小數範圍');
  assert.ok(all.some(f => f.label === '純數字編號' && f.digits), '純數字限制');
  assert.ok(all.some(f => f.label === '使用設備類別' && f.type === 'select' && f.options.length === 7), '下拉選單 7 選項');
  assert.ok(all.some(f => f.label === '異常原因與處置' && f.show && f.show.eq === '有異常' && f.req), '條件顯示與必填');
  assert.ok(all.some(f => f.label === '評估理由／導因' && f.type === 'checks' && f.options.length >= 5), '複選題');
  assert.ok(all.some(f => f.label === '參與工作人員' && f.type === 'staff' && f.multi), '人員多選');
  assert.ok(byType('note').length === 1, '唯讀說明 note');
  assert.ok(byType('checklist').length === 1 && byType('checklist')[0].items.length === 3, '分組檢核表');
  assert.strictEqual(byType('table').length, 3, '固定列打勾、固定列人數與動態明細三種表格');
  assert.deepStrictEqual(byType('table')[0].rows, ['鳳梨房', '蘋果房']);
  assert.deepStrictEqual(byType('table')[0].cols[0].options, ['✓', '×']);
  assert.deepStrictEqual(byType('table')[1].rows, ['伙食服務', '員工服務態度']);
  assert.strictEqual(byType('table')[1].cols[0].type, 'number');
  assert.strictEqual(byType('table')[2].rows, undefined, '動態明細表不設固定列');
  assert.deepStrictEqual(byType('table')[2].cols.find(c => c.label === '時段').options, ['上午', '下午']);
  assert.strictEqual(byType('files').length, 1, '佐證附件 files 欄位');

  // 測試上傳 PDF（application/pdf）時透過 Drive copy OCR 自動建立填寫頁並清理暫存檔
  const added = h.api(admin, 'addFormItem', { item: 'T9', name: 'PDF測試表單', cycle: '發生時' });
  const target = added.find(x => x.name === 'PDF測試表單');
  let trashed = false;
  const origGetFile = h.ctx.DriveApp.getFileById;
  h.ctx.DriveApp.getFileById = id => id === 'DOC1' ? { setTrashed: () => { trashed = true; }, getMimeType: () => 'application/pdf' } : origGetFile(id);
  const mkText = s => ({ getText: () => s });
  const docKids = [
    { getType: () => 'PARAGRAPH', asText: () => mkText('一、基本資料') },
    { getType: () => 'PARAGRAPH', asText: () => mkText('日期：____    填寫人：____') }
  ];
  h.ctx.DocumentApp = {
    ElementType: { PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM', TABLE: 'TABLE' },
    openById: () => ({ getBody: () => ({ getNumChildren: () => docKids.length, getChild: i => docKids[i] }) })
  };
  const afterPdf = h.api(admin, 'uploadTemplate', { no: target.no, name: '全題型綜合測試表單.pdf', type: 'application/pdf', b64: Buffer.from('%PDF-1.4').toString('base64') });
  const resForm = afterPdf.find(x => x.no === target.no);
  assert.strictEqual(resForm.tplType, 'PDF');
  assert.strictEqual(resForm.hasSchema, true, '上傳 PDF 後應自動解析建立填寫頁');
  assert.strictEqual(resForm.ready, true, '上傳 PDF 後應自動開放填寫');
  assert.strictEqual(trashed, true, '暫存 OCR Google 文件應自動移至垃圾桶');
});

test('Google Drive PDF 轉檔把章節橫幅與說明框包進表格列時，仍能完整拆出 8 區段與 3 種表格且不漏出表頭列', () => {
  const { h } = boot();
  const driveBlocks = [
    {
      t: 'table',
      rows: [
        ['一、基本資料（日期、時間、單行文字、數值、單位、格式驗證、人員單選）', '', '', 'text / date / time / number / staff'],
        ['填寫日期 * date', '____年__月__日\n格式：YYYY-MM-DD（預設今日）', '填寫時間 * time', '__時__分\n格式：HH:MM']
      ]
    },
    {
      t: 'table',
      rows: [
        ['三、多行文字與唯讀說明區塊', 'textarea / note'],
        ['【填寫說明（note 唯讀提示）】高架床每二天消毒一次。', ''],
        ['執行過程摘要 * textarea', '多行文字輸入區（建議最多 500 字）']
      ]
    },
    {
      t: 'table',
      rows: [
        ['四、分組檢核表（含群組小標）', '', 'checklist'],
        ['檢查項目 *', '檢查結果（單選）', '異常／未完成說明（異常時必填）'],
        ['群組 A：室內環境與設備', '', ''],
        ['1. 冷氣機運作及濾網清潔', '○ 正常 ○ 異常', ''],
        ['群組 B：室外與防災設施', '', ''],
        ['4. 排水溝暢通無阻塞', '○ 已完備 ○ 需補強', '']
      ]
    },
    {
      t: 'table',
      rows: [
        ['五、固定列符號打勾矩陣表（✓ 正常 ／ × 異常 循環格 ＋ 備註欄）', '', '', '', 'table (rows + tap ✓/×)'],
        ['房號', '打火機', '刀子', '清潔劑', '備註（異常物品與處理）'],
        ['鳳梨房', 'v / x', '✓ / ×', '√ / ×', ''],
        ['蘋果房', 'v / x', '✓ / ×', '√ / ×', '']
      ]
    },
    {
      t: 'table',
      rows: [
        ['六、固定列數值統計矩陣表（多面向 × 多等第人數輸入格）', '', '', 'table (rows + number)'],
        ['調查面向（請填入人數）', '非常滿意', '滿意', '普通'],
        ['伙食服務', '', '', ''],
        ['員工服務態度', '', '', '']
      ]
    },
    {
      t: 'table',
      rows: [
        ['七、動態增列明細表', '', '', '', '', '', 'table (dynamic rows + add/remove)'],
        ['日期 date', '時間 time', '住民姓名 text', '執行項目 select下拉', '時段 seg 2選1', '完成 tap ✓/×', '反應／備註 text'],
        ['', '', '', '', '上午／下午', '口', '']
      ]
    },
    {
      t: 'table',
      rows: [
        ['八、佐證附件與紙本簽章區', 'files / 簽核'],
        ['【附件／照片／紙本掃描檔浮貼區（對應系統 files 欄位）】', '']
      ]
    }
  ];
  const s = JSON.parse(JSON.stringify(h.run(`parseTemplateBlocks_(${JSON.stringify(driveBlocks)}, '全題型綜合測試表單')`)));
  assert.strictEqual(s.sections.length, 7, '所有內嵌表格橫幅應拆成獨立章節');
  assert.deepStrictEqual(s.sections.map(x => x.title), [
    '基本資料', '多行文字與唯讀說明區塊', '分組檢核表',
    '固定列符號打勾矩陣表', '固定列數值統計矩陣表', '動態增列明細表', '佐證附件與紙本簽章區'
  ]);
  const noteSec = s.sections[1];
  assert.strictEqual(noteSec.fields[0].type, 'note', '單格說明列應拆成 note');
  assert.strictEqual(noteSec.fields[1].type, 'textarea');
  const cl = s.sections[2].fields[0];
  assert.strictEqual(cl.type, 'checklist');
  assert.strictEqual(cl.items.length, 2, '表頭「檢查項目 *」不可被誤當成第一個檢查項目');
  assert.strictEqual(cl.items[0].label, '冷氣機運作及濾網清潔');
  assert.strictEqual(cl.items[0].g, '群組 A：室內環境與設備');
  const t5 = s.sections[3].fields[0];
  assert.strictEqual(t5.type, 'table');
  assert.deepStrictEqual(t5.rows, ['鳳梨房', '蘋果房']);
  assert.deepStrictEqual(t5.cols.map(c => c.type), ['select', 'select', 'select', 'text']);
  const t6 = s.sections[4].fields[0];
  assert.strictEqual(t6.type, 'table');
  assert.deepStrictEqual(t6.rows, ['伙食服務', '員工服務態度']);
  assert.deepStrictEqual(t6.cols.map(c => c.type), ['number', 'number', 'number']);
  const t7 = s.sections[5].fields[0];
  assert.strictEqual(t7.type, 'table');
  assert.strictEqual(t7.rows, undefined);
  assert.deepStrictEqual(t7.cols.map(c => c.type), ['date', 'time', 'text', 'select', 'select', 'select', 'text']);
  assert.strictEqual(s.sections[6].fields[0].type, 'files');
});

test('uploadTemplate 轉檔途中若已有人建立欄位設定，不覆蓋既有設定且紀錄不寫自動對應', () => {
  const { h, admin } = boot();
  const list = h.api(admin, 'addFormItem', { item: 'T8', name: '併發範本測試', cycle: '發生時' });
  const target = list.find(x => x.name === '併發範本測試');
  const custom = { sections: [{ title: '手動建立', fields: [{ k: 'memo', label: '備註', type: 'text' }] }] };
  const sh = h.sheets['表單清單'], col = n => sh.d[0].indexOf(n) + 1;
  const row = sh.d.findIndex(r => String(r[0]) === String(target.no)) + 1;
  const kids = [{ getType: () => 'PARAGRAPH', asText: () => ({ getText: () => '日期：____    填寫人：____' }) }];
  h.ctx.DocumentApp = {
    ElementType: { PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM', TABLE: 'TABLE' },
    openById: () => {
      // 模擬轉檔解析途中，另一位管理員已先寫入欄位設定
      sh.set(row, col('欄位設定'), JSON.stringify(custom));
      sh.set(row, col('啟用填寫'), '否');
      return { getBody: () => ({ getNumChildren: () => kids.length, getChild: i => kids[i] }) };
    }
  };
  const after = h.api(admin, 'uploadTemplate', { no: target.no, name: '併發範本.docx', type: '', b64: Buffer.from('docx').toString('base64') });
  const got = after.find(x => x.no === target.no);
  assert.strictEqual(got.tpl, 'DOC1');
  assert.strictEqual(got.tplName, '併發範本.docx');
  assert.deepStrictEqual(JSON.parse(sh.get(row, col('欄位設定'))), custom);
  assert.strictEqual(sh.get(row, col('啟用填寫')), '否');
  const log = h.api(admin, 'getLog', 20).find(r => r[3] === '上傳範本' && r[4] === '併發範本測試');
  assert.ok(log);
  assert.strictEqual(log[5], '併發範本.docx');
});
