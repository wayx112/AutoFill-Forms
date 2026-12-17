// 執行：TZ=Asia/Taipei node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const ctx = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../apps-script/Periods.gs'), 'utf8'), ctx);
const P = ctx.module.exports;

test('每日', () => {
  assert.deepStrictEqual({ ...P.periodOf_('每日', '2027-01-05') }, { cycle: '每日', label: '2027-01-05', start: '2027-01-05', end: '2027-01-05', due: '2027-01-05' });
});
test('每週：ISO 週，週五到期', () => {
  const p = P.periodOf_('每週', '2027-01-06');
  assert.strictEqual(p.label, '2027-W01');
  assert.strictEqual(p.start, '2027-01-04');
  assert.strictEqual(p.due, '2027-01-08');
  assert.strictEqual(P.periodOf_('每週', '2026-12-31').label, '2026-W53');
});
test('每兩週', () => {
  const a = P.periodOf_('每兩週', '2024-01-01'), b = P.periodOf_('每兩週', '2024-01-14'), c = P.periodOf_('每兩週', '2024-01-15');
  assert.strictEqual(a.label, b.label);
  assert.notStrictEqual(b.label, c.label);
  assert.strictEqual(a.due, '2024-01-12');
});
test('每月／每季／每半年／每年／每二年', () => {
  assert.strictEqual(P.periodOf_('每月', '2027-02-10').due, '2027-02-28');
  assert.strictEqual(P.periodOf_('每月', '2028-02-10').due, '2028-02-29');
  const q = P.periodOf_('每季', '2027-05-01');
  assert.strictEqual(q.label, '2027-Q2'); assert.strictEqual(q.start, '2027-04-01'); assert.strictEqual(q.due, '2027-06-30');
  assert.strictEqual(P.periodOf_('每半年', '2027-08-01').label, '2027-H2');
  assert.strictEqual(P.periodOf_('每半年', '2027-08-01').due, '2027-12-31');
  assert.strictEqual(P.periodOf_('每年', '2027-08-01').label, '2027');
  assert.strictEqual(P.periodOf_('每二年', '2027-08-01').label, '2026~2027');
  assert.strictEqual(P.periodOf_('每二月', '2027-04-01').label, '2027-03~04');
});
test('periodsBetween_ 新的在前、不重複', () => {
  const ps = P.periodsBetween_('每月', '2026-11-15', '2027-02-01');
  assert.strictEqual(ps.map(p => p.label).join(','), '2027-02,2027-01,2026-12,2026-11');
  assert.strictEqual(P.periodsBetween_('每日', '2027-01-01', '2027-01-31').length, 31);
});
test('rrule', () => {
  assert.strictEqual(P.rruleOf_('每月', '2027-01-10').rule, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1');
  assert.strictEqual(P.rruleOf_('每季', '2027-01-10').rule, 'RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=-1');
  assert.strictEqual(P.rruleOf_('每季', '2027-01-10').first, '2027-03-31');
  assert.strictEqual(P.rruleOf_('每年', '2027-01-10').rule, 'RRULE:FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=31');
  assert.strictEqual(P.rruleOf_('發生時', '2027-01-10'), null);
});
