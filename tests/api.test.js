// API 契約：具名參數、錯誤碼、職位權限、一人多職位、版本衝突。
// 執行：TZ=Asia/Taipei node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { load, FORMS, STAFF } = require('./harness');

// 許泰彬＝系統管理員、許哲源＝管理員、朱淑靜＝主任、王又生＝副主任、李婕瑀＝填寫者
const PEOPLE = [['許泰彬', 'admin'], ['許哲源', 'boss'], ['朱淑靜', 'chu'], ['王又生', 'wang'], ['李婕瑀', 'lee']];
function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1, row = n => sh.d.findIndex(r => r[0] === n) + 1;
  PEOPLE.forEach(([n, id]) => { sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234'); });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const post = q => {
    h.run('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false;');
    return JSON.parse(h.ctx.doPost({ postData: { contents: JSON.stringify(q) } }).s);
  };
  const tok = {};
  PEOPLE.forEach(([, id]) => { tok[id] = post({ fn: 'login', params: { id, pw: 'pass1234' } }).res.token; });
  const call = (who, fn, params) => post({ fn, tok: tok[who], params });
  const ok = (who, fn, params) => { const r = call(who, fn, params); assert.ok(!r.err, fn + '：' + r.err); return r.res; };
  return { h, post, call, ok };
}
/** 改一個職位的權限：on 加上、off 拿掉。 */
function setPerms(s, role, on, off) {
  const p = s.ok('admin', 'getPerms');
  const list = p.grant[role].filter(k => !(off || []).includes(k)).concat(on || []);
  return s.call('admin', 'savePerms', { rev: p.rev, grant: { [role]: list } });
}

test('具名參數與舊的位置參數結果相同；格式錯誤有錯誤碼與中文說明', () => {
  const s = setup();
  const today = s.h.run('today_()');
  const a = s.ok('wang', 'openRecord', { no: '211', cycle: '每日', label: today });
  assert.strictEqual(a.rec.rev, '', '還沒有紀錄時 rev 是空字串');
  assert.strictEqual(s.ok('wang', 'openForm', { no: '211' }).form.no, '211');
  const bad = s.call('wang', 'hashPlain_', {});
  assert.strictEqual(bad.code, 'bad_fn');
  assert.ok(bad.msg);
  assert.strictEqual(s.call('wang', 'openForm', 'x').code, 'bad_request');
  const miss = s.call('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, data: {}, action: 'submit' });
  assert.strictEqual(miss.code, 'missing');
  assert.match(miss.err, /^missing:/, 'err 保留舊格式');
  assert.match(miss.msg, /還有必填欄位沒填：.+/);
  assert.strictEqual(s.post({ fn: 'boot', tok: 'x', params: {} }).code, 'need_login');
});

test('預設權限與改版前相同；每支管理 API 都擋沒有權限的人', () => {
  const s = setup();
  const perms = who => s.ok(who, 'boot', {}).perms;
  const lee = perms('lee'), wang = perms('wang'), chu = perms('chu'), boss = perms('boss'), admin = perms('admin');
  assert.deepStrictEqual(Object.keys(lee).filter(k => lee[k]), ['forms.fill', 'records.export']);
  assert.ok(wang['review.do'] && !wang['review.all'] && !wang['overview.view']);
  assert.ok(chu['overview.view'] && chu['review.all'] && !chu['review.self']);
  assert.ok(boss['review.check'] && !boss['staff.view'] && !boss['settings.manage']);
  assert.ok(Object.values(admin).every(v => v === true));
  const gated = s.h.run('var T = apiTable_(); JSON.stringify(Object.keys(T).filter(function (k) { return T[k].perm && T[k].perm !== "records.export"; }))');
  JSON.parse(gated).forEach(fn => assert.strictEqual(s.call('lee', fn, {}).code, 'forbidden', fn));
  assert.ok(s.h.run('var T2 = apiTable_(); Object.keys(T2).every(function (k) { return T2[k].perm !== undefined && typeof T2[k].run === "function"; })'), '每支 API 都要寫明 perm');
});

test('職位權限：開啟後馬上生效，關閉後馬上擋掉，並寫入操作紀錄', () => {
  const s = setup();
  assert.strictEqual(s.call('boss', 'getLog', {}).code, 'forbidden');
  const saved = setPerms(s, '管理員', ['logs.view']);
  assert.ok(saved.res.grant['管理員'].includes('logs.view'));
  assert.ok(s.ok('boss', 'getLog', { n: 5 }).some(r => r[3] === '職位權限' && /查看操作紀錄/.test(r[5])));
  assert.strictEqual(s.ok('boss', 'boot', {}).can.admin, true);
  setPerms(s, '管理員', [], ['logs.view']);
  assert.strictEqual(s.call('boss', 'getLog', {}).code, 'forbidden');
  setPerms(s, '主任', [], ['overview.view']);
  assert.strictEqual(s.call('chu', 'overview', {}).code, 'forbidden');
  assert.strictEqual(s.ok('admin', 'getSettings', {}).values['職位權限'], undefined, '系統設定頁不出現權限的原始資料');
});

test('職位權限：系統管理員固定、不能分出權限管理、要先開上層權限、rev 不符會擋', () => {
  const s = setup();
  const p = s.ok('admin', 'getPerms');
  const save = grant => s.call('admin', 'savePerms', { rev: p.rev, grant }).code;
  assert.strictEqual(save({ '系統管理員': [] }), 'perm_locked');
  assert.strictEqual(save({ '管理員': ['perms.manage'] }), 'perm_locked');
  assert.strictEqual(save({ '管理員': ['staff.edit'] }), 'perm_needs');
  assert.strictEqual(save({ '管理員': ['toString'] }), 'bad_perm');
  assert.strictEqual(save({ '不存在': [] }), 'bad_role');
  assert.strictEqual(s.call('admin', 'savePerms', { grant: { '管理員': [] } }).code, 'bad_request');
  assert.strictEqual(setPerms(s, '主任', [], ['overview.view']).err, undefined);
  assert.strictEqual(save({ '主任': [] }), 'conflict');
});

test('有「修改人員」權限的人不能幫自己升級、不能動上級、沒有密碼權限不能重設密碼', () => {
  const s = setup();
  setPerms(s, '管理員', ['staff.view', 'staff.edit']);
  const list = s.ok('boss', 'listAccounts', {}), who = id => list.find(a => a.id === id);
  const edit = (id, o) => s.call('boss', 'saveAccount', Object.assign({ row: who(id).row, rev: who(id).rev, id, name: who(id).name, roles: who(id).roles, on: true }, o)).code;
  assert.strictEqual(edit('boss', { roles: ['系統管理員'] }), 'role_too_high');
  assert.strictEqual(edit('admin', {}), 'forbidden');
  assert.strictEqual(edit('lee', { pw: 'newpass1' }), 'forbidden');
  assert.strictEqual(s.call('boss', 'resetToFirstLogin', { ref: who('lee').row }).code, 'forbidden');
  assert.strictEqual(edit('lee', { email: 'lee@example.com' }), undefined);
  assert.strictEqual(edit('lee', { email: 'old@example.com' }), 'conflict', '用舊的 rev 再存一次');
});

test('一人多職位：權限取聯集；至少保留一位系統管理員', () => {
  const s = setup();
  const lee = s.ok('admin', 'listAccounts', {}).find(a => a.id === 'lee');
  const list = s.ok('admin', 'saveAccount', { row: lee.row, rev: lee.rev, id: 'lee', name: lee.name, roles: ['填寫者', '主任'], on: true });
  assert.deepStrictEqual(list.find(a => a.id === 'lee').roles, ['主任', '填寫者']);
  const b = s.ok('lee', 'boot', {});
  assert.deepStrictEqual(b.who.roles, ['主任', '填寫者']);
  assert.strictEqual(b.perms['overview.view'], true);
  // 舊版前端只送一個職位、而且沒改：其他職位不會不見
  const again = s.ok('admin', 'saveAccount', { row: lee.row, id: 'lee', name: lee.name, role: '主任', on: true });
  assert.deepStrictEqual(again.find(a => a.id === 'lee').roles, ['主任', '填寫者']);
  const me = again.find(a => a.id === 'admin');
  assert.strictEqual(s.call('admin', 'saveAccount', { row: me.row, id: 'admin', name: me.name, roles: ['主任'], on: true }).code, 'last_admin');
});

test('版本衝突：存檔、審核、表單設定、系統設定用舊的 rev 會擋；沒送 rev 照舊', () => {
  const s = setup();
  const today = s.h.run('today_()'), key = { no: '211', cycle: '每日', label: today };
  const first = s.ok('wang', 'saveRecord', { ...key, rev: '', data: { time: '08:00' }, action: 'draft' });
  assert.ok(first.rec.rev);
  // 另一個人也以為這一期還沒有人填
  const c = s.call('chu', 'saveRecord', { ...key, rev: '', data: { time: '09:00' }, action: 'draft' });
  assert.strictEqual(c.code, 'conflict');
  assert.strictEqual(c.detail.by, '王又生');
  const items = {};
  first.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: today, time: '08:10', who: '王又生', items, result: '全部正常' };
  const sub = s.ok('wang', 'saveRecord', { id: first.rec.id, rev: first.rec.rev, data, action: 'submit' });
  assert.strictEqual(s.call('chu', 'reviewRecord', { id: first.rec.id, ok: true, rev: first.rec.rev }).code, 'conflict', '不能核可沒看過的內容');
  const said = s.ok('chu', 'reviewRecord', { id: first.rec.id, ok: 'comment', comment: '看過了' });
  assert.strictEqual(said.rec.rev, sub.rec.rev, '留言不影響版本');
  assert.strictEqual(s.call('chu', 'reviewRecord', { id: first.rec.id }).code, 'bad_request', '少了 ok 不能當成退回');
  assert.strictEqual(s.ok('chu', 'reviewRecord', { id: first.rec.id, ok: true, rev: sub.rec.rev }).rec.status, '核可');
  assert.strictEqual(s.call('wang', 'saveRecord', { id: 'gone', no: '211', data, action: 'draft' }).code, 'no_rec');

  const rev = s.ok('admin', 'listFormConfig', {}).find(f => f.no === '197').rev;
  s.ok('admin', 'saveFormConfig', { no: '197', rev, resp: '護理師' });
  assert.strictEqual(s.call('admin', 'saveFormConfig', { no: '197', rev, resp: '會計' }).code, 'conflict');
  s.ok('admin', 'saveFormConfig', { no: '197', resp: '會計' });

  const st = s.ok('admin', 'getSettings', {});
  s.ok('admin', 'saveSettings', { rev: st.rev, '提前提醒天數': '5' });
  assert.strictEqual(s.call('admin', 'saveSettings', { rev: st.rev, '提前提醒天數': '6' }).code, 'conflict');
});
