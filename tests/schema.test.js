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
