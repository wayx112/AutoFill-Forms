// 一鍵審核：在清單上一次核可多份。權限、院區、別人先改過、複核，都和一份一份核可一樣。
// 執行：TZ=Asia/Taipei node --test tests/*.test.ts
import test from 'node:test';
import assert from 'node:assert';
import { load, FORMS, STAFF } from './harness.ts';

// 張大明＝系統管理員、林大同＝管理員、陳小美＝主任、王小明＝副主任（防火管理人）在民雄；徐大林（填寫者）在大林
const IDS = { 張大明: 'admin', 林大同: 'boss', 陳小美: 'chen', 王小明: 'wang', 徐大林: 'hsu' };
function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF.slice(0, 7).concat([['徐大林', '總務', '行政組', '是', '防火管理人', '填寫者', '']]) });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  Object.entries(IDS).forEach(([name, id]) => {
    const row = sh.d.findIndex(r => r[0] === name) + 1, set = (c, v) => sh.set(row, sh.d[0].indexOf(c) + 1, v);
    set('帳號', id); set('密碼', 'pass1234'); set('院區', /大林$/.test(name) ? '大林' : '民雄');
  });
  h.run("bumpCache_(); saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const tok: Record<string, string> = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  const call = (id, fn, ...a) => h.api(tok[id], fn, ...a);
  const perm = (role, key, on) => {
    const p = call('admin', 'getPerms'), had = p.grant[role].filter(k => k !== key);
    call('admin', 'savePerms', { rev: p.rev, grant: { [role]: on ? had.concat(key) : had } });
  };
  return { h, call, perm };
}
/** 送一份「日常火源自行檢查表」，back＝幾天前的那一期；edit 可以改內容。 */
function submit(s, who, back, edit?) {
  const label = s.h.run(`ymd_(addDays_(new Date(), -${back}))`), items = {};
  const cur = s.call(who, 'openRecord', { no: '211', cycle: '每日', label });
  const list = cur.schema.sections[1].fields[0].items;
  list.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: label, time: '08:10', who: '測試', items, result: '全部正常' };
  if (edit) edit(data, list);
  return s.call(who, 'saveRecord', { no: '211', cycle: '每日', label, data, action: 'submit' }).rec.id;
}
const pick = list => list.map(r => ({ id: r.id, rev: r.rev }));
const state = (s, id) => s.call('admin', 'openRecord', { id }).rec;

test('一次核可清單上的全部；過程和操作紀錄寫明是一鍵審核，每一份都能單獨還原', () => {
  const s = setup(), ids = [1, 2, 3].map(d => submit(s, 'wang', d));
  const out = s.call('chen', 'approveMany', { items: pick(s.call('chen', 'reviewQueue')) });
  assert.deepStrictEqual(out.done.map(x => x.id).sort(), ids.slice().sort());
  assert.ok(out.done.every(x => x.status === '核可'));
  assert.deepStrictEqual(out.skip, []);
  ids.forEach(id => {
    const r = state(s, id), last = r.history[r.history.length - 1];
    assert.deepStrictEqual([r.status, r.reviewer, last.act, last.bulk], ['核可', '陳小美', '核可', 1]);
  });
  assert.strictEqual(s.call('chen', 'reviewQueue').length, 0);
  const log = s.call('admin', 'getLog', 20).filter(r => r[3] === '核可');
  assert.strictEqual(log.length, 3);
  assert.ok(log.every(r => r[5] === '一鍵審核' && r[6]));
  s.call('admin', 'undoChange', { id: log[0][6], rev: s.call('admin', 'undoInfo', log[0][6]).rev });
  assert.deepStrictEqual(ids.map(id => state(s, id).status).sort(), ['核可', '核可', '送審'].sort());
});

test('一份一份核可的不會標成一鍵審核', () => {
  const s = setup(), id = submit(s, 'wang', 1);
  const h = s.call('chen', 'reviewRecord', id, true, '').rec.history;
  assert.ok(!('bulk' in h[h.length - 1]));
});

test('待審核清單標出內容裡的異常', () => {
  const s = setup();
  submit(s, 'wang', 1);
  submit(s, 'wang', 2, (d, list) => { d.items[list[0].k] = { v: '異常', note: '插座鬆動' }; d.result = '有異常'; d.fix = '已報修'; });
  submit(s, 'wang', 3, d => { d.result = '有異常'; d.fix = '已報修'; });
  const bad = s.call('chen', 'reviewQueue').sort((a, b) => (a.label < b.label ? 1 : -1)).map(r => r.bad);
  assert.deepStrictEqual(bad[0], []);
  assert.strictEqual(bad[1].length, 1, '同一件事不列兩次');
  assert.match(bad[1][0], /，插座鬆動$/);
  assert.strictEqual(bad[2].length, 1);
  assert.match(bad[2][0], /，有異常$/);
});

test('不能核可的跳過、說明原因，其他份照樣核可', () => {
  const s = setup(), [a, b, c] = [1, 2, 3].map(d => submit(s, 'wang', d)), other = submit(s, 'hsu', 4), own = submit(s, 'chen', 5);
  const all = pick(s.call('admin', 'reviewQueue'));
  assert.strictEqual(all.length, 5);
  // 打開清單之後：a 被填的人改過、b 被管理員先核可、c 沒有變；other 是大林的、own 是自己填的
  const cur = s.call('wang', 'openRecord', { id: a });
  s.call('wang', 'saveRecord', { id: a, rev: cur.rec.rev, data: Object.assign({}, cur.data, { time: '09:30' }), action: 'submit' });
  s.call('boss', 'reviewRecord', b, true, '');
  const out = s.call('chen', 'approveMany', { items: all.concat({ id: 'gone', rev: 'x' }) });
  assert.deepStrictEqual(out.done, [{ id: c, status: '核可' }]);
  assert.deepStrictEqual(Object.fromEntries(out.skip.map(x => [x.id, x.code])), { [a]: 'conflict', [b]: 'conflict', [other]: 'forbidden', [own]: 'forbidden', gone: 'no_rec' });
  assert.ok(out.skip.every(x => x.msg));
  assert.deepStrictEqual([a, b, other, own].map(id => state(s, id).status), ['送審', '核可', '送審', '送審']);
});

test('權限「一鍵審核」：預設能審核的職位都有，可以在職位權限拿掉；拿掉後還是能一份一份審', () => {
  const s = setup(), id = submit(s, 'hsu', 1), mine = submit(s, 'chen', 2);
  const d = s.call('admin', 'getPerms').defaults;
  assert.deepStrictEqual(['填寫者', '副主任', '主任', '管理員'].map(r => d[r].includes('review.bulk')), [false, true, true, true]);
  assert.throws(() => s.call('hsu', 'approveMany', { items: [{ id, rev: 'x' }] }), /forbidden/);
  s.perm('副主任', 'review.bulk', false);
  const q = s.call('wang', 'reviewQueue');
  assert.deepStrictEqual(q.map(r => r.id), [mine]);
  assert.strictEqual(s.call('wang', 'boot').perms['review.bulk'], false);
  assert.throws(() => s.call('wang', 'approveMany', { items: pick(q) }), /forbidden/);
  assert.strictEqual(s.call('wang', 'reviewRecord', mine, true, '').rec.status, '核可');
});

test('開啟複核：管理員一鍵審核的變成待複核，另一位管理員一鍵審核才核可', () => {
  const s = setup();
  s.h.run("saveSetting_('管理者審核需他人複核', '是')");
  const id = submit(s, 'wang', 1);
  assert.deepStrictEqual(s.call('admin', 'approveMany', { items: pick(s.call('admin', 'reviewQueue')) }).done, [{ id, status: '待複核' }]);
  assert.deepStrictEqual(s.call('admin', 'reviewQueue'), []);
  assert.deepStrictEqual(s.call('boss', 'approveMany', { items: pick(s.call('boss', 'reviewQueue')) }).done, [{ id, status: '核可' }]);
  assert.strictEqual(state(s, id).checker, '林大同');
});

test('送來的格式不對、沒有版本、重複或太多份都不收', () => {
  const s = setup(), id = submit(s, 'wang', 1), rev = s.call('chen', 'reviewQueue')[0].rev;
  [undefined, {}, { items: [] }, { items: [{ id }] }, { items: [{ id, rev }, { id, rev }] }, { items: [null] }, { items: Array.from({ length: 21 }, (_, i) => ({ id: 'x' + i, rev })) }]
    .forEach(o => assert.throws(() => s.call('chen', 'approveMany', o), /bad_request/, JSON.stringify(o)));
  assert.strictEqual(state(s, id).status, '送審');
});

test('內容讀不出來的紀錄不會被一鍵核可', () => {
  const s = setup(), id = submit(s, 'wang', 1), sh = s.h.sheets['填寫紀錄'];
  sh.set(sh.d.findIndex(r => r[0] === id) + 1, sh.d[0].indexOf('內容') + 1, '{壞掉');
  s.h.run('bumpCache_()');
  const out = s.call('chen', 'approveMany', { items: pick(s.call('chen', 'reviewQueue')) });
  assert.deepStrictEqual([out.done, out.skip.map(x => x.code)], [[], ['broken_rec']]);
});
