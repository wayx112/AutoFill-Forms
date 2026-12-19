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
  [['許泰彬', 'admin'], ['王又生', 'wang']].forEach(([n, id]) => {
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
    data: { date: h.run('today_()'), who: '許泰彬', result: '正常', chk: { i1: { v: '符合' }, i2: { v: '符合' } } },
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
  assert.deepStrictEqual(JSON.parse(JSON.stringify(created2.assignees)), ['王又生']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(created2.reviewers)), ['許泰彬']);
});
