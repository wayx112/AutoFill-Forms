// 欄位填寫規則測試（數字範圍、整數、字數、只能數字、格式、日期範圍）。
// 執行：TZ=Asia/Taipei node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { load, FORMS, STAFF } = require('./harness');

const h = load({ '表單清單': FORMS, '員工': STAFF });
const rm = (f, v) => h.run(`ruleMsg_(${JSON.stringify(f)}, ${JSON.stringify(v)})`);

test('數字：範圍與整數', () => {
  const f = { label: '數量', type: 'number', min: 1, max: 10, int: true };
  assert.strictEqual(rm(f, 5), '');
  assert.strictEqual(rm(f, 0), '「數量」不能小於 1');
  assert.strictEqual(rm(f, 11), '「數量」不能大於 10');
  assert.strictEqual(rm(f, 2.5), '「數量」只能填整數');
  assert.strictEqual(rm(f, 'abc'), '「數量」要填數字');
  assert.strictEqual(rm(f, ''), '', '空白交給必填判斷');
});

test('文字：字數、只能數字、格式', () => {
  assert.strictEqual(rm({ label: '備註', type: 'text', maxLen: 3 }, '一二三'), '');
  assert.strictEqual(rm({ label: '備註', type: 'text', maxLen: 3 }, '一二三四'), '「備註」最多 3 字');
  assert.strictEqual(rm({ label: '病歷號', type: 'text', digits: true }, '12a'), '「病歷號」只能填數字');
  const phone = { label: '電話', type: 'text', pattern: '^09\\d{8}$', patternMsg: '手機請填 09 開頭 10 碼' };
  assert.strictEqual(rm(phone, '0912345678'), '');
  assert.strictEqual(rm(phone, '0212345678'), '手機請填 09 開頭 10 碼');
});

test('日期：範圍可用 today', () => {
  const f = { label: '到期日', type: 'date', min: '2020-01-01', max: 'today' };
  assert.strictEqual(rm(f, '2026-01-01'), '');
  assert.strictEqual(rm(f, '2019-12-31'), '「到期日」不能早於 2020-01-01');
  assert.strictEqual(rm(f, '2999-01-01'), '「到期日」不能晚於 ' + h.run('today_()'));
});

test('送審時擋下不符規定的內容，並只在送審時', () => {
  const sch = { sections: [{ fields: [{ k: 'n', label: '數量', type: 'number', max: 5 }] }] };
  assert.strictEqual(JSON.stringify(h.run(`rules_(${JSON.stringify(sch)}, {n: 9})`)), JSON.stringify(["「數量」不能大於 5"]));
  assert.strictEqual(JSON.stringify(h.run(`rules_(${JSON.stringify(sch)}, {n: 4})`)), "[]");
});
