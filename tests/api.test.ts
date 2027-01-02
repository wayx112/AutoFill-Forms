// API 契約：具名參數、錯誤碼、職位權限、一人多職位、版本衝突。
// 執行：TZ=Asia/Taipei node --test tests/*.test.ts
import test from 'node:test';
import assert from 'node:assert';
import { load, FORMS, STAFF } from './harness.ts';

// 張大明＝系統管理員、林大同＝管理員、陳小美＝主任、王小明＝副主任、李小華＝填寫者
const PEOPLE = [['張大明', 'admin'], ['林大同', 'boss'], ['陳小美', 'chen'], ['王小明', 'wang'], ['李小華', 'lee']];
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
  const tok: Record<string, string> = {};
  PEOPLE.forEach(([, id]) => { tok[id] = post({ fn: 'login', params: { id, pw: 'pass1234' } }).res.token; });
  const call = (who, fn, params) => post({ fn, tok: tok[who], params });
  const ok = (who, fn, params?) => { const r = call(who, fn, params); assert.ok(!r.err, fn + '：' + r.err); return r.res; };
  return { h, post, call, ok };
}
/** 改一個職位的權限：on 加上、off 拿掉。 */
function setPerms(s, role, on, off?) {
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
  const lee = perms('lee'), wang = perms('wang'), chen = perms('chen'), boss = perms('boss'), admin = perms('admin');
  assert.deepStrictEqual(Object.keys(lee).filter(k => lee[k]), ['forms.fill', 'records.export']);
  assert.ok(wang['review.do'] && !wang['review.all'] && !wang['overview.view']);
  assert.ok(chen['overview.view'] && chen['review.all'] && !chen['review.self']);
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
  assert.strictEqual(s.call('chen', 'overview', {}).code, 'forbidden');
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

/** 替一個職務勾權限（要先加到職位權限）。 */
const dutyPerms = (s, title, list) => s.call('admin', 'savePerms', { rev: s.ok('admin', 'getPerms').rev, grant: { ['職務：' + title]: list } });

test('職務也可以有權限：加到職位權限後才勾得到，負責的人馬上多出這些權限', () => {
  const s = setup(), row = n => s.ok('admin', 'listDuties', {}).staff.find(a => a.name === n).row;
  assert.strictEqual(dutyPerms(s, '護理師', []).code, 'bad_role', '還沒加到職位權限');
  const d = s.ok('admin', 'addDuty', { title: '志工隊長', rows: [row('李小華')], perm: true });
  assert.strictEqual(d.perms, true);
  assert.deepStrictEqual(d.duties.find(x => x.title === '志工隊長').perm, []);
  assert.ok(!('perm' in d.duties.find(x => x.title === '護理師')), '沒選的職務不會出現');
  const p = s.ok('admin', 'getPerms'), key = '職務：志工隊長';
  assert.deepStrictEqual(p.roles[p.roles.length - 1], { name: key, level: 0, people: 1, locked: false, duty: '志工隊長' });
  assert.deepStrictEqual([p.grant[key], p.defaults[key]], [[], []]);
  assert.strictEqual(s.call('lee', 'overview', {}).code, 'forbidden');
  assert.strictEqual(dutyPerms(s, '志工隊長', ['forms.fillAll']).code, 'perm_needs');
  assert.strictEqual(dutyPerms(s, '志工隊長', ['perms.manage']).code, 'perm_locked');
  const saved = dutyPerms(s, '志工隊長', ['overview.view', 'forms.viewAll', 'review.do']).res;
  assert.deepStrictEqual(saved.grant[key], ['forms.viewAll', 'review.do', 'overview.view']);
  assert.ok(!s.call('lee', 'overview', {}).err, '馬上生效');
  const perms = s.ok('lee', 'boot', {}).perms;
  assert.ok(perms['forms.fill'] && perms['overview.view'] && !perms['perms.manage'], '自己職位的權限還在，再加上職務的');
  assert.ok(s.ok('admin', 'listDuties', {}).staff.find(a => a.name === '李小華').canReview);
  assert.strictEqual(s.call('wang', 'overview', {}).code, 'forbidden', '沒有這個職務的人不變');
  // 督促單位是這個職務的表，他就是審核人
  const f = s.ok('admin', 'listFormConfig', {}).find(x => x.no === '65');
  s.ok('admin', 'saveFormConfig', { no: '65', rev: f.rev, sup: '志工隊長' });
  assert.deepStrictEqual(s.ok('admin', 'listFormConfig', {}).find(x => x.no === '65').reviewers, ['李小華']);
  s.ok('admin', 'saveFormConfig', { no: '65', rev: s.ok('admin', 'listFormConfig', {}).find(x => x.no === '65').rev, sup: '主任' });
  // 全部取消，還是列在職位權限頁
  assert.deepStrictEqual(dutyPerms(s, '志工隊長', []).res.grant[key], []);
  assert.strictEqual(s.call('lee', 'overview', {}).code, 'forbidden');
  dutyPerms(s, '志工隊長', ['overview.view']);
  // 換人、改名、併入、移除：權限跟著走
  const save = o => s.ok('admin', 'saveDuty', Object.assign({ title: '志工隊長', rows: [row('李小華')] }, o));
  save({ rows: [row('吳小玲')] });
  assert.strictEqual(s.call('lee', 'overview', {}).code, 'forbidden', '不負責了就沒有');
  save({});
  s.ok('admin', 'renameDuty', { from: '志工隊長', to: '志工組長' });
  assert.ok(!s.call('lee', 'overview', {}).err);
  assert.deepStrictEqual(Object.keys(s.ok('admin', 'getPerms').grant).slice(5), ['職務：志工組長']);
  s.ok('admin', 'renameDuty', { from: '志工組長', to: '護理師' });
  assert.strictEqual(s.call('lee', 'overview', {}).code, 'forbidden', '併入的話照原本那個職務的權限');
  assert.strictEqual(Object.keys(s.ok('admin', 'getPerms').grant).length, 5);
  s.ok('admin', 'saveDuty', { title: '護理師', rows: [row('李小華')], perm: true });
  dutyPerms(s, '護理師', ['overview.view']);
  s.ok('admin', 'saveDuty', { title: '護理師', rows: [row('李小華')] });
  assert.ok(!s.call('lee', 'overview', {}).err, '沒送 perm 就不變');
  s.ok('admin', 'saveDuty', { title: '護理師', rows: [row('李小華')], perm: false });
  assert.strictEqual(s.call('lee', 'overview', {}).code, 'forbidden');
  s.ok('admin', 'addDuty', { title: '司機', rows: [row('李小華')], perm: true });
  dutyPerms(s, '司機', ['overview.view']);
  s.ok('admin', 'deleteDuty', { title: '司機' });
  s.ok('admin', 'addDuty', { title: '司機', rows: [row('李小華')] });
  assert.strictEqual(s.call('lee', 'overview', {}).code, 'forbidden', '同名的新職務不會撿到以前的權限');
});

test('職務和系統職位同名不會混在一起；只剩權限的職務還是列得出來', () => {
  const s = setup();
  const list = s.ok('admin', 'listDuties', {}), rows = t => list.duties.find(d => d.title === t).people;
  s.ok('admin', 'saveDuty', { title: '副主任', rows: rows('副主任'), perm: true });
  dutyPerms(s, '副主任', ['logs.view']);
  const g = s.ok('admin', 'getPerms').grant;
  assert.ok(!g['副主任'].includes('logs.view') && g['職務：副主任'].includes('logs.view'));
  assert.ok(!s.call('wang', 'getLog', {}).err);
  s.ok('admin', 'saveDuty', { title: '夜班', rows: rows('護理師'), perm: true });
  s.ok('admin', 'saveDuty', { title: '夜班', rows: [] });
  assert.ok(s.ok('admin', 'listDuties', {}).duties.some(d => d.title === '夜班' && d.perm), '沒有人、沒有表單，權限還在就要看得到');
});

test('能管職務、能改人員的人，不能靠職務拿到自己沒有的權限', () => {
  const s = setup();
  const list = s.ok('admin', 'listDuties', {}), row = n => list.staff.find(a => a.name === n).row;
  s.ok('admin', 'addDuty', { title: '稽核', perm: true });
  s.ok('admin', 'addDuty', { title: '接待', perm: true });
  dutyPerms(s, '稽核', ['settings.manage']);
  dutyPerms(s, '接待', ['overview.view']);
  setPerms(s, '管理員', ['duties.manage', 'staff.view', 'staff.edit', 'staff.password', 'logs.view']);
  const boss = (fn, o) => s.call('boss', fn, o).code;
  const seen = s.ok('boss', 'listDuties', {});
  assert.ok(!seen.perms && seen.duties.every(d => !('perm' in d)), '不能改職位權限的人看不到');
  assert.strictEqual(boss('saveDuty', { title: '稽核', rows: [row('林大同')] }), 'duty_perm', '把自己加進去');
  assert.strictEqual(boss('renameDuty', { from: '稽核', to: '接待' }), 'duty_perm');
  assert.strictEqual(boss('renameDuty', { from: '執行長', to: '稽核' }), 'duty_perm', '把自己的職務改名成它');
  assert.strictEqual(boss('deleteDuty', { title: '稽核' }), 'duty_perm');
  assert.strictEqual(boss('saveDuty', { title: '接待', rows: [], perm: false }), 'forbidden', '加到職位權限只有系統管理員能改');
  assert.strictEqual(boss('addDuty', { title: '新職務', perm: true }), 'forbidden');
  assert.ok(!s.ok('admin', 'listDuties', {}).duties.some(d => d.title === '新職務'), '擋下來的時候什麼都沒寫');
  const me = () => s.ok('boss', 'listAccounts', {}).find(a => a.id === 'boss'), lee = () => s.ok('boss', 'listAccounts', {}).find(a => a.id === 'lee');
  const edit = (a, o) => boss('saveAccount', Object.assign({}, a, o));
  assert.strictEqual(edit(me(), { titles: me().titles + '、稽核' }), 'duty_perm', '從人員頁加也一樣');
  assert.strictEqual(edit(lee(), { titles: '接待' }), undefined, '權限沒超過自己的職務可以');
  s.ok('admin', 'saveDuty', { title: '稽核', rows: [row('李小華')] });
  assert.strictEqual(edit(lee(), { titles: '接待' }), 'forbidden', '帶有稽核的人，權限已經比他多');
  assert.strictEqual(boss('resetToFirstLogin', { ref: 'lee' }), 'forbidden', '重設他的密碼就能用他的權限');
  assert.strictEqual(boss('saveDuty', { title: '接待', rows: [row('林大同')] }), undefined);
  assert.deepStrictEqual(s.ok('admin', 'getPerms').grant['職務：接待'], ['overview.view']);
  assert.ok(!s.ok('boss', 'boot', {}).perms['settings.manage']);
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
  assert.strictEqual(edit('lee', { id: 'lee_old' }), 'forbidden', '改掉別人的帳號，再用空出來的帳號另開一個');
  const fresh = list.find(a => !a.id && !a.hasPw && a.role === '填寫者');
  assert.ok(!s.call('boss', 'saveAccount', { row: fresh.row, rev: fresh.rev, id: 'fresh1', name: fresh.name, roles: fresh.roles, on: true }).code, '還沒有帳號的人可以幫他設帳號');
  assert.strictEqual(edit('lee', { email: 'mine@gmail.com' }), 'forbidden', '換成自己的 Email，就能用 Google 登入別人的帳號');
  assert.strictEqual(edit('lee', { title: '護理長' }), undefined);
  assert.strictEqual(edit('lee', { title: '護理師' }), 'conflict', '用舊的 rev 再存一次');
  // 沒設密碼、只用 Google 登入過的人也一樣；沒登入過的還可以幫他填
  const f1 = () => s.ok('boss', 'listAccounts', {}).find(a => a.id === 'fresh1'), mail = email => s.call('boss', 'saveAccount', Object.assign({}, f1(), { email })).code;
  assert.strictEqual(mail('f1@gmail.com'), undefined);
  s.ok('boss', 'issueFirstCode', { ref: 'fresh1' });
  s.h.run('googleLogin_({ email: "f1@gmail.com", own: true })');
  assert.strictEqual(mail('mine@gmail.com'), 'forbidden');
  assert.strictEqual(s.call('boss', 'issueFirstCode', { ref: 'fresh1' }).code, 'forbidden');
});

test('有「修改人員」權限的人：不能改自己或別人的職務、不能動同級、不能拿到對方才有的權限', () => {
  const s = setup();
  setPerms(s, '管理員', ['staff.view', 'staff.edit', 'staff.password']);
  const find = id => s.ok('admin', 'listAccounts', {}).find(a => a.id === id);
  const edit = (id, o) => { const a = find(id); return s.call('boss', 'saveAccount', Object.assign({ row: a.row, rev: a.rev, id, name: a.name, roles: a.roles, titles: a.titles, on: true }, o)).code; };
  assert.strictEqual(edit('boss', { titles: '護理師' }), 'forbidden', '改自己的職務');
  assert.strictEqual(edit('lee', { titles: '會計' }), 'forbidden', '改別人的職務');
  assert.strictEqual(s.call('boss', 'saveAccount', { id: 'new1', name: '新人', roles: ['填寫者'], titles: '護理師', on: true }).code, 'forbidden');
  assert.strictEqual(edit('boss', { email: 'boss@example.com' }), undefined, '職務沒改就可以存自己的資料');
  assert.strictEqual(edit('lee', { roles: ['管理員'] }), 'role_too_high', '不能給和自己同級的職位');
  // 陳小美改成管理員：和 boss 同級
  const chen = find('chen');
  s.ok('admin', 'saveAccount', { row: chen.row, rev: chen.rev, id: 'chen', name: chen.name, roles: ['管理員'], on: true });
  assert.strictEqual(edit('chen', { on: false }), 'forbidden');
  assert.strictEqual(s.call('boss', 'resetToFirstLogin', { ref: 'chen' }).code, 'forbidden');
  assert.ok(s.ok('boss', 'resetToFirstLogin', { ref: 'wang' }).code);
  // 填寫者有管理員沒有的權限時，管理員不能重設他的密碼
  setPerms(s, '填寫者', ['logs.view']);
  assert.strictEqual(s.call('boss', 'resetToFirstLogin', { ref: 'lee' }).code, 'forbidden');
  // 系統管理員之間可以互改
  const boss = find('boss');
  s.ok('admin', 'saveAccount', { row: boss.row, rev: boss.rev, id: 'boss', name: boss.name, roles: ['系統管理員'], on: true });
  assert.ok(s.ok('boss', 'saveAccount', { row: find('admin').row, id: 'admin', name: find('admin').name, roles: ['系統管理員'], email: 'a@example.com', on: true }));
});

test('看不到的表：打開、列表、存檔、審核、刪除、上傳、輸出都會擋', () => {
  const s = setup();
  const today = s.h.run('today_()'), key = { no: '211', cycle: '每日', label: today };       // 李小華和這張表無關
  const rec = s.ok('wang', 'saveRecord', { ...key, data: { time: '08:00' }, action: 'draft' }).rec;
  const no = (fn, params) => assert.strictEqual(s.call('lee', fn, params).code, 'forbidden', fn);
  no('openForm', { no: '211' });
  no('listRecords', { no: '211' });
  no('newRecord', { no: '211' });
  no('openRecord', { id: rec.id });
  no('openRecord', key);
  no('saveRecord', { ...key, data: {}, action: 'draft' });
  no('saveRecord', { id: rec.id, data: {}, action: 'draft' });
  no('saveRecord', { id: rec.id, data: {}, action: 'coedit' });
  no('reviewRecord', { id: rec.id, ok: true });
  no('reviewRecord', { id: rec.id, ok: 'comment', comment: 'x' });
  no('deleteRecord', { id: rec.id });
  no('uploadFile', { no: '211', name: 'a.png', type: 'image/png', b64: 'AAAA' });
  no('exportRecord', { id: rec.id, fmt: 'PDF' });
  no('exportMonth', { no: '211', ym: today.slice(0, 7), fmt: 'PDF' });
  assert.deepStrictEqual(s.ok('lee', 'reviewQueue', {}), []);
  assert.ok(!s.ok('lee', 'listForms', {}).some(f => f.no === '211'));
});

test('人員那一列已經不在時不會變成新增；body 不是物件、帳號像公式都不會出事', () => {
  const s = setup();
  const n = s.ok('admin', 'listAccounts', {}).length;
  assert.strictEqual(s.call('admin', 'saveAccount', { row: 99, id: 'ghost', name: '不存在', roles: ['填寫者'], on: true }).code, 'no_account');
  assert.strictEqual(s.ok('admin', 'listAccounts', {}).length, n);
  [null, 5, 'x'].forEach(q => assert.strictEqual(s.post(q).code, 'bad_request'));
  const rows = [], sh = (s.h.sheets['修改紀錄'] = s.h.sheets['修改紀錄'] || s.h.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('修改紀錄')), add = sh.appendRow;
  sh.appendRow = v => { rows.push(v); add.call(sh, v); };
  s.post({ fn: 'login', params: { id: '=importxml("x")', pw: 'x' } });
  assert.strictEqual(rows[0][4], '\'=importxml("x")');
  const me = s.ok('admin', 'listAccounts', {}).find(a => a.id === 'admin');
  s.ok('admin', 'saveAccount', { row: me.row, id: 'admin', name: '=x()', roles: me.roles, on: true });
  s.ok('admin', 'saveDuty', { title: '社工', rows: [] });
  assert.strictEqual(rows[rows.length - 1][2], "'=x()", '姓名像公式');
});

test('職務負責人：人員清單以拿到鎖之後的為準；rows 不是陣列會擋', () => {
  const s = setup(), sh = s.h.sheets['員工'];
  assert.strictEqual(s.call('admin', 'saveDuty', { title: '社工', rows: 5 }).code, 'bad_request');
  const col = sh.d[0].indexOf('對應總表職稱（建議）') + 1, row = sh.d.findIndex(r => r[0] === '李小華') + 1;
  const during = fn => {                                          // 名單讀好之後、拿到鎖之前，別人先存了「會計」
    sh.set(row, col, '');
    s.h.ctx.other = () => sh.set(row, col, '會計、舊名');
    s.h.run('MEMO_ = {}; CACHE_ON_ = false; SESSION_ = sessionOf_(acctOf_("admin")); staff_(); other(); ' + fn);
    return String(sh.d[row - 1][col - 1]);
  };
  assert.strictEqual(during(`saveDuty({ title: '社工', rows: [${row}] })`), '會計、舊名、社工');
  assert.strictEqual(during("renameDuty({ from: '舊名', to: '新名' })"), '會計、新名');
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
  const c = s.call('chen', 'saveRecord', { ...key, rev: '', data: { time: '09:00' }, action: 'draft' });
  assert.strictEqual(c.code, 'conflict');
  assert.strictEqual(c.detail.by, '王小明');
  const items = {};
  first.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: today, time: '08:10', who: '王小明', items, result: '全部正常' };
  const sub = s.ok('wang', 'saveRecord', { id: first.rec.id, rev: first.rec.rev, data, action: 'submit' });
  assert.strictEqual(s.call('chen', 'reviewRecord', { id: first.rec.id, ok: true, rev: first.rec.rev }).code, 'conflict', '不能核可沒看過的內容');
  const said = s.ok('chen', 'reviewRecord', { id: first.rec.id, ok: 'comment', comment: '看過了' });
  assert.strictEqual(said.rec.rev, sub.rec.rev, '留言不影響版本');
  assert.strictEqual(s.call('chen', 'reviewRecord', { id: first.rec.id }).code, 'bad_request', '少了 ok 不能當成退回');
  assert.strictEqual(s.ok('chen', 'reviewRecord', { id: first.rec.id, ok: true, rev: sub.rec.rev }).rec.status, '核可');
  assert.strictEqual(s.call('wang', 'saveRecord', { id: 'gone', no: '211', data, action: 'draft' }).code, 'no_rec');

  const rev = s.ok('admin', 'listFormConfig', {}).find(f => f.no === '197').rev;
  s.ok('admin', 'saveFormConfig', { no: '197', rev, resp: '護理師' });
  assert.strictEqual(s.call('admin', 'saveFormConfig', { no: '197', rev, resp: '會計' }).code, 'conflict');
  s.ok('admin', 'saveFormConfig', { no: '197', resp: '會計' });

  const st = s.ok('admin', 'getSettings', {});
  s.ok('admin', 'saveSettings', { rev: st.rev, '提前提醒天數': '5' });
  assert.strictEqual(s.call('admin', 'saveSettings', { rev: st.rev, '提前提醒天數': '6' }).code, 'conflict');
});
