// 改審核人：表單設定一次改一張或很多張（saveReviewers）。照職務寫進「督促協助單位」，指定同仁寫進「指派」。
// 執行：TZ=Asia/Taipei node --test tests/*.test.ts
import test from 'node:test';
import assert from 'node:assert';
import { load, FORMS, STAFF } from './harness.ts';

// 張大明＝系統管理員、林大同＝管理員、陳小美＝主任、王小明＝副主任、李小華＝填寫者
const IDS = { 張大明: 'admin', 林大同: 'boss', 陳小美: 'chen', 王小明: 'wang', 李小華: 'lee' };
function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1, row = n => sh.d.findIndex(r => r[0] === n) + 1;
  Object.entries(IDS).forEach(([n, id]) => { sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234'); });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const tok: Record<string, string> = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  const api = (who, fn, ...a) => h.api(tok[who], fn, ...a);
  const list = () => api('admin', 'listFormConfig');
  const cfg = no => list().find(f => f.no === no);
  const pick = (...nos) => nos.map(no => ({ no, rev: cfg(no).rev }));
  const cell = (sheet, key, c) => { const d = h.sheets[sheet].d, r = d.find(x => String(x[0]) === String(key)); return r ? r[d[0].indexOf(c)] : undefined; };
  const last = act => api('admin', 'getLog', 300).filter(r => r[3] === act)[0];
  const undo = id => api('admin', 'undoChange', { id, rev: api('admin', 'undoInfo', id).rev });
  return { h, api, list, cfg, pick, cell, last, undo, row };
}

test('照職務：一次改很多張，督促單位換掉、指定的人清空，其他設定不動', () => {
  const s = setup();
  s.api('admin', 'saveFormConfig', { no: '197', rev: s.cfg('197').rev, fill: '李小華', review: 'chen' });
  const was = s.cfg('197');
  const out = s.api('admin', 'saveReviewers', { forms: s.pick('197', '211'), duties: ['防火管理人'] });
  ['197', '211'].forEach(no => {
    const f = out.find(x => x.no === no);
    assert.deepStrictEqual(f.reviewers, ['王小明'], no);
    assert.strictEqual(f.sup, '防火管理人');
  });
  assert.strictEqual(s.cfg('197').assign.review, '');
  assert.strictEqual(s.cfg('197').assign.fill, '李小華', '指定的填寫人不動');
  assert.deepStrictEqual([s.cfg('197').resp, s.cfg('197').cycles, s.cfg('197').ready], [was.resp, was.cycles, was.ready]);
  assert.strictEqual(s.cell('指派', '211', '審核人'), undefined, '沒有指定過的不用多一列');
});

test('指定同仁：寫進「指派」，督促單位留著；改回照職務就不算指定的人', () => {
  const s = setup(), sup = s.cfg('211').sup;
  s.api('admin', 'saveReviewers', { forms: s.pick('211'), rows: [s.row('王小明')] });
  assert.deepStrictEqual(s.cfg('211').reviewers, ['王小明']);
  assert.strictEqual(s.cell('指派', '211', '審核人'), 'wang');
  assert.strictEqual(s.cfg('211').sup, sup);
  s.api('admin', 'saveReviewers', { forms: s.pick('211'), rows: [s.row('王小明'), s.row('陳小美')] });
  assert.deepStrictEqual(s.cfg('211').reviewers.sort(), ['王小明', '陳小美'].sort());
  s.api('admin', 'saveReviewers', { forms: s.pick('211'), duties: ['主任'] });
  assert.deepStrictEqual(s.cfg('211').reviewers, ['陳小美']);
});

test('已經送審、還沒審的那一份，馬上換成新的審核人審', () => {
  const s = setup(), label = s.h.run('ymd_(addDays_(new Date(), -1))'), items = {};
  s.api('admin', 'saveReviewers', { forms: s.pick('211'), duties: ['主任'] });
  const cur = s.api('admin', 'openRecord', { no: '211', cycle: '每日', label });
  cur.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  s.api('admin', 'saveRecord', { no: '211', cycle: '每日', label, data: { date: label, time: '08:10', who: '測試', items, result: '全部正常' }, action: 'submit' });
  assert.strictEqual(s.api('wang', 'reviewQueue').length, 0);
  s.api('admin', 'saveReviewers', { forms: s.pick('211'), duties: ['副主任'] });
  assert.strictEqual(s.api('wang', 'reviewQueue').length, 1);
});

test('有一張被別人先改過：全部不存', () => {
  const s = setup(), forms = s.pick('197', '211'), sup = s.cfg('197').sup;
  s.api('admin', 'saveFormConfig', { no: '211', cycle: '每週' });
  assert.throws(() => s.api('admin', 'saveReviewers', { forms, duties: ['副主任'] }), /conflict/);
  assert.strictEqual(s.cfg('197').sup, sup);
});

test('擋下來的：沒有權限、選的人不能審、職務不存在、沒選表單或兩種都給', () => {
  const s = setup(), forms = s.pick('211');
  const no = (who, o, re) => assert.throws(() => s.api(who, 'saveReviewers', o), re, JSON.stringify(o));
  no('chen', { forms, duties: ['副主任'] }, /forbidden/);
  no('admin', { forms, rows: [s.row('李小華')] }, /no_reviewer/);
  no('admin', { forms, rows: [s.row('王小明'), s.row('李小華')] }, /no_reviewer/);
  no('admin', { forms, duties: ['護理師'] }, /no_reviewer/);
  no('admin', { forms, duties: ['沒有這個職務'] }, /no_duty/);
  no('admin', { forms, rows: [999] }, /no_account/);
  no('admin', { forms: [{ no: '不存在', rev: 'x' }], duties: ['主任'] }, /no_form/);
  [{}, { forms }, { forms, duties: [] }, { forms, rows: [] }, { forms, rows: ['x'] }, { forms: [], duties: ['主任'] }, { forms, duties: ['主任'], rows: [2] }, { forms: [{ no: '211' }], duties: ['主任'] }, { forms: forms.concat(forms), duties: ['主任'] }, { forms: [null], duties: ['主任'] }]
    .forEach(o => no('admin', o, /bad_request/));
  assert.strictEqual(s.last('審核人'), undefined, '擋下來的不留紀錄');
});

test('操作紀錄一次只有一筆，可以整批還原；沒有變就不記', () => {
  const s = setup(), was = ['197', '211'].map(no => [s.cfg(no).sup, s.cfg(no).reviewers.join()]);
  s.api('admin', 'saveReviewers', { forms: s.pick('197', '211'), rows: [s.row('王小明')] });
  const log = s.last('審核人');
  assert.strictEqual(log[4], '2 張表單');
  assert.match(log[5], /^改成 王小明：.+、.+/);
  assert.strictEqual(s.api('admin', 'getLog', 300).filter(r => r[3] === '審核人').length, 1);
  const n = s.api('admin', 'getLog', 300).length;
  s.api('admin', 'saveReviewers', { forms: s.pick('197', '211'), rows: [s.row('王小明')] });
  assert.strictEqual(s.api('admin', 'getLog', 300).length, n, '沒有變');
  s.undo(log[6]);
  assert.deepStrictEqual(['197', '211'].map(no => [s.cfg(no).sup, s.cfg(no).reviewers.join()]), was);
  s.api('admin', 'saveReviewers', { forms: s.pick('211'), duties: ['主任', '副主任'] });
  const one = s.last('審核人');
  assert.strictEqual(one[4], s.cfg('211').name);
  assert.strictEqual(one[5], '改成 主任、副主任（陳小美、王小明），原本是 陳小美、王小明');
});
