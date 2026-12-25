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

// 管理者在畫面上設定填寫限制：寫進欄位設定，只有系統管理員能改，不合規的值不寫入。
test('管理者設定填寫限制：寫入欄位設定、只有系統管理員能改、不合規擋下', () => {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'], head = sh.d[0];
  h.run('staffTable_()');
  const row = n => sh.d.findIndex(r => r[0] === n) + 1, col = n => head.indexOf(n) + 1;
  [['張大明', 'admin'], ['王小明', 'wang']].forEach(([n, id]) => { sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234'); });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const admin = h.login('admin', 'pass1234').token, wang = h.login('wang', 'pass1234').token;
  const got = h.api(admin, 'getFieldRules', '211');
  const who = got.fields.find(x => x.k === 'who');
  assert.ok(who, '文字欄位可以設定');
  assert.ok(got.fields.some(x => x.type === 'radio'), '選項欄位也列出，可以設必填');
  const rules = { who: { digits: true, maxLen: 4 } };
  got.fields.forEach(x => { if (x.type === 'number') rules[x.k] = { min: 0 }; });
  const after = h.api(admin, 'saveFieldRules', { no: '211', rules });
  assert.strictEqual(after.fields.find(x => x.k === 'who').rules.digits, true);
  assert.strictEqual(after.fields.find(x => x.k === 'who').rules.maxLen, 4);
  // 寫進欄位設定，填寫頁讀到的 schema 會帶著規則
  const opened = h.api(wang, 'openRecord', { no: '211', cycle: '每日', label: h.run('today_()') });
  const fwho = opened.schema.sections.flatMap(s => s.fields).find(f => f.k === 'who');
  assert.strictEqual(fwho.maxLen, 4);
  // 不合規的值不寫入
  assert.throws(() => h.api(admin, 'saveFieldRules', { no: '211', rules: { who: { maxLen: 0 } } }), /字數上限至少 1/);
  assert.throws(() => h.api(admin, 'saveFieldRules', { no: '211', rules: { who: { pattern: '([' } } }), /格式的正規表示式寫錯了/);
  // 一般填寫者不能改
  assert.throws(() => h.api(wang, 'saveFieldRules', { no: '211', rules: {} }), /forbidden/);
});

// 表格的數字格（例如各面向填人數）：每一格照欄位規則檢查，錯誤訊息點出是哪一列哪一欄。
test('表格數字格：只能填非負整數', () => {
  const fd = { k: 'stat', label: '滿意度', type: 'table', rows: ['伙食', '員工服務'],
    cols: [{ k: 'a', label: '非常滿意', type: 'number', int: true, min: 0 }, { k: 'b', label: '滿意', type: 'number', int: true, min: 0 }] };
  const sch = { sections: [{ fields: [fd] }] };
  assert.strictEqual(JSON.stringify(h.run(`rules_(${JSON.stringify(sch)}, {stat: {0: {a: '3', b: '0'}, 1: {a: '-1', b: '1.5'}}})`)),
    JSON.stringify(['「滿意度・員工服務・非常滿意」不能小於 0', '「滿意度・員工服務・滿意」只能填整數']));
  assert.strictEqual(JSON.stringify(h.run(`rules_(${JSON.stringify(sch)}, {stat: {0: {a: '3'}}})`)), '[]');
});

// 必填開關：管理者可以逐欄開關必填（含選項欄位），表格的格子也能設必填。
test('必填開關與表格格必填', () => {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'], head = sh.d[0];
  h.run('staffTable_()');
  const row = n => sh.d.findIndex(r => r[0] === n) + 1, col = n => head.indexOf(n) + 1;
  [['張大明', 'admin']].forEach(([n, id]) => { sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234'); });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const admin = h.login('admin', 'pass1234').token;
  const before = h.api(admin, 'getFieldRules', '211');
  assert.strictEqual(before.fields.find(x => x.k === 'result').rules.req, true, '預設表單的必填沿用原設定');
  const after = h.api(admin, 'saveFieldRules', { no: '211', rules: { result: { req: false }, who: { req: true } } });
  assert.ok(!after.fields.find(x => x.k === 'result').rules.req, '可以關掉必填');
  assert.strictEqual(after.fields.find(x => x.k === 'who').rules.req, true, '可以開啟必填');
  const fd = { k: 'stat', label: '滿意度', type: 'table', rows: ['伙食'], cols: [{ k: 'a', label: '非常滿意', type: 'number', req: true }] };
  const sch = { sections: [{ fields: [fd] }] };
  assert.strictEqual(JSON.stringify(h.run(`rules_(${JSON.stringify(sch)}, {stat: {0: {}}})`)), JSON.stringify(['「滿意度・伙食・非常滿意」必填']));
  assert.strictEqual(JSON.stringify(h.run(`rules_(${JSON.stringify(sch)}, {stat: {0: {a: '2'}}})`)), '[]');
});
