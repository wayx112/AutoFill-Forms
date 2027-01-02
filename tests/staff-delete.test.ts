// 刪除人員：從名單拿掉、登不進來；填過的紀錄留著；別人的列號不動；可以從操作紀錄還原。
// 執行：TZ=Asia/Taipei node --test tests/*.test.ts
import test from 'node:test';
import assert from 'node:assert';
import { load, FORMS, STAFF } from './harness.ts';

const IDS = { 張大明: 'admin', 林大同: 'boss', 陳小美: 'chen', 王小明: 'wang', 李小華: 'lee' };
function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const set = (name, c, v) => { sh.set(sh.d.findIndex(r => r[0] === name) + 1, sh.d[0].indexOf(c) + 1, v); h.run('bumpCache_()'); };
  Object.entries(IDS).forEach(([name, id]) => { set(name, '帳號', id); set(name, '密碼', 'pass1234'); set(name, '院區', '民雄'); set(name, 'Email', id + '@example.com'); });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const tok: Record<string, string> = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  const call = (id, fn, ...a) => h.api(tok[id], fn, ...a);
  const list = () => call('admin', 'listAccounts'), who = name => list().find(a => a.name === name);
  const del = (name, by = 'admin') => { const a = who(name); return call(by, 'deleteAccount', { row: a.row, rev: a.rev }); };
  const last = (act, n = 0) => call('admin', 'getLog', 300).filter(r => r[3] === act)[n];
  const undo = id => call('admin', 'undoChange', { id, rev: call('admin', 'undoInfo', id).rev });
  const row = n => Object.fromEntries(sh.d[0].map((c, i) => [c, sh.d[n - 1][i] || '']));
  return { h, set, call, list, who, del, last, undo, row, tok };
}
function submit(s, by) {
  const label = s.h.run('ymd_(addDays_(new Date(), -1))'), items = {};
  s.call(by, 'openRecord', { no: '211', cycle: '每日', label }).schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  return s.call(by, 'saveRecord', { no: '211', cycle: '每日', label, data: { date: label, time: '08:10', who: '測試', items, result: '全部正常' }, action: 'submit' }).rec.id;
}
const texts = p => p.lines.map(x => x.text);

test('刪除沒填過紀錄的人：整列清空，別人的列號不動，帳號可以再用', () => {
  const s = setup(), rows = s.list().filter(a => a.name !== '李小華').map(a => [a.name, a.row]), lee = s.who('李小華');
  assert.deepStrictEqual(s.del('李小華').map(a => [a.name, a.row]), rows);
  assert.deepStrictEqual(Object.entries(s.row(lee.row)).filter(x => x[1]), [['在職', '已刪除']], '個人資料都清掉');
  assert.throws(() => s.h.login('lee', 'pass1234'), /bad_login/);
  assert.throws(() => s.call('lee', 'boot'), /need_login/, '已經登入的也馬上失效');
  assert.ok(!s.call('admin', 'listDuties').staff.some(a => a.name === '李小華'));
  assert.throws(() => s.call('admin', 'deleteAccount', { row: lee.row, rev: lee.rev }), /no_account/);
  s.call('admin', 'saveAccount', { name: '新同仁', id: 'lee', roles: ['填寫者'], on: true });
  assert.ok(s.who('新同仁').row > Math.max(...rows.map(x => x[1])), '新的人接在最後，不會用到空出來的列');
});

test('刪除填過紀錄的人：紀錄留著、同院區的主任還是審得到；帳號不能換別人用，本人可以加回來', () => {
  const s = setup();
  s.set('陳小美', '院區', '民雄');
  s.h.run("saveSetting_('院區清單', '民雄、大林')");
  const rec = submit(s, 'wang'), row = s.who('王小明').row;
  assert.deepStrictEqual(s.call('chen', 'reviewQueue').map(r => r.id), [rec]);
  s.del('王小明');
  const left = s.row(row);
  assert.deepStrictEqual([left['姓名'], left['帳號'], left['院區'], left['Email'], left['密碼雜湊'], left['職稱']], ['王小明', 'wang', '民雄', '', '', '']);
  assert.ok(!s.who('王小明'));
  assert.deepStrictEqual(s.call('chen', 'reviewQueue').map(r => [r.id, r.byName]), [[rec, '王小明']]);
  assert.strictEqual(s.call('chen', 'reviewRecord', rec, true, '').rec.status, '核可');
  assert.throws(() => s.call('admin', 'saveAccount', { name: '別人', id: 'wang', roles: ['填寫者'], on: true }), /gone_id/);
  assert.throws(() => s.call('admin', 'saveAccount', Object.assign({}, s.who('李小華'), { id: 'wang' })), /gone_id/);
  s.call('admin', 'saveAccount', { name: '王小明', id: 'wang', roles: ['填寫者'], on: true });
  assert.ok(s.who('王小明').row > row);
});

test('刪除時從指派拿掉，沒有人了就照負責單位；還原會全部放回去，密碼不存', () => {
  const s = setup(), cfg = no => s.call('admin', 'listFormConfig').find(f => f.no === no);
  s.call('admin', 'saveFormConfig', { no: '65', rev: cfg('65').rev, fill: '李小華', review: '' });
  s.call('admin', 'saveFormConfig', { no: '197', rev: cfg('197').rev, fill: '李小華、王小明', review: '' });
  const was = s.who('李小華');
  s.del('李小華');
  assert.strictEqual(cfg('65').assign.fill, '');
  assert.ok(cfg('65').assignees.includes('王小明'), '改由負責單位的人填');
  assert.strictEqual(cfg('197').assign.fill, '王小明');
  assert.ok(!/密碼雜湊|"鹽"|首次代碼/.test(JSON.stringify(s.h.sheets['還原資料'].d)), '密碼相關的欄位不存');
  s.call('admin', 'saveFormConfig', { no: '197', rev: cfg('197').rev, fill: '陳小美', review: '' });
  const id = s.last('刪除人員')[6], p = s.call('admin', 'undoInfo', id);
  assert.deepStrictEqual(texts(p), ['人員「李小華」：「已刪除」→「加回來」', '生命徵象表的指定填寫人：「（空）」→「李小華」']);
  assert.ok(p.notes.some(n => /197|廚房/.test(n) && /改過/.test(n)) && p.notes.some(n => /密碼/.test(n)), p.notes.join());
  s.undo(id);
  const now = s.who('李小華'), pick = a => [a.row, a.id, a.title, a.dept, a.campus, a.titles, a.roles, a.email, a.on];
  assert.deepStrictEqual(pick(now), pick(was));
  assert.strictEqual(now.hasPw, false);
  assert.strictEqual(cfg('65').assign.fill, '李小華');
  assert.strictEqual(cfg('197').assign.fill, '陳小美');
  assert.match(s.call('admin', 'undoInfo', id).why, /已經有這個人/);
  s.undo(s.last('還原')[6]);
  assert.strictEqual(s.who('李小華').on, false, '還原的還原：改成不在職');
});

test('刪除後，之前的修改不能再還原到那個人身上；帳號被別人用走時不能加回來', () => {
  const s = setup();
  s.call('admin', 'saveAccount', Object.assign({}, s.who('李小華'), { title: '護理長' }));
  const edit = s.last('人員')[6];
  submit(s, 'wang');
  s.del('李小華');
  assert.match(s.call('admin', 'undoInfo', edit).why, /已經不在了/);
  s.call('admin', 'saveAccount', { name: '別人', id: 'lee', roles: ['填寫者'], on: true });
  assert.match(s.call('admin', 'undoInfo', s.last('刪除人員')[6]).why, /已經有人用/);
});

test('誰能刪：不能刪自己、刪比自己高的；帶有職務或已經在用的要有那些權限；別人先改過會擋', () => {
  const s = setup(), grant = (on) => { const p = s.call('admin', 'getPerms'); s.call('admin', 'savePerms', { rev: p.rev, grant: { 管理員: p.grant['管理員'].filter(k => !/^(staff|duties)\./.test(k)).concat(on) } }); };
  assert.throws(() => s.del('張大明'), /self_delete/);
  assert.throws(() => s.del('李小華', 'boss'), /forbidden/);
  grant(['staff.view', 'staff.edit']);
  assert.throws(() => s.del('張大明', 'boss'), /forbidden/);
  assert.throws(() => s.del('李小華', 'boss'), /forbidden/, '已經在用的帳號要能重設密碼');
  grant(['staff.view', 'staff.edit', 'staff.password']);
  assert.throws(() => s.del('李小華', 'boss'), /forbidden/, '有職務的要能管職務');
  grant(['staff.view', 'staff.edit', 'staff.password', 'duties.manage']);
  const old = s.who('李小華');
  s.call('admin', 'saveAccount', Object.assign({}, old, { title: '護理長' }));
  assert.throws(() => s.call('boss', 'deleteAccount', { row: old.row, rev: old.rev }), /conflict/);
  assert.ok(s.del('李小華', 'boss').every(a => a.name !== '李小華'));
});
