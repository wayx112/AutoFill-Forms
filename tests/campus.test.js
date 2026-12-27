// 審核只看自己院區：主任、副主任只審得到同院區的人填的；管理員、系統管理員不限，也可以在職位權限開放。
// 執行：TZ=Asia/Taipei node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { load, FORMS, STAFF } = require('./harness');

// 張大明＝系統管理員、林大同＝管理員、陳小美＝主任、王小明＝副主任（防火管理人）都在民雄；大林另外有一位主任和一位防火管理人
const MORE = [
  ['周大林', '主任', '主任室', '是', '主任', '主任', ''],
  ['徐大林', '總務', '行政組', '是', '防火管理人', '填寫者', '']
];
const IDS = { 張大明: 'admin', 林大同: 'boss', 陳小美: 'chen', 王小明: 'wang', 周大林: 'chou', 徐大林: 'hsu' };

function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF.slice(0, 7).concat(MORE) });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const set = (name, c, v) => { sh.set(sh.d.findIndex(r => r[0] === name) + 1, sh.d[0].indexOf(c) + 1, v); h.run('bumpCache_()'); };
  Object.entries(IDS).forEach(([name, id]) => {
    set(name, '帳號', id); set(name, '密碼', 'pass1234'); set(name, 'Email', id + '@example.com');
    set(name, '院區', /大林/.test(name) ? '大林' : '民雄');
  });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const tok = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  return { h, set, call: (id, fn, ...a) => h.api(tok[id], fn, ...a) };
}
/** 送一份「日常火源自行檢查表」，back＝幾天前的那一期。 */
function submit(s, who, back) {
  const label = s.h.run(`ymd_(addDays_(new Date(), -${back}))`), items = {};
  const cur = s.call(who, 'openRecord', { no: '211', cycle: '每日', label });
  cur.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: label, time: '08:10', who: '測試', items, result: '全部正常' };
  return s.call(who, 'saveRecord', { no: '211', cycle: '每日', label, data, action: 'submit' }).rec.id;
}
const ids = list => list.map(r => r.id).sort();

test('主任的待審核只有自己院區的；別院區的打得開，但不能核可、退回、留言、代修', () => {
  const s = setup(), mine = submit(s, 'wang', 1), other = submit(s, 'hsu', 2);
  assert.deepStrictEqual(ids(s.call('chen', 'reviewQueue')), [mine]);
  assert.deepStrictEqual(ids(s.call('chou', 'reviewQueue')), [other]);
  assert.strictEqual(s.call('chen', 'myTodo').reviews, 1, '首頁的數字和審核頁一致');
  const open = s.call('chen', 'openRecord', { id: other });
  assert.deepStrictEqual([open.can.review, open.can.coedit, open.can.comment], [false, false, false]);
  assert.throws(() => s.call('chen', 'reviewRecord', other, true, ''), /forbidden/);
  assert.throws(() => s.call('chen', 'reviewRecord', other, false, '退回'), /forbidden/);
  assert.throws(() => s.call('chen', 'reviewRecord', other, 'comment', '留言'), /forbidden/);
  assert.throws(() => s.call('chen', 'saveRecord', { id: other, data: open.data, action: 'coedit' }), /forbidden/);
  assert.throws(() => s.call('chen', 'saveRecord', { id: other, data: open.data, action: 'draft' }), /forbidden/, '換一種存法也不行');
  assert.strictEqual(s.call('chen', 'reviewRecord', mine, true, '').rec.status, '核可');
  assert.strictEqual(s.call('chou', 'reviewRecord', other, true, '').rec.status, '核可');
});

test('副主任也一樣；管理員、系統管理員不限院區', () => {
  const s = setup(), mine = submit(s, 'chen', 1), other = submit(s, 'hsu', 2);
  assert.deepStrictEqual(ids(s.call('wang', 'reviewQueue')), [mine]);
  assert.throws(() => s.call('wang', 'reviewRecord', other, true, ''), /forbidden/);
  ['admin', 'boss'].forEach(who => assert.deepStrictEqual(ids(s.call(who, 'reviewQueue')), [mine, other].sort(), who));
  assert.strictEqual(s.call('boss', 'reviewRecord', other, true, '').rec.status, '核可');
});

test('審過的紀錄也只列自己院區的，自己審過的一定看得到', () => {
  const s = setup(), mine = submit(s, 'wang', 1), other = submit(s, 'hsu', 2);
  s.call('admin', 'reviewRecord', mine, true, '');
  s.call('chou', 'reviewRecord', other, false, '請補照片');
  assert.deepStrictEqual(ids(s.call('chen', 'reviewHistory')), [mine]);
  assert.deepStrictEqual(ids(s.call('admin', 'reviewHistory')), [mine, other].sort());
  s.set('周大林', '院區', '民雄');
  assert.deepStrictEqual(ids(s.call('chou', 'reviewHistory')), [mine, other].sort(), '調院區後，自己審過的還在');
});

test('職位權限開了「審核其他院區的紀錄」就不限；帶複核權的主任也只能複核自己院區的', () => {
  const s = setup(), other = submit(s, 'hsu', 2);
  const grant = add => { const p = s.call('admin', 'getPerms'); s.call('admin', 'savePerms', { rev: p.rev, grant: { 主任: p.grant['主任'].concat(add) } }); };
  assert.ok(!s.call('admin', 'getPerms').defaults['主任'].includes('review.campuses'));
  grant(['review.check']);
  s.h.run("saveSetting_('管理者審核需他人複核', '是')");
  assert.strictEqual(s.call('admin', 'reviewRecord', other, true, '').rec.status, '待複核');
  assert.deepStrictEqual(s.call('chen', 'reviewQueue'), []);
  assert.throws(() => s.call('chen', 'reviewRecord', other, true, ''), /forbidden/);
  grant(['review.campuses']);
  assert.deepStrictEqual(ids(s.call('chen', 'reviewQueue')), [other]);
  assert.strictEqual(s.call('chen', 'reviewRecord', other, true, '').rec.status, '核可');
});

test('送審通知和畫面上的審核人：只有那個院區的；那個院區沒有審核人時，換成不限院區的人', () => {
  const s = setup();
  s.h.run("saveSetting_('通知方式', 'Email')");
  const mails = () => s.h.calls.splice(0).filter(c => c[0] === 'mail').map(c => c[1]).sort();
  const id = submit(s, 'hsu', 2);
  assert.deepStrictEqual(mails(), ['chou@example.com']);
  assert.deepStrictEqual(s.call('hsu', 'openRecord', { id }).form.reviewers, ['周大林']);
  assert.deepStrictEqual(s.call('hsu', 'openForm', '211').form.reviewers, ['周大林']);
  assert.ok(s.call('admin', 'openForm', '211').form.reviewers.length > 1, '不限院區的人看到全部審核人');
  s.set('周大林', '在職', '否');
  submit(s, 'hsu', 3);
  assert.deepStrictEqual(mails(), ['admin@example.com', 'boss@example.com']);
});
