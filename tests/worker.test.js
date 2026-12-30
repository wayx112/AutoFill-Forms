// Cloudflare 版：apps-script/*.gs 打包後能在模擬環境執行（完整流程測試見 worker/README 用 wrangler dev）
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { load, FORMS, STAFF } = require('./harness');

test('Worker 打包：gas.js 能載入，登入流程能跑', async () => {
  execFileSync(process.execPath, [path.join(__dirname, '../worker/build.cjs')]);
  const { makeGas } = await import('../worker/src/gas.js');
  const { Book, Sheet } = await import('../worker/src/shim.js');
  const book = new Book(null);
  ['員工', '表單清單', '指派', '設定', '系統職位', '填寫紀錄', '修改紀錄', '提醒紀錄', '日曆事件'].forEach(n => book.sheets.set(n, new Sheet(n)));
  const gas = makeGas(book.globals({}));
  assert.throws(() => gas.login('nobody', 'x'), /bad_login/);
  assert.strictEqual(gas.session_('a|b|c|d'), null);
  assert.ok(book.sheets.get('員工').rows.length >= 1, '補上員工標題列');
});

// 用 Node 內建的 SQLite 當 D1（batch 是一筆交易，和 D1 相同）。舊版 Node 沒有就略過。
let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) {}
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(__dirname, '../worker/schema.sql'), 'utf8'));
  const run = s => ({ results: db.prepare(s.sql).all(...s.args) });
  const stmt = (sql, args) => ({ sql, args, bind: (...a) => stmt(sql, a), all: async () => run({ sql, args }), run: async () => run({ sql, args }), first: async () => run({ sql, args }).results[0] || null });
  return {
    prepare: sql => stmt(sql, []),
    batch: async list => {
      db.exec('BEGIN');
      try { const out = list.map(run); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  };
}
/** 員工：admin、chen 有密碼；wang 預設還沒設密碼。post 可以用 post(fn, args, tok, ip) 或 post({ fn, params, tok }, ip)。 */
async function startWorker(wangPw) {
  execFileSync(process.execPath, [path.join(__dirname, '../worker/build.cjs')]);
  const worker = (await import('../worker/src/index.js')).default;
  const { applyOps } = await import('../worker/src/shim.js');
  const env = { DB: fakeD1() }, pending = [];
  const ids = { 張大明: ['admin', 'pass1234'], 陳小美: ['chen', 'pass1234'], 王小明: ['wang', wangPw || ''] };
  const staff = STAFF.filter(r => r.length > 1).map((r, i) => r.concat(i ? ids[r[0]] || ['', ''] : ['帳號', '密碼']));
  await applyOps(env.DB, [{ t: 'grid', sheet: '員工', grid: staff }, { t: 'grid', sheet: '表單清單', grid: FORMS }]);
  const post = async (fn, args, tok, ip) => {
    const q = typeof fn === 'object' ? fn : { fn, args, tok };
    if (q === fn) ip = args;
    const req = new Request('https://api.example/', { method: 'POST', headers: { 'CF-Connecting-IP': ip || '1.1.1.1' }, body: JSON.stringify(q) });
    return (await worker.fetch(req, env, { waitUntil: p => pending.push(p) })).json();
  };
  const open = async () => (await worker.fetch(new Request('https://api.example/'), env, {})).json();
  return { post, open, env, settle: async () => { while (pending.length) await pending.shift(); } };
}
const count = list => list.reduce((o, x) => { const k = x.err || 'ok'; o[k] = (o[k] || 0) + 1; return o; }, {});

test('Worker：密碼錯 10 次鎖 10 分鐘；同時送、換大小寫都不能多試；別的帳號不受影響', { skip: !DatabaseSync }, async t => {
  const { post, settle } = await startWorker();
  const tries = await Promise.all(Array.from({ length: 40 }, (_, i) => post('login', [['chen', ' CHEN', 'chen@x.tw', 'chen' + ' '.repeat(i) + '@x', 'chen' + ' '.repeat(57) + i][i % 5], 'nope' + i])));
  assert.deepStrictEqual(count(tries), { bad_login: 10, locked: 30 });
  assert.strictEqual((await post('login', ['chen @x', 'pass1234'])).err, 'locked');
  assert.strictEqual((await post('login', ['chen', 'pass1234'])).err, 'locked');
  const tok = (await post('login', ['admin', 'pass1234'])).res.token;
  const log = (await post('getLog', [50], tok)).res.filter(r => r[3] === '登入失敗');
  assert.strictEqual(log.length, 10, '失敗有寫進操作紀錄');
  await settle();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 601000);
  assert.ok((await post('login', ['chen', 'pass1234'])).res, '10 分鐘後可以再登入');
  await settle();
});
test('Worker：登入成功會清掉錯誤次數；同一個來源錯太多次只擋那個來源', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker();
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 9; i++) assert.strictEqual((await post('login', ['chen', 'nope'])).err, 'bad_login');
    assert.ok((await post('login', ['chen', 'pass1234'])).res, '錯 9 次還能登入');
  }
  // 登入成功、帳號已鎖住的重試不算在來源的次數裡
  for (let i = 0; i < 20; i++) await post('login', ['admin', 'pass1234'], '', '9.9.9.9');
  for (let i = 0; i < 40; i++) await post('login', ['nobody', 'x'], '', '9.9.9.9');
  for (let i = 0; i < 289; i++) await post('login', ['nobody' + i, 'x'], '', '9.9.9.9');
  assert.ok((await post('login', ['chen', 'pass1234'], '', '9.9.9.9')).res, '只錯了 299 次');
  const rush = await Promise.all(Array.from({ length: 12 }, (_, i) => post('login', [i % 2 ? 'chen' : 'admin', 'pass1234'], '', '9.9.9.9')));
  assert.deepStrictEqual(count(rush), { ok: 12 }, '交班時很多人同時登入不會互相擋到');
  await post('login', ['nobody', 'x'], '', '9.9.9.9');
  assert.ok((await post('login', ['chen', 'pass1234'], '', '9.9.9.9')).res);
  await post('login', ['last', 'x'], '', '9.9.9.9');
  assert.strictEqual((await post('login', ['chen', 'pass1234'], '', '9.9.9.9')).err, 'locked');
  assert.ok((await post('login', ['chen', 'pass1234'])).res);
  await settle();
});
test('Worker：首次登入代碼錯 5 次作廢', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker();
  const tok = (await post('login', ['admin', 'pass1234'])).res.token;
  const code = (await post('issueFirstCode', ['wang'], tok)).res.code, wrong = code === '0000' ? '1111' : '0000';
  const errs = [];
  for (let i = 0; i < 5; i++) errs.push((await post('firstLogin', ['wang', wrong, 'newpass1'])).err);
  assert.deepStrictEqual(errs, ['wrong_code', 'wrong_code', 'wrong_code', 'wrong_code', 'expired_code']);
  assert.strictEqual((await post('firstLogin', ['wang', code, 'newpass1'])).err, 'wrong_code');
  const again = (await post('issueFirstCode', ['wang'], tok)).res.code;
  assert.ok((await post('firstLogin', ['wang', again, 'newpass1'])).res, '重發代碼後可以設定密碼');
  // 同時送很多組代碼也只比對 5 次；對的代碼在那之後也不能用
  const third = (await post('resetToFirstLogin', ['wang'], tok)).res.code, bad = third === '0000' ? '1111' : '0000';
  const many = await Promise.all(Array.from({ length: 10 }, () => post('firstLogin', ['wang', bad, 'newpass1'])));
  assert.deepStrictEqual(count(many), { wrong_code: 4, expired_code: 6 });
  assert.ok((await post('firstLogin', ['wang', third, 'newpass1'])).err);
  // 帳號鎖住時，管理員重設密碼後可以馬上登入
  for (let i = 0; i < 12; i++) await post('login', ['wang', 'nope']);
  const wang = (await post('listAccounts', [], tok)).res.find(a => a.id === 'wang');
  assert.ok((await post('saveAccount', [Object.assign({}, wang, { pw: 'newpass2' })], tok)).res);
  assert.ok((await post('login', ['wang', 'newpass2'])).res);
  await settle();
});
test('Worker：紀錄抄到試算表時，開頭像公式的文字不會變成公式', async () => {
  const { mirrorOps } = await import('../worker/src/shim.js');
  const ops = await mirrorOps(null, { grid: new Set(), recKeys: new Set(), recDel: [], append: { 修改紀錄: [['2026-12-22', '=importxml("x")', '+1', 'wang', 5]] } });
  assert.deepStrictEqual(ops[0].rows, [['2026-12-22', "'=importxml(\"x\")", "'+1", 'wang', 5]]);
});
test('Worker：抄到試算表失敗時，登入失敗不會把待補清單蓋成空的', { skip: !DatabaseSync }, async () => {
  const { post, env, settle } = await startWorker();
  await post('login', ['admin', 'nope']);                    // 第一次會補標題欄，那些要記
  await settle();
  await env.DB.prepare("DELETE FROM kv WHERE k LIKE 'pend%'").run();
  await post('login', ['admin', 'nope']);
  await settle();
  assert.strictEqual(await env.DB.prepare("SELECT v FROM kv WHERE k LIKE 'pend%'").first(), null);
});

test('Worker：刪除人員後列號不動、試算表那一列也清空；還原放回同一列', { skip: !DatabaseSync }, async () => {
  const { gridOf } = await import('../worker/src/shim.js');
  const { post, env, settle } = await startWorker('pass1234');
  const tok = (await post('login', ['admin', 'pass1234'])).res.token, list = async () => (await post('listAccounts', [], tok)).res;
  const was = await list(), chen = was.find(a => a.id === 'chen'), rows = l => l.filter(a => a.id !== 'chen').map(a => [a.name, a.row]);
  const left = await post({ fn: 'deleteAccount', params: { row: chen.row, rev: chen.rev }, tok });
  assert.deepStrictEqual(rows(left.res), rows(was));
  assert.deepStrictEqual(rows(await list()), rows(was), '存進資料庫後也一樣');
  await settle();
  const grid = await gridOf(env.DB, '員工');
  assert.deepStrictEqual(grid[chen.row - 1].filter(Boolean), ['已刪除']);
  assert.strictEqual((await post('login', ['chen', 'pass1234'])).err, 'bad_login');
  const id = (await post('getLog', [50], tok)).res.find(r => r[3] === '刪除人員')[6];
  const info = (await post('undoInfo', [id], tok)).res;
  assert.ok((await post({ fn: 'undoChange', params: { id, rev: info.rev }, tok })).res.ok);
  const back = (await list()).find(a => a.id === 'chen');
  assert.deepStrictEqual([back.row, back.name, back.roles, back.hasPw], [chen.row, chen.name, chen.roles, false]);
  await settle();
});

/** 把 Worker 接到模擬的 Google 端（tests/harness.js）；回傳 Google 端與記下的呼叫。 */
function linkGas(t, env) {
  const gas = load({}), sent = [];
  Object.assign(env, { SYNC_KEY: 'k'.repeat(32), GAS_URL: 'https://gas.example/exec' });
  Object.assign(gas.props, { syncKey: env.SYNC_KEY, workerUrl: 'https://api.example' });
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    sent.push(JSON.parse(o.body));
    gas.run('0');                                  // 每次呼叫都是新的執行環境
    return new Response(gas.ctx.doPost({ postData: { contents: o.body } }).s);
  });
  return { gas, sent };
}
// 2026-12-22 線上 D1 的標題列：「內容」四欄的名稱被清成 null
const BROKEN = ['紀錄ID', '表單序號', '表單名稱', '週期', '期別', '應完成日', '狀態', '填寫人帳號', '填寫人', '建立時間', '更新時間', '送審時間', '審核人', '審核時間', '審核意見', '輸出檔', '摘要',
  '', '', '', '', '審核人帳號', '複核人', '複核人帳號', '複核時間', '歷程', null, null, null, null];
const FIRE = { time: '07:50', who: '張大明', items: { gas: { v: '符合', note: '已關閉' } } };

for (const [name, head] of [['還沒有填寫紀錄表', null], ['標題的「內容」欄名已被清掉（線上現況）', BROKEN]]) {
  test('Worker：存檔後再打開，內容還在，抄到試算表的也是完整內容──' + name, { skip: !DatabaseSync }, async t => {
    const { post, env, settle } = await startWorker(), { gas } = linkGas(t, env);
    if (head) await env.DB.prepare("INSERT INTO rows (sheet, r, v) VALUES ('填寫紀錄', 1, ?)").bind(JSON.stringify(head)).run();
    const call = async (fn, ...args) => { const x = await post(fn, args, tok); assert.ok(!x.err, fn + ' ' + x.err); await settle(); return x.res; };
    const tok = (await post('login', ['admin', 'pass1234'])).res.token;
    const { rec: { label } } = await call('openRecord', { no: '211', cycle: '每日' });
    const { rec: { id }, data } = await call('saveRecord', { no: '211', cycle: '每日', label, data: FIRE, action: 'draft' });
    assert.strictEqual(data.who, '張大明');
    assert.deepStrictEqual((await call('openRecord', { id })).data, data);
    // 改一次再開：不會蓋成空白
    const v2 = Object.assign({}, data, { time: '08:10' });
    await call('saveRecord', { id, data: v2, action: 'draft' });
    assert.deepStrictEqual((await call('openRecord', { no: '211', cycle: '每日', label })).data, v2);
    // 標題列：四個欄名都在，而且不會重複
    const H = JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v);
    ['內容', '內容2', '內容3', '內容4'].forEach(b => assert.strictEqual(H.filter(x => x === b).length, 1, b));
    // Google 試算表那份
    const [gh, row] = gas.sheets['填寫紀錄'].d;
    assert.ok(!gh.includes('null'), gh.join());
    assert.strictEqual(row[0], id);
    assert.deepStrictEqual(JSON.parse(row[gh.indexOf('內容')]), v2);
    // 舊版清掉欄名、但已經有紀錄：升級後第一個動作就是打開它，也要看得到內容
    const nulls = H.map(x => (/^內容/.test(x) ? null : x));
    await env.DB.prepare("UPDATE rows SET v = ? WHERE sheet = '填寫紀錄' AND r = 1").bind(JSON.stringify(nulls)).run();
    assert.deepStrictEqual((await call('openRecord', { id })).data, v2);
    const names = h => h.filter(Boolean).sort();
    assert.deepStrictEqual(names(JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v)), names(H));
  });
}

test('Worker：輸出時剛好有人存檔或刪除，剛存的內容和狀態不會變回舊的，刪掉的不會回來', { skip: !DatabaseSync }, async t => {
  const { post, env, settle } = await startWorker(), tok = (await post('login', ['admin', 'pass1234'])).res.token;
  Object.assign(env, { SYNC_KEY: 'k'.repeat(32), GAS_URL: 'https://gas.example/exec' });
  let during = null, stale = null, sent = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const q = JSON.parse(o.body);
    if (q.fn !== '_call') { sent.push(...(q.ops || [])); return new Response('{"ok":true}'); }
    await during();                                // Google 還在產生檔案時，別人的動作先完成
    return new Response(JSON.stringify({ res: { files: [] }, ops: [stale.op(), { t: 'append', sheet: '修改紀錄', rows: [['t', '輸出']] }] }));
  });
  const call = async (fn, ...args) => { const x = await post(fn, args, tok); assert.ok(!x.err, fn + ' ' + x.err); return x.res; };
  const recs = async () => (await env.DB.prepare("SELECT v, big FROM rows WHERE sheet = '填寫紀錄' ORDER BY r").all()).results;
  const { rec: { label } } = await call('openRecord', { no: '211', cycle: '每日' });
  const { rec: { id }, data } = await call('saveRecord', { no: '211', cycle: '每日', label, data: FIRE, action: 'draft' });
  const [h, r] = await recs(), head = JSON.parse(h.v), row = JSON.parse(r.v);
  JSON.parse(r.big).forEach((x, i) => { row[head.indexOf(['內容', '內容2', '內容3', '內容4'][i])] = x; });
  row[head.indexOf('輸出檔')] = 'https://file';
  const link = async () => JSON.parse((await recs())[1].v)[head.indexOf('輸出檔')];
  stale = { op: () => ({ t: 'rows', sheet: '填寫紀錄', head, put: [row], del: [] }) };
  const v2 = Object.assign({}, data, { time: '08:10', date: label, result: '全部正常' });
  during = async () => { await call('saveRecord', { id, data: v2, action: 'submit' }); await settle(); sent = []; };
  await call('exportRecord', id, 'pdf');
  await settle();
  const again = sent.filter(x => x.sheet === '填寫紀錄' && x.t === 'rows').pop();      // 途中那次存檔抄過去時還沒有輸出檔，要再抄一次
  assert.strictEqual(again.put[0][again.head.indexOf('輸出檔')], 'https://file');
  const now = await call('openRecord', { id });
  assert.strictEqual(now.data.time, '08:10');
  assert.strictEqual(now.rec.status, '送審');
  assert.strictEqual(await link(), 'https://file');
  assert.strictEqual((await env.DB.prepare("SELECT COUNT(*) AS n FROM rows WHERE sheet = '修改紀錄' AND json_extract(v, '$[1]') = '輸出'").first()).n, 1);
  // 試算表剛好補了標題欄：送回來的是整張舊的表，只收輸出的那一筆
  const other = await call('saveRecord', { no: '211', cycle: '每日', label: '2026-01-02', data: FIRE, action: 'draft' });
  during = async () => {};
  stale.op = () => ({ t: 'grid', sheet: '填寫紀錄', grid: [head, row.map((x, i) => (i === head.indexOf('輸出檔') ? 'https://file2' : x)), row.map((x, i) => (i ? x : other.rec.id))] });
  await call('exportRecord', id, 'pdf');
  assert.strictEqual(await link(), 'https://file2');
  assert.strictEqual(JSON.parse((await recs())[2].v)[head.indexOf('輸出檔')], '', '別筆不動');
  assert.strictEqual((await call('openRecord', { id })).data.time, '08:10');
  // 輸出途中紀錄被刪掉：整張表或單列送回來都不會讓它再出現
  during = () => call('deleteRecord', id);
  await call('exportRecord', id, 'pdf');
  assert.strictEqual((await recs()).length, 2);
  await settle();
});

test('Worker：D1 還沒有資料時，登入帶金鑰轉給 Google 處理', { skip: !DatabaseSync }, async t => {
  const { post, env, settle } = await startWorker(), { gas, sent } = linkGas(t, env);
  gas.sheets['員工'] = gas.run("ss_().insertSheet('員工')");
  STAFF.filter(r => r.length > 1).forEach((r, i) => gas.sheets['員工'].appendRow(r.concat(i ? [r[0] === '張大明' ? 'admin' : '', r[0] === '張大明' ? 'pass1234' : ''] : ['帳號', '密碼'])));
  await env.DB.prepare('DELETE FROM rows').run();
  assert.ok((await post('login', ['admin', 'pass1234'])).res.token);
  await settle();
  assert.ok(sent.every(q => q.key === env.SYNC_KEY));
});

// ---------- 新後端：退回處理過程、同時存檔、補欄位 ----------
test('Worker：登入錯 10 次會鎖住（失敗次數要寫回 D1）', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker('pass1234');
  for (let i = 0; i < 10; i++) assert.strictEqual((await post({ fn: 'login', params: { id: 'wang', pw: 'nope' } })).code, 'bad_login');
  assert.strictEqual((await post({ fn: 'login', params: { id: 'wang', pw: 'pass1234' } })).code, 'locked');
  assert.ok((await post({ fn: 'login', params: { id: 'chen', pw: 'pass1234' } })).res.token, '別的帳號不受影響');
  await settle();
});

test('Worker：同時送很多次、換大小寫也只能試 10 次；登入成功清掉次數；同一來源錯太多只擋那個來源', { skip: !DatabaseSync }, async t => {
  const { post, settle } = await startWorker('pass1234');
  const login = (id, pw, ip) => post({ fn: 'login', params: { id, pw } }, ip);
  for (let i = 0; i < 9; i++) await login('wang', 'nope');
  assert.ok((await login('wang', 'pass1234')).res, '錯 9 次還能登入');
  for (let i = 0; i < 9; i++) assert.strictEqual((await login('wang', 'nope')).code, 'bad_login', '成功後重新計次');
  const tries = await Promise.all(Array.from({ length: 40 }, (_, i) => login(['chen', ' CHEN', 'chen@x.tw', 'chen' + ' '.repeat(i) + '@x', 'chen' + ' '.repeat(57) + i][i % 5], 'nope' + i)));
  assert.strictEqual(tries.filter(x => x.code === 'bad_login').length, 10);
  assert.strictEqual(tries.filter(x => x.code === 'locked').length, 30);
  assert.strictEqual((await login('chen @x', 'pass1234')).code, 'locked');
  for (let i = 0; i < 40; i++) await login('nobody', 'x', '9.9.9.9');          // 只有前 10 次算在來源的次數裡
  for (let i = 0; i < 289; i++) await login('nobody' + i, 'x', '9.9.9.9');
  assert.ok((await login('admin', 'pass1234', '9.9.9.9')).res, '只錯了 299 次');
  const rush = await Promise.all(Array.from({ length: 3 }, () => login('admin', 'pass1234', '9.9.9.9')));
  assert.ok(rush.every(x => x.res), '交班時很多人同時登入不會互相擋到：' + rush.map(x => x.code));
  await login('last', 'x', '9.9.9.9');
  assert.strictEqual((await login('admin', 'pass1234', '9.9.9.9')).code, 'locked');
  // 鎖住時，管理員重設後可以馬上用新代碼登入；代碼同時亂猜也只比對 5 次
  const tok = (await login('admin', 'pass1234')).res.token;
  for (let i = 0; i < 12; i++) await login('wang', 'nope');
  const first = (code, id) => post({ fn: 'firstLogin', params: { id: id || 'wang', code, pw: 'newpass1' } });
  const c1 = (await post({ fn: 'resetToFirstLogin', tok, params: { ref: 'wang' } })).res.code;
  assert.ok((await first(c1)).res, '重設後馬上可以登入');
  const c2 = (await post({ fn: 'resetToFirstLogin', tok, params: { ref: 'wang' } })).res.code;
  await Promise.all(Array.from({ length: 9 }, () => first(c2 === '0000' ? '1111' : '0000')));
  assert.strictEqual((await first(c2)).code, 'wrong_code', '代碼已作廢');
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 601000);
  assert.ok((await login('chen', 'pass1234')).res, '10 分鐘後可以再登入');
  await settle();
});

test('Worker：存檔後重新打開、再存一次，內容都還在', { skip: !DatabaseSync }, async () => {
  const { post, settle, env } = await startWorker('pass1234');
  const tok = (await post({ fn: 'login', params: { id: 'wang', pw: 'pass1234' } })).res.token;
  const label = (await post({ fn: 'boot', tok, params: {} })).res.today;
  const save = o => post({ fn: 'saveRecord', tok, params: { no: '211', cycle: '每日', label, action: 'draft', ...o } });
  const rec = (await save({ data: { time: '08:00' } })).res.rec;
  const again = (await post({ fn: 'openRecord', tok, params: { id: rec.id } })).res;
  assert.strictEqual(again.data.time, '08:00');
  const next = await save({ id: rec.id, rev: again.rec.rev, data: { time: '09:00' } });
  assert.ok(next.res, JSON.stringify(next));
  assert.strictEqual((await post({ fn: 'openRecord', tok, params: { id: rec.id } })).res.data.time, '09:00');
  const head = JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v);
  const names = ['內容', '內容2', '內容3', '內容4', '退回時內容', '退回時內容2', '退回時內容3', '退回時內容4'];
  assert.deepStrictEqual(head.filter(x => /內容\d?$/.test(String(x))), names);
  // 舊版已經把標題列的內容欄名清掉的資料庫：打開就補回原位，之前存的內容讀得到
  const broken = JSON.stringify(head.map(x => (names.includes(x) ? null : x)));
  await env.DB.prepare("UPDATE rows SET v = ? WHERE sheet = '填寫紀錄' AND r = 1").bind(broken).run();
  assert.strictEqual((await post({ fn: 'openRecord', tok, params: { id: rec.id } })).res.data.time, '09:00');
  assert.deepStrictEqual(JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v), head);
  await settle();
});

test('Worker：升級前的資料庫沒有「退回時內容」欄，舊紀錄讀得到；退回留底、核可清掉，都存得進 D1', { skip: !DatabaseSync }, async () => {
  const { post, settle, env } = await startWorker('pass1234');
  const tok = {};
  for (const id of ['wang', 'chen']) tok[id] = (await post({ fn: 'login', params: { id, pw: 'pass1234' } })).res.token;
  const go = async (who, fn, params) => { const x = await post({ fn, tok: tok[who], params }); assert.ok(!x.err, fn + '：' + x.err); return x.res; };
  const boot = await go('wang', 'boot', {});
  assert.deepStrictEqual(boot.features, { flow: true, perms: true, myRecords: true, undo: true, old: false });
  const { schema } = await go('wang', 'openForm', { no: '211' }).then(() => go('wang', 'openRecord', { no: '211', cycle: '每日', label: boot.today }));
  assert.ok(schema);
  let rec = (await go('wang', 'saveRecord', { no: '211', cycle: '每日', label: boot.today, action: 'draft', data: { time: '08:00' } })).rec;
  // 還原成升級前：標題只有 4 個內容欄，big 也只有 4 格
  const row = async r => env.DB.prepare("SELECT v, big FROM rows WHERE sheet = '填寫紀錄' AND r = ?").bind(r).first();
  const head = JSON.parse((await row(1)).v), old = await row(2);
  await env.DB.prepare("UPDATE rows SET v = ? WHERE sheet = '填寫紀錄' AND r = 1").bind(JSON.stringify(head.slice(0, -4))).run();
  await env.DB.prepare("UPDATE rows SET v = ?, big = ? WHERE sheet = '填寫紀錄' AND r = 2").bind(JSON.stringify(JSON.parse(old.v).slice(0, -4)), JSON.stringify(JSON.parse(old.big).slice(0, 4))).run();
  const opened = await go('wang', 'openRecord', { id: rec.id });
  assert.strictEqual(opened.data.time, '08:00');
  assert.strictEqual(opened.base, null);
  assert.strictEqual(opened.rec.rev, rec.rev, '升級不會讓人存檔時誤報衝突');
  // 直接改成送審，走退回 → 存草稿 → 核可
  const st = head.indexOf('狀態');
  const set = async s => { const v = JSON.parse((await row(2)).v); v[st] = s; await env.DB.prepare("UPDATE rows SET v = ? WHERE sheet = '填寫紀錄' AND r = 2").bind(JSON.stringify(v)).run(); };
  await set('送審');
  await go('chen', 'reviewRecord', { id: rec.id, ok: false, comment: '時間不對' });
  await go('wang', 'saveRecord', { id: rec.id, action: 'draft', data: { time: '09:30' } });
  const back = await go('wang', 'openRecord', { id: rec.id });
  assert.deepStrictEqual([back.rec.status, back.base.time, back.data.time], ['退回', '08:00', '09:30']);
  assert.strictEqual(JSON.parse((await row(2)).big).length, 8);
  await set('送審');
  const done = await go('chen', 'reviewRecord', { id: rec.id, ok: true });
  assert.deepStrictEqual([done.rec.status, done.base, done.data.time], ['核可', null, '09:30']);
  assert.strictEqual((await go('wang', 'myRecords', {}))[0].id, rec.id);
  await settle();
});

test('Worker：少了某個內容欄名時，其他欄不會錯位；只缺「內容～內容4」時會補回來', { skip: !DatabaseSync }, async () => {
  const { applyOps, gridOf, mirrorOps, Book } = await import('../worker/src/shim.js');
  const { env, settle } = await startWorker('pass1234');
  const H = ['紀錄ID', '表單序號', '內容', '內容2', '內容3', '內容4', '退回時內容', '退回時內容2', '退回時內容3', '退回時內容4'];
  const row = ['x1', '211', 'a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4'];
  const put = async () => { await applyOps(env.DB, [{ t: 'grid', sheet: '填寫紀錄', grid: [H, row] }]); };
  const setHead = h => env.DB.prepare("UPDATE rows SET v = ? WHERE sheet = '填寫紀錄' AND r = 1").bind(JSON.stringify(h)).run();
  const read = async () => {
    const b = await new Book(env.DB).load(); await b.loadBig([2]);
    const sh = b.sheets.get('填寫紀錄'), o = {};
    sh.rows[0].vals.forEach((h, i) => { if (h) o[h] = sh.rows[1].vals[i]; });
    return o;
  };
  await put();
  await setHead(H.map(h => (h === '內容4' ? '' : h)));                    // 有人在試算表刪掉一個用不到的欄名
  let o = await read();
  assert.deepStrictEqual([o['內容3'], o['內容4'], o['退回時內容'], o['退回時內容4']], ['a3', 'a4', 'b1', 'b4'], '欄名補回來，內容也讀得到');
  assert.deepStrictEqual((await gridOf(env.DB, '填寫紀錄'))[1].slice(4), ['a3', '', 'b1', 'b2', 'b3', 'b4']);
  const ops = await mirrorOps(env.DB, { grid: new Set(), recKeys: new Set(['x1']), recDel: [], append: {} });
  assert.deepStrictEqual(ops[0].put[0].slice(4), ['a3', '', 'b1', 'b2', 'b3', 'b4']);
  await put();
  await setHead(H.map(h => (/^內容/.test(h) ? '' : h)));
  o = await read();
  assert.deepStrictEqual([o['內容'], o['內容4'], o['退回時內容'], o['退回時內容4']], ['a1', 'a4', 'b1', 'b4']);
  await settle();
});

test('Worker：輸出時 Google 帶回舊的整列，只收「輸出檔」；補欄位只送標題，不送整張表', { skip: !DatabaseSync }, async () => {
  const { gridOf } = await import('../worker/src/shim.js');
  const { post, settle, env } = await startWorker('pass1234');
  const sent = [], real = globalThis.fetch;
  let reply = null;
  env.GAS_URL = 'https://gas.example/'; env.SYNC_KEY = 'k'.repeat(24);
  globalThis.fetch = async (u, o) => { const q = JSON.parse(o.body); sent.push(q); return new Response(JSON.stringify(q.fn === '_call' ? reply() : { ok: true })); };
  try {
    const login = (await post({ fn: 'login', params: { id: 'wang', pw: 'pass1234' } })).res, tok = login.token;
    assert.strictEqual(login.id, 'wang');
    const go = async (fn, params) => { const x = await post({ fn, tok, params }); assert.ok(!x.err, fn + '：' + x.err); return x.res; };
    const label = (await go('boot', {})).today;
    const rec = (await go('saveRecord', { no: '211', cycle: '每日', label, action: 'draft', data: { time: '08:00' } })).rec;
    await settle();
    const ops = sent.filter(q => q.fn === '_mirror').flatMap(q => q.ops).filter(o => o.sheet === '填寫紀錄');
    assert.ok(ops.length && ops.every(o => o.t === 'rows'), '填寫紀錄不整張送');
    assert.ok(ops[0].head.includes('退回時內容4'));
    const old = await gridOf(env.DB, '填寫紀錄');                                  // 試算表當時的樣子
    old[1][old[0].indexOf('輸出檔')] = 'https://file';
    await go('saveRecord', { id: rec.id, action: 'draft', data: { time: '10:30' } });
    reply = () => ({ res: [], ops: [{ t: 'grid', sheet: '填寫紀錄', grid: old }, { t: 'rows', sheet: '填寫紀錄', head: old[0], put: [old[1], ['gone', '211']], del: [] }] });
    await go('exportRecord', { id: rec.id, fmt: 'PDF' });
    const now = await go('openRecord', { id: rec.id });
    assert.strictEqual(now.data.time, '10:30');
    const grid = await gridOf(env.DB, '填寫紀錄');
    assert.strictEqual(grid[1][grid[0].indexOf('輸出檔')], 'https://file');
    assert.strictEqual(grid.length, 2, '已刪除的紀錄不會變回一列');
    await settle();
  } finally { globalThis.fetch = real; }
});

test('Worker：兩人同時存同一份，只有一個成功；用網址代號打開讀得到內容', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker('pass1234');
  const tok = {};
  for (const id of ['wang', 'chen']) tok[id] = (await post({ fn: 'login', params: { id, pw: 'pass1234' } })).res.token;
  const boot = (await post({ fn: 'boot', tok: tok.wang, params: {} })).res;
  const key = { no: '211', cycle: '每日', label: boot.today };
  const save = (who, time, more) => post({ fn: 'saveRecord', tok: tok[who], params: { ...key, data: { time }, action: 'draft', ...more } });
  // 兩人同時新增同一期
  const a = await Promise.all([save('wang', '08:00', { rev: '' }), save('chen', '09:00', { rev: '' })]);
  assert.deepStrictEqual(a.map(x => x.code || 'ok').sort(), ['conflict', 'ok']);
  const rec = a.find(x => x.res).res.rec;
  assert.strictEqual((await post({ fn: 'listRecords', tok: tok.chen, params: { no: '211' } })).res.length, 1, '不會變成兩份');
  // 兩人同時改同一份
  const b = await Promise.all([save('wang', '08:01', { id: rec.id, rev: rec.rev, data: { time: '08:01', who: '王小明' } }), save('chen', '09:01', { id: rec.id, rev: rec.rev, data: { time: '09:01', who: '陳小美' } })]);
  assert.deepStrictEqual(b.map(x => x.code || 'ok').sort(), ['conflict', 'ok']);
  // 首頁待辦用「表單代號＋期別代號」打開
  const pa = (await post({ fn: 'openForm', tok: tok.wang, params: { no: '211' } })).res.periods.find(p => p.label === boot.today).pa;
  const opened = (await post({ fn: 'openRecord', tok: tok.wang, params: { no: boot.aliases['211'], pa } })).res;
  assert.strictEqual(opened.rec.id, rec.id);
  assert.match(opened.data.time, /^0[89]:01$/);
  await settle();
});

// ---------- 少讀一點：不夠再補讀 ----------
/** 一張每日表，每天一筆，共 n 天（最後一筆是今天），內容是 {time, memo}。extra＝內容欄右邊還有別的欄。 */
async function withDaily(n, extra) {
  const w = await startWorker(), { applyOps } = await import('../worker/src/shim.js'), sql = [];
  const day = i => new Date(Date.now() + 8 * 3600e3 - i * 864e5).toISOString().slice(0, 10);
  const head = ['紀錄ID', '表單序號', '表單名稱', '週期', '期別', '應完成日', '狀態', '填寫人帳號', '填寫人', '內容', '內容2', '內容3', '內容4'].concat(extra ? ['新欄'] : []);
  const rows = Array.from({ length: n }, (_, k) => n - 1 - k).map(i => ['rec' + i, '211', '日常火源自行檢查表', '每日', day(i), day(i), '核可', 'chen', '甲', JSON.stringify({ time: '07:50', memo: '第' + i + '天前' }), '', '', ''].concat(extra ? ['x'] : []));
  await applyOps(w.env.DB, [{ t: 'grid', sheet: '填寫紀錄', grid: [head, ...rows] }]);
  const prepare = w.env.DB.prepare;
  w.env.DB.prepare = q => { const wrap = s => Object.assign(s, { bind: (b => (...a) => { sql.push([q, a]); return b(...a); })(s.bind) }); return wrap(prepare(q)); };
  const tok = (await w.post('login', ['admin', 'pass1234'])).res.token;
  const call = async (fn, ...args) => { sql.length = 0; const x = await w.post(fn, args, tok); assert.ok(!x.err, fn + ' ' + x.err); await w.settle(); return x.res; };
  /** 上一次呼叫讀了幾筆紀錄的內容、有沒有讀全部紀錄。 */
  const read = () => ({ big: sql.filter(([q]) => /, big FROM rows WHERE sheet = \? AND r IN/.test(q)).reduce((t, [, a]) => t + a.length - 1, 0), all: sql.some(([q, a]) => /ORDER BY sheet, r/.test(q) && a.includes('填寫紀錄')) });
  return Object.assign(w, { call, read, day });
}
for (const extra of [false, true]) {
  test('Worker：用網址代號打開已存的那一期，看得到內容和上一期' + (extra ? '（內容欄右邊還有別的欄）' : ''), { skip: !DatabaseSync }, async () => {
    const { call, day } = await withDaily(20, extra), memo = i => '第' + i + '天前';
    const { form: { alias }, periods } = await call('openForm', '211');
    for (const i of [0, 3, 15]) {
      const p = periods.find(x => x.label === day(i)), byCode = await call('openRecord', { no: alias, pa: p.pa });
      assert.strictEqual(byCode.data.memo, memo(i));
      assert.strictEqual(byCode.prev.data.memo, memo(i + 1));
      assert.deepStrictEqual(await call('openRecord', { no: '211', cycle: '每日', label: day(i) }), byCode);
      assert.deepStrictEqual(await call('openRecord', { id: 'rec' + i }), byCode);
    }
    assert.strictEqual((await call('newRecord', alias)).prev.data.memo, memo(1));
  });
}
test('Worker：打開一筆紀錄只讀用得到的內容；用不到紀錄的功能不讀全部紀錄', { skip: !DatabaseSync }, async () => {
  const { call, read } = await withDaily(200);
  await call('openRecord', { id: 'rec100' });
  assert.ok(read().big >= 2 && read().big <= 5, '讀了 ' + read().big + ' 筆內容');
  await call('openRecord', { no: '211', cycle: '每日' });
  assert.ok(read().big <= 5);
  for (const fn of ['listForms', 'listStaffPage', 'listDuties', 'listFormConfig']) { await call(fn); assert.ok(!read().all, fn); }
  await call('boot', true);
  assert.ok(read().all, '待辦要看全部紀錄');
  // 存檔只改到那一筆，其他紀錄的內容不變
  await call('saveRecord', { id: 'rec100', data: { time: '09:00' }, action: 'draft' });
  assert.strictEqual((await call('openRecord', { id: 'rec100' })).data.time, '09:00');
  assert.strictEqual((await call('openRecord', { id: 'rec101' })).data.memo, '第101天前');
});
test('Worker：待審核清單和一鍵審核一次讀好用得到的內容；別人剛審過很多份時照樣回得來', { skip: !DatabaseSync }, async () => {
  const { env, call, read } = await withDaily(60);
  // 30 份還沒審：清單只讀這 30 份的內容，不讀已經核可的
  await env.DB.prepare("UPDATE rows SET v = json_set(v, '$[6]', '送審') WHERE sheet = '填寫紀錄' AND r BETWEEN 2 AND 31").bind().run();
  const q = await call('reviewQueue');
  assert.deepStrictEqual([q.length, read().big], [30, 30]);
  const items = q.map(r => ({ id: r.id, rev: r.rev }));
  const out = await call('approveMany', { items: items.slice(0, 20) });
  assert.deepStrictEqual([out.done.length, out.skip.length, read().big], [20, 0, 20]);
  assert.strictEqual((await call('reviewQueue')).length, 10);
  const { data, rec } = await call('openRecord', { id: items[0].id });
  assert.deepStrictEqual([rec.status, rec.reviewer, data.time], ['核可', '張大明', '07:50'], '內容不受影響');
  // 同一批再送一次（例如網路斷掉重送）：全部跳過，不會變成 busy
  const again = await call('approveMany', { items: items.slice(0, 20) });
  assert.deepStrictEqual([again.done.length, new Set(again.skip.map(x => x.code))], [0, new Set(['conflict'])]);
  assert.strictEqual((await call('approveMany', { items: items.slice(20) })).done.length, 10);
});
test('Worker：用到沒先載入的資料時會記下來補讀，不會當成空白', { skip: !DatabaseSync }, async () => {
  const { env } = await withDaily(5), { Book } = await import('../worker/src/shim.js');
  const rec = b => b.sheets.get('填寫紀錄');
  // 只載入標題列：碰到其他列就丟錯並記下來，就算程式自己接住了也查得到
  const a = await new Book(env.DB).load([], false);
  assert.strictEqual(rec(a).getRange(1, 1, 1, 3).getValues()[0][0], '紀錄ID');
  assert.strictEqual(a.missing(), null);
  for (const f of [s => s.getLastRow(), s => s.getLastColumn(), s => s.getRange(2, 1).getValue(), s => s.getRange(1, 1, 3, 2).getValues(), s => s.getRange(2, 1).setValue('x'), s => s.appendRow(['x']), s => s.deleteRow(2)]) {
    const b = await new Book(env.DB).load([], false);
    assert.throws(() => f(rec(b)), /need_more/);
    assert.ok(b.missing().rec);
  }
  // 內容欄還沒讀：讀單列會記下是哪一列；補讀後讀得到
  const c = await new Book(env.DB).load([]);
  assert.throws(() => rec(c).getRange(3, 1, 1, 13).getValues(), /need_more/);
  assert.deepStrictEqual([...c.missing().big], [3]);
  const d = await new Book(env.DB).load([]);
  await d.loadBig([3]);
  assert.match(rec(d).getRange(3, 10).getValue(), /第3天前/);
  // 內容欄只改了一部分：一定要先讀原本的，不然寫回去會把其他部分清掉；四欄都重寫就不用
  const e = await new Book(env.DB).load([]);
  rec(e).getRange(4, 11).setValue('x');
  assert.deepStrictEqual([...e.missing().big], [4]);
  const f = await new Book(env.DB).load([]);
  rec(f).getRange(4, 10, 1, 4).setValues([['a', 'b', 'c', 'd']]);
  assert.strictEqual(f.missing(), null);
  assert.strictEqual(rec(f).getRange(4, 12).getValue(), 'c');
  // 兩次讀取之間列號往前移了：不能把別筆的內容放進來
  const g = await new Book(env.DB).load([]);
  await env.DB.prepare("DELETE FROM rows WHERE sheet = '填寫紀錄' AND r = 2").bind().run();
  await env.DB.prepare("UPDATE rows SET r = r - 1 WHERE sheet = '填寫紀錄' AND r > 2").bind().run();
  await g.loadBig([3]);
  assert.ok(g.missing().rec);
});

test('Worker：只有一筆紀錄、內容欄右邊還有別的欄時，首頁和總覽照樣打得開', { skip: !DatabaseSync }, async () => {
  const { call } = await withDaily(1, true);
  for (const [fn, ...a] of [['boot'], ['myTodo'], ['overview'], ['openForm', '211'], ['reviewQueue']]) await call(fn, ...a);
});

test('Worker：剛存完就輸出，會先等內容抄到 Google；抄不過去就不輸出舊的', { skip: !DatabaseSync }, async t => {
  const { post, env, settle } = await startWorker(), tok = (await post('login', ['admin', 'pass1234'])).res.token;
  await settle();
  Object.assign(env, { SYNC_KEY: 'k'.repeat(32), GAS_URL: 'https://gas.example/exec' });
  const seen = []; let slow = null, down = false;
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const q = JSON.parse(o.body); seen.push(q);
    if (down) throw new Error('down');
    if (q.fn === '_mirror' && slow) { const w = slow; slow = null; await w; }
    return new Response(q.fn === '_call' ? '{"res":[],"ops":[]}' : '{"ok":true}');
  });
  const pend = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM kv WHERE k LIKE 'pend%'").first()).n;
  const { res: { rec: { label } } } = await post('openRecord', { no: '211', cycle: '每日' }, tok);
  await settle(); seen.length = 0;
  let free; slow = new Promise(r => { free = r; });                       // 第一次抄寫卡在路上
  const { res: { rec: { id } } } = await post('saveRecord', { no: '211', cycle: '每日', label, data: FIRE, action: 'draft' }, tok);
  assert.ok(!(await post('exportRecord', { id, fmt: 'PDF' }, tok)).err);
  const at = seen.findIndex(q => q.fn === '_call'), before = seen.slice(0, at).filter(q => q.fn === '_mirror').pop();
  assert.ok(before.ops.some(x => x.sheet === '填寫紀錄' && x.ver && x.put.some(r => r[0] === id)), '輸出前先抄過去');
  free(); await settle();
  assert.strictEqual(await pend(), 0);
  down = true;
  await post('saveRecord', { id, data: FIRE, action: 'draft' }, tok); await settle();
  assert.strictEqual(await pend(), 1, '沒抄成功的還記著'); seen.length = 0;
  assert.ok((await post('exportRecord', { id, fmt: 'PDF' }, tok)).err);
  assert.ok(!seen.some(q => q.fn === '_call'));
  down = false;
  assert.ok(!(await post('exportRecord', { id, fmt: 'PDF' }, tok)).err); await settle();
  assert.strictEqual(await pend(), 0);
});

test('抄到試算表：比較舊的晚到會略過，刪掉的紀錄不會再出現', () => {
  const gas = load({}), head = ['紀錄ID', '狀態'], send = (ver, put, del) => gas.ctx.applyOps_([{ t: 'rows', sheet: '填寫紀錄', ver, head, put, del: del || [] }]);
  const now = () => gas.sheets['填寫紀錄'].d.slice(1).map(r => r[0] + r[gas.sheets['填寫紀錄'].d[0].indexOf('狀態')]);
  send(200, [['a', '送審'], ['b', '草稿']]);
  send(100, [['a', '草稿']]);
  assert.deepStrictEqual(now(), ['a送審', 'b草稿']);
  send(300, [], ['b']); send(250, [['b', '草稿'], ['c', '草稿']]);
  assert.deepStrictEqual(now(), ['a送審', 'c草稿']);
  send(undefined, [['a', '核可']]);                                         // 舊版 Worker 沒有送版本
  assert.deepStrictEqual(now(), ['a核可', 'c草稿']);
});

test('Worker：密碼還是明碼的帳號同時登入，每一張登入憑證都能用', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker();
  const r = await Promise.all([1, 2, 3].map(() => post('login', ['admin', 'pass1234'])));
  await settle();
  for (const x of r) assert.ok(!x.err && !(await post('boot', [], x.res.token)).err, JSON.stringify(x).slice(0, 80));
});

test('Worker：一筆抄不過去時，別的照抄、別人的輸出不受影響，只有那一筆不能輸出', { skip: !DatabaseSync }, async t => {
  const { post, env, settle } = await startWorker(), tok = (await post('login', ['admin', 'pass1234'])).res.token;
  await settle();
  Object.assign(env, { SYNC_KEY: 'k'.repeat(32), GAS_URL: 'https://gas.example/exec' });
  let poison = ''; const got = new Set(); let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const q = JSON.parse(o.body); calls++;
    if (q.fn !== '_mirror') return new Response('{"res":[],"ops":[]}');
    const ids = q.ops.flatMap(x => (x.put || []).map(r => r[0]));
    if (poison && ids.includes(poison)) return new Response('{"err":"cell_rejected"}');
    ids.forEach(k => got.add(k));
    return new Response('{"ok":true}');
  });
  const ids = [];
  for (const no of ['211', '212', '213']) {
    const r = await post('openRecord', { no, cycle: '每日' }, tok);
    if (r.err) continue;
    const x = await post('saveRecord', { no, cycle: '每日', label: r.res.rec.label, data: no === '211' ? FIRE : {}, action: 'draft' }, tok);
    if (!x.err) ids.push(x.res.rec.id);
    if (ids.length === 1) { poison = ids[0]; await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('pend:x', ?)").bind(JSON.stringify({ at: 0, grid: [], rec: [poison], del: [] })).run(); }
  }
  await settle();
  const other = 'other-1', head = JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v);
  const base = JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 2").first()).v); base[0] = other;
  await env.DB.prepare("INSERT INTO rows (sheet, r, v) SELECT '填寫紀錄', MAX(r) + 1, ? FROM rows WHERE sheet = '填寫紀錄'").bind(JSON.stringify(base)).run();
  await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('pend:y', ?)").bind(JSON.stringify({ at: 0, grid: [], rec: [other], del: [] })).run();
  assert.ok(head.length && poison);
  got.clear();
  assert.ok(!(await post('exportRecord', { id: other, fmt: 'PDF' }, tok)).err, '別筆照樣輸出');
  assert.ok(got.has(other));
  const mine = await post('exportRecord', { id: poison, fmt: 'PDF' }, tok);
  assert.strictEqual(mine.code, 'gas_bad_reply');
  const left = (await env.DB.prepare("SELECT v FROM kv WHERE k LIKE 'pend%'").all()).results.map(x => JSON.parse(x.v));
  assert.ok(left.length && left.every(p => p.rec.includes(poison) && p.at === 0), '只剩抄不過去的那一筆');
  poison = '';
  assert.ok(!(await post('exportRecord', { id: ids[0], fmt: 'PDF' }, tok)).err, '排除問題後自己會好');
  await settle();
});

test('Worker：標題列以前留下的 big 不會把補好的欄名又清掉', { skip: !DatabaseSync }, async () => {
  const { gridOf } = await import('../worker/src/shim.js');
  const { post, env, settle } = await startWorker(), tok = (await post('login', ['admin', 'pass1234'])).res.token;
  await post('openRecord', { no: '211', cycle: '每日' }, tok); await settle();
  const H = JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v);
  const names = ['內容', '內容2', '內容3', '內容4', '退回時內容', '退回時內容2', '退回時內容3', '退回時內容4'];
  await env.DB.prepare("UPDATE rows SET v = ?, big = ? WHERE sheet = '填寫紀錄' AND r = 1").bind(JSON.stringify(H.map(h => (names.includes(h) ? null : h))), JSON.stringify(['內容', '內容2', '內容3', '內容4', '', '', '', ''])).run();
  await post('openRecord', { no: '211', cycle: '每日' }, tok); await settle();
  const g = (await gridOf(env.DB, '填寫紀錄'))[0];
  names.forEach(n => assert.ok(g.includes(n), '少了 ' + n));
  assert.strictEqual((await env.DB.prepare("SELECT big FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).big, null);
});

test('Worker：還沒有登入密鑰時同一個人同時登入，每一張登入憑證都能用', { skip: !DatabaseSync }, async () => {
  const { post, env, settle } = await startWorker();
  await post('login', ['admin', 'pass1234']); await settle();                // 密碼先雜湊好、欄位先補好
  await env.DB.prepare("DELETE FROM kv WHERE k = 'sessSecret'").run();
  const r = await Promise.all([1, 2, 3].map(() => post('login', ['admin', 'pass1234'])));
  await settle();
  for (const x of r) assert.ok(!x.err && !(await post('boot', [], x.res.token)).err, JSON.stringify(x).slice(0, 80));
});

test('Worker：抄寫的版本由資料庫統一發，同一毫秒也不會重複', { skip: !DatabaseSync }, async t => {
  const { mirrorOps } = await import('../worker/src/shim.js');
  const { env } = await startWorker(), none = { grid: new Set(['設定']), recKeys: new Set(), recDel: [], append: {} };
  t.mock.method(Date, 'now', () => 1700000000000);
  const v = []; for (let i = 0; i < 3; i++) v.push((await mirrorOps(env.DB, none))[0].ver);
  assert.ok(v[0] < v[1] && v[1] < v[2], v.join());
});

test('Worker：試算表一格放不下的內容不收，不會變成永遠抄不過去', { skip: !DatabaseSync }, async () => {
  const { Book } = await import('../worker/src/shim.js');
  const { env } = await startWorker(), b = await new Book(env.DB).load();
  b.sheets.get('設定').appendRow(['太長', 'x'.repeat(50001)]);
  await assert.rejects(b.commit(), /too_big/);
});

test('Worker：Google 端存系統設定的時候有人改了職位權限，權限不會被蓋回去', { skip: !DatabaseSync }, async () => {
  const { Book, gridOf, applyFromGas } = await import('../worker/src/shim.js');
  const { env } = await startWorker(), old = await gridOf(env.DB, '設定');
  const b = await new Book(env.DB).load(); b.sheets.get('設定').appendRow(['職位權限', '{"新":1}']); await b.commit();
  const again = await applyFromGas(env.DB, [{ t: 'grid', sheet: '設定', grid: old.concat([['提前提醒天數', '9']]) }], undefined), now = await gridOf(env.DB, '設定');
  assert.strictEqual(now.find(r => r[0] === '職位權限')[1], '{"新":1}');
  assert.ok(now.some(r => r[1] === '9'));
  assert.deepStrictEqual(again.grid, ['設定'], '試算表也要再抄一次');
});

test('抄到試算表：晚到的刪除和整張表也會略過；快取壞掉照樣抄', () => {
  const gas = load({}), head = ['紀錄ID', '狀態'], S = '填寫紀錄';
  const now = () => gas.sheets[S].d.slice(1).filter(r => r[0]).map(r => r[0] + r[gas.sheets[S].d[0].indexOf('狀態')]);
  gas.ctx.applyOps_([{ t: 'rows', sheet: S, ver: 200, head, put: [['a', '送審']], del: [] }]);
  gas.ctx.applyOps_([{ t: 'rows', sheet: S, ver: 100, head, put: [], del: ['a'] }]);
  gas.ctx.applyOps_([{ t: 'grid', sheet: S, ver: 150, grid: [head, ['a', '草稿']] }]);
  assert.deepStrictEqual(now(), ['a送審']);
  gas.ctx.CacheService = { getScriptCache: () => ({ get: () => null, put() {}, remove() {}, getAll() { throw new Error('limit'); }, putAll() { throw new Error('limit'); } }) };
  gas.ctx.applyOps_([{ t: 'rows', sheet: S, ver: 300, head, put: [['a', '核可']], del: [] }]);
  assert.deepStrictEqual(now(), ['a核可']);
});

test('每個功能都自己檢查登入', () => {
  const dir = path.join(__dirname, '../apps-script');
  const names = fs.readdirSync(dir).filter(f => f.endsWith('.gs')).flatMap(f => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^function (\w+)\(/gm)].map(m => m[1])).filter(n => !n.endsWith('_'));
  // Google 自己叫的（排程、觸發、開網頁）和登入前就要能用的
  const open = ['doGet', 'doPost', 'include', 'onEdit', 'onSheetEdit', 'onSheetChange', 'dailyJob', 'setup', 'login', 'firstLogin', 'api'];
  const h = load({}), left = names.filter(n => !open.includes(n));
  assert.ok(left.length > 40, left.join());
  for (const n of left) {
    h.run('MEMO_ = {}; SESSION_ = null;');
    assert.throws(() => h.ctx[n]({ no: '211', url: 'https://x.example', id: 'admin' }), /need_login/, n + ' 沒有先檢查登入');
  }
});

test('抄到試算表：Google 自己建立的日曆ID不會被空白蓋掉；空白列用完會自己加', () => {
  const gas = load({}), S = gas.sheets['設定'] || gas.ctx.sheetFor_('設定') && gas.sheets['設定'];
  gas.ctx.applyOps_([{ t: 'grid', sheet: '設定', ver: 1, grid: [['項目', '值'], ['日曆ID', 'CAL_1'], ['機構名稱', '甲']] }]);
  gas.ctx.applyOps_([{ t: 'grid', sheet: '設定', ver: 2, grid: [['項目', '值'], ['日曆ID', ''], ['機構名稱', '']] }]);
  const get = k => (gas.sheets['設定'].d.find(r => r[0] === k) || [])[1];
  assert.deepStrictEqual([get('日曆ID'), get('機構名稱')], ['CAL_1', ''], '只保留 Google 自己填的');
  const sh = gas.ctx.sheetFor_('填寫紀錄'); gas.sheets['填寫紀錄'].maxRows = 2;
  gas.sheets['填寫紀錄'].d.length = Math.min(gas.sheets['填寫紀錄'].d.length, 1);
  gas.ctx.applyOps_([{ t: 'rows', sheet: '填寫紀錄', ver: 3, head: ['紀錄ID', '狀態'], put: [['a', '送審'], ['b', '送審'], ['c', '送審']], del: [] }]);
  assert.deepStrictEqual(gas.sheets['填寫紀錄'].d.slice(1).map(r => r[0]).filter(Boolean), ['a', 'b', 'c']);
  assert.ok(S && sh);
});

test('Worker：上傳範本的那幾秒別人改了其他表單，不會被蓋回去', { skip: !DatabaseSync }, async () => {
  const { Book, gridOf, applyFromGas } = await import('../worker/src/shim.js'), { env } = await startWorker();
  const old = await gridOf(env.DB, '表單清單'), H = old[0].map(x => String(x || '')), unit = H.findIndex(x => /負責單位|督促單位/.test(x)), tpl = 1;
  const b = await new Book(env.DB).load(), sh = b.sheets.get('表單清單'), r197 = old.findIndex(r => String(r[0]) === '197');
  sh.getRange(r197 + 1, unit + 1).setValue('新單位'); await b.commit();
  const sent = old.map(r => r.slice()); sent.find(r => String(r[0]) === '211')[tpl] = '新範本';
  const again = await applyFromGas(env.DB, [{ t: 'grid', sheet: '表單清單', grid: sent }], { no: '211' }), now = await gridOf(env.DB, '表單清單');
  assert.strictEqual(now.find(r => String(r[0]) === '197')[unit], '新單位');
  assert.strictEqual(now.find(r => String(r[0]) === '211')[tpl], '新範本');
  assert.deepStrictEqual(again.grid, ['表單清單']);
});

test('Worker：試算表整張送來時，還沒抄過去的職位權限不會變回預設', { skip: !DatabaseSync }, async () => {
  const { Book, gridOf, keepPerms, applyOps } = await import('../worker/src/shim.js'), { env } = await startWorker(), old = await gridOf(env.DB, '設定');
  const b = await new Book(env.DB).load(); b.sheets.get('設定').appendRow(['職位權限', '{"新":1}']); await b.commit();
  const ops = [{ t: 'grid', sheet: '設定', grid: old }];
  assert.strictEqual(await keepPerms(env.DB, ops), true); await applyOps(env.DB, ops);
  assert.strictEqual((await gridOf(env.DB, '設定')).find(r => r[0] === '職位權限')[1], '{"新":1}');
});

test('Worker：onlyForm 處理刪除表單、補新欄位、uploadTemplate 局部合併與 saveFormConfig 整列合併', { skip: !DatabaseSync }, async () => {
  const { Book, gridOf, applyFromGas } = await import('../worker/src/shim.js'), { env } = await startWorker();
  const old = await gridOf(env.DB, '表單清單'), unit = old[0].indexOf('負責單位');

  // 1) 回傳有 D1 還沒有的新欄位，且別人同時改了 197 的負責單位
  const b1 = await new Book(env.DB).load(), sh1 = b1.sheets.get('表單清單'), r197 = old.findIndex(r => String(r[0]) === '197');
  sh1.getRange(r197 + 1, unit + 1).setValue('D1單位'); await b1.commit();
  const extra = ['啟用填寫', '欄位設定', '範本檔ID', '範本檔名', '範本類型'];
  const sent1 = old.map((r, i) => {
    if (!i) return r.concat(extra);
    if (String(r[0]) === '211') return r.concat(['', '{"sections":[]}', 'TPL1', 'a.docx', '文件']);
    if (String(r[0]) === '197') return r.concat(['否', '', 'T197', '', '']);
    return r.concat(['', '', '', '', '']);
  });
  const ag1 = await applyFromGas(env.DB, [{ t: 'grid', sheet: '表單清單', grid: sent1 }], { no: '211' }, 'uploadTemplate');
  assert.deepStrictEqual(ag1.grid, ['表單清單']);
  let now = await gridOf(env.DB, '表單清單');
  const col = n => now[0].indexOf(n), rowOf = (g, no) => g.find(r => String(r[0]) === no);
  assert.strictEqual(rowOf(now, '197')[unit], 'D1單位', '其他表單 D1 的修改保留');
  assert.strictEqual(rowOf(now, '197')[col('範本檔ID')], 'T197', '新欄位帶入回傳值');
  assert.strictEqual(rowOf(now, '211')[col('範本檔ID')], 'TPL1');
  assert.strictEqual(rowOf(now, '211')[col('欄位設定')], '{"sections":[]}');

  // 2) uploadTemplate：D1 已有欄位設定且同一張表的負責單位被改過 → 只收範本三欄，不蓋欄位設定／啟用填寫／負責單位
  const b2 = await new Book(env.DB).load(), sh2 = b2.sheets.get('表單清單'), r211 = now.findIndex(r => String(r[0]) === '211');
  sh2.getRange(r211 + 1, unit + 1).setValue('新負責');
  sh2.getRange(r211 + 1, col('啟用填寫') + 1).setValue('否');
  await b2.commit();
  const sent2 = now.map(r => r.slice());
  rowOf(sent2, '211')[col('範本檔ID')] = 'TPL2';
  rowOf(sent2, '211')[col('範本檔名')] = 'b.docx';
  rowOf(sent2, '211')[col('範本類型')] = '文件';
  rowOf(sent2, '211')[col('欄位設定')] = '{"parsed":1}';
  rowOf(sent2, '211')[col('啟用填寫')] = '';
  rowOf(sent2, '211')[unit] = '舊負責';
  const ag2 = await applyFromGas(env.DB, [{ t: 'grid', sheet: '表單清單', grid: sent2 }], { no: '211' }, 'uploadTemplate');
  assert.deepStrictEqual(ag2.grid, ['表單清單'], '同一列有保留 D1 值，須通知重抄');
  now = await gridOf(env.DB, '表單清單');
  assert.strictEqual(rowOf(now, '211')[col('範本檔ID')], 'TPL2');
  assert.strictEqual(rowOf(now, '211')[col('範本檔名')], 'b.docx');
  assert.strictEqual(rowOf(now, '211')[col('欄位設定')], '{"sections":[]}', '既有欄位設定不被蓋');
  assert.strictEqual(rowOf(now, '211')[col('啟用填寫')], '否', '啟用填寫不被蓋');
  assert.strictEqual(rowOf(now, '211')[unit], '新負責', '負責單位不被蓋');

  // 3) saveFormConfig 仍整列採用；沒有差異時不重抄
  const sent3 = now.map(r => r.slice());
  rowOf(sent3, '211')[unit] = '設定頁改的';
  const ag3 = await applyFromGas(env.DB, [{ t: 'grid', sheet: '表單清單', grid: sent3 }], { no: '211' }, 'saveFormConfig');
  assert.deepStrictEqual(ag3.grid, []);
  now = await gridOf(env.DB, '表單清單');
  assert.strictEqual(rowOf(now, '211')[unit], '設定頁改的');

  // 4) 中途表單在 D1 被刪除：不復活，也不覆蓋其他表單，回傳 true 讓試算表更正
  const sent4 = now.map(r => r.slice());
  rowOf(sent4, '197')[unit] = '舊197';
  const b4 = await new Book(env.DB).load(), sh4 = b4.sheets.get('表單清單');
  sh4.deleteRow(now.findIndex(r => String(r[0]) === '211') + 1); await b4.commit();
  const ag4 = await applyFromGas(env.DB, [{ t: 'grid', sheet: '表單清單', grid: sent4 }], { no: '211' }, 'uploadTemplate');
  assert.deepStrictEqual(ag4.grid, ['表單清單']);
  now = await gridOf(env.DB, '表單清單');
  assert.strictEqual(rowOf(now, '211'), undefined, '已刪的表單不能回來');
  assert.strictEqual(rowOf(now, '197')[unit], 'D1單位', '其他表單不被蓋回舊值');
});

test('空設定表保護：keepOwn_ 不寫壞空表並保留第 3 欄說明；keepPerms 缺或空的設定表保留整份 D1 設定', { skip: !DatabaseSync }, async () => {
  const gas = load({});
  gas.ctx.applyOps_([{ t: 'grid', sheet: '設定', ver: 1, grid: [['項目', '值', '說明'], ['日曆ID', 'CAL_1', '自動建立'], ['機構名稱', '甲', '名稱']] }]);
  gas.ctx.applyOps_([{ t: 'grid', sheet: '設定', ver: 2, grid: [] }]);
  assert.deepStrictEqual(gas.sheets['設定'].d[0], ['項目', '值', '說明'], '空設定不會把標題蓋掉');
  assert.strictEqual(gas.sheets['設定'].d.find(r => r[0] === '日曆ID')[1], 'CAL_1');
  gas.ctx.applyOps_([{ t: 'grid', sheet: '設定', ver: 3, grid: [['項目', '值', '說明'], ['機構名稱', '乙', '名稱']] }]);
  assert.deepStrictEqual(gas.sheets['設定'].d.find(r => r[0] === '日曆ID'), ['日曆ID', 'CAL_1', '自動建立'], '補回列時一併保留說明');

  const { gridOf, keepPerms, applyOps } = await import('../worker/src/shim.js'), { env } = await startWorker();
  // D1 還沒有設定時，缺少 grid 不能丟錯
  assert.strictEqual(await keepPerms(env.DB, [{ t: 'grid', sheet: '設定' }]), false);
  const full = [['項目', '值', '說明'], ['機構名稱', '甲機構', '名稱'], ['職位權限', '{"新":1}', '']];
  await applyOps(env.DB, [{ t: 'grid', sheet: '設定', grid: full }]);
  for (const op of [{ t: 'grid', sheet: '設定', grid: [] }, { t: 'grid', sheet: '設定' }]) {
    const ops = [op];
    assert.strictEqual(await keepPerms(env.DB, ops), true);
    await applyOps(env.DB, ops);
    assert.deepStrictEqual(await gridOf(env.DB, '設定'), full);
  }
});

test('Worker：getSettings 執行途中有人改了設定，舊的設定表不會蓋回 D1', { skip: !DatabaseSync }, async t => {
  const { applyOps, gridOf } = await import('../worker/src/shim.js');
  const { post, env, settle } = await startWorker(), tok = (await post('login', ['admin', 'pass1234'])).res.token;
  await settle();
  const base = [['項目', '值', '說明'], ['提前提醒天數', '3', '']];
  await applyOps(env.DB, [{ t: 'grid', sheet: '設定', grid: base }]);
  Object.assign(env, { SYNC_KEY: 'k'.repeat(32), GAS_URL: 'https://gas.example/exec' });
  let during = null, replyGrid = base;
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const q = JSON.parse(o.body);
    if (q.fn !== '_call') return new Response('{"ok":true}');
    if (during) await during();
    return new Response(JSON.stringify({ res: { values: {} }, ops: [{ t: 'grid', sheet: '設定', grid: replyGrid }] }));
  });
  during = async () => { await applyOps(env.DB, [{ t: 'grid', sheet: '設定', grid: [['項目', '值', '說明'], ['提前提醒天數', '9', '']] }]); };
  assert.ok(!(await post('getSettings', [], tok)).err);
  await settle();
  assert.strictEqual((await gridOf(env.DB, '設定')).find(r => r[0] === '提前提醒天數')[1], '9', '途中改過設定，舊副本不得覆蓋');
  during = null;
  replyGrid = [['項目', '值', '說明'], ['提前提醒天數', '5', '']];
  assert.ok(!(await post('getSettings', [], tok)).err);
  await settle();
  assert.strictEqual((await gridOf(env.DB, '設定')).find(r => r[0] === '提前提醒天數')[1], '5', '沒變動時正常對齊');
});

test('Worker：Sheet.insertRowsAfter 在超過 1000 列時正常增加上限且不重複呼叫', async () => {
  const { Sheet } = await import('../worker/src/shim.js');
  const sh = new Sheet('填寫紀錄');
  assert.strictEqual(sh.getMaxRows(), 1000);
  sh.insertRowsAfter(1000, 201);
  assert.strictEqual(sh.getMaxRows(), 1201);
  assert.strictEqual(sh.rows.length, 0);
});

test('Worker：上傳範本沒有自動對應出欄位時，不會把別人剛關掉的表單又打開', { skip: !DatabaseSync }, async () => {
  const { gridOf, applyFromGas } = await import('../worker/src/shim.js'), { env } = await startWorker();
  const old = await gridOf(env.DB, '表單清單'), H = old[0].map(x => String(x || '').replace(/\s/g, ''));
  const add = n => { if (!H.includes(n)) { H.push(n); old.forEach((r, i) => { while (r.length < H.length - 1) r.push(''); r.push(i ? '' : n); }); } return H.indexOf(n); };
  ['範本檔ID', '範本檔名', '範本類型', '欄位設定', '啟用填寫'].forEach(add);
  const { applyOps } = await import('../worker/src/shim.js'), at = old.findIndex(r => String(r[0]) === '211');
  const now = old.map(r => r.slice()); now[at][add('啟用填寫')] = '否'; await applyOps(env.DB, [{ t: 'grid', sheet: '表單清單', grid: now }]);
  const sent = old.map(r => r.slice()); sent[at][add('範本檔ID')] = 'T1';
  await applyFromGas(env.DB, [{ t: 'grid', sheet: '表單清單', grid: sent }], { no: '211' }, 'uploadTemplate');
  const row = (await gridOf(env.DB, '表單清單'))[at];
  assert.deepStrictEqual([row[add('範本檔ID')], row[add('啟用填寫')]], ['T1', '否']);
});

test('Worker：登入畫面不用登入就讀得到，換的時候不經過 Google', { skip: !DatabaseSync }, async t => {
  const { post, open, env, settle } = await startWorker(), tok = (await post('login', ['admin', 'pass1234'])).res.token;
  await settle();
  assert.strictEqual((await open()).login, '');
  Object.assign(env, { SYNC_KEY: 'k'.repeat(32), GAS_URL: 'https://gas.example/exec' });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => { sent.push(JSON.parse(o.body)); return new Response('{"ok":true}'); });
  assert.deepStrictEqual((await post('saveLoginLook', ['簡潔'], tok)).res, { look: '簡潔' });
  assert.strictEqual((await open()).login, '簡潔');
  assert.strictEqual((await post('boot', [], tok)).res.opts.login, '簡潔');
  await settle();
  assert.ok(!sent.some(q => q.fn === '_call'), '沒有叫 Google 執行');
  assert.ok(sent.some(q => q.fn === '_mirror' && q.ops.some(o => o.sheet === '設定' && o.grid.some(r => r[0] === '登入畫面' && r[1] === '簡潔'))), '有抄回試算表');
  assert.deepStrictEqual(Object.keys(await open()).sort(), ['app', 'backend', 'login', 'ok'], '公開的只有這些');
});

// ---------- 用 Google 帳號登入 ----------
const crypto = require('node:crypto');
const KEYS = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), BADKEYS = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const NONCE = 'n'.repeat(43), CLIENT = 'test-client.apps.googleusercontent.com';
const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
/** 假的 Google 權杖。o 改內容，h 改標頭，key 換簽章的鑰匙。 */
function idToken(email, o, h, key) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64(Object.assign({ alg: 'RS256', kid: 'k1', typ: 'JWT' }, h)) + '.' + b64(Object.assign({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1', email, email_verified: true,
    nonce: crypto.createHash('sha256').update(NONCE).digest('hex'), iat: now, exp: now + 3600 }, o));
  return body + '.' + crypto.sign('sha256', Buffer.from(body), key || KEYS.privateKey).toString('base64url');
}
/** 有設用戶端 ID 的 Worker；emails＝{帳號: Email}，直接寫進員工。 */
async function startGoogle(t, emails) {
  const w = await startWorker(), certs = { n: 0 };
  w.env.GOOGLE_CLIENT_ID = CLIENT;
  t.mock.method(globalThis, 'fetch', async url => {
    assert.strictEqual(String(url), 'https://www.googleapis.com/oauth2/v3/certs');
    certs.n++;
    return new Response(JSON.stringify({ keys: [Object.assign({ kid: 'k1', alg: 'RS256', use: 'sig' }, KEYS.publicKey.export({ format: 'jwk' }))] }), { headers: { 'Cache-Control': 'public, max-age=20000' } });
  });
  const tok = (await w.post('login', ['admin', 'pass1234'])).res.token;
  const save = async (name, o) => {
    const a = (await w.post('listAccounts', [], tok)).res.find(x => x.name === name);
    const r = await w.post('saveAccount', [Object.assign({}, a, o)], tok);
    assert.ok(r.res, r.err);
  };
  for (const [name, email] of Object.entries(emails || {})) await save(name, { email });
  const google = (credential, nonce) => w.post({ fn: 'googleLogin', params: { credential, nonce: nonce || NONCE } });
  /** 第一次用：帶代碼（id 可以不填） */
  const link = (email, code, id, o) => w.post({ fn: 'googleLogin', params: { credential: idToken(email, o), nonce: NONCE, code, id } });
  const issue = async id => (await w.post('issueFirstCode', [id], tok)).res.code;
  const who = async id => (await w.post('listAccounts', [], tok)).res.find(a => a.id === id);
  const why = async () => (await w.post('getLog', [50], tok)).res.filter(r => r[3] === '登入失敗').map(r => r[4] + ' ' + r[5]);
  return Object.assign(w, { tok, save, google, link, issue, who, why, certs });
}

test('Google 登入：在職而且 Email 對得上就能進來，沒設過密碼也可以；權限和用密碼登入一樣', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t, { 陳小美: 'Chen.Mei@gmail.com', 王小明: 'wang@org.example' });
  const chen = await w.google(idToken('chenmei@gmail.com'));
  assert.deepStrictEqual([chen.res.id, chen.res.name, chen.res.role], ['chen', '陳小美', '主任'], 'Gmail 不分大小寫、不看點');
  const byPw = (await w.post('login', ['chen', 'pass1234'])).res;
  assert.deepStrictEqual((await w.post('boot', [], chen.res.token)).res, (await w.post('boot', [], byPw.token)).res);
  const wang = await w.google(idToken('wang@org.example', { hd: 'org.example' }));
  assert.strictEqual(wang.res.id, 'wang', '沒有密碼的帳號');
  assert.strictEqual((await w.post('boot', [], wang.res.token)).res.who.id, 'wang');
  assert.ok((await w.post('listAccounts', [], w.tok)).res.find(a => a.id === 'wang').last, '有記下最後登入');
  assert.ok(w.certs.n <= 1, 'Google 的公鑰只拿一次');
  await w.settle();
});

test('Google 登入：對不到人、離職、同一個 Email 有兩位、不是 Google 保證的信箱，都不放行，外面看不出原因', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t, { 陳小美: 'same@gmail.com', 王小明: 'sa.me@gmail.com', 李小華: 'lee@gmail.com', 張大明: 'zhang@yahoo.example' });
  const seen = [];
  const deny = async (email, o) => { const r = await w.google(idToken(email, o)); seen.push(JSON.stringify(r)); assert.strictEqual(r.err, 'google_denied', email); };
  await deny('same@gmail.com');
  await deny('lee@gmail.com');                                       // 沒有帳號
  await deny('zhang@yahoo.example');                                 // 有帳號，但不是 Gmail，也沒有 hd
  await w.save('李小華', { id: 'lee' });
  assert.strictEqual((await w.google(idToken('lee@gmail.com'))).res.id, 'lee');
  await w.save('李小華', { on: false });
  // 離職的人和不認識的人看到的一樣：請輸入代碼
  assert.deepStrictEqual(await w.google(idToken('lee@gmail.com')), await w.google(idToken('nobody@gmail.com')));
  assert.strictEqual((await w.google(idToken('lee@gmail.com'))).err, 'google_new');
  assert.strictEqual(new Set(seen).size, 1, '每一種看到的都一樣');
  const why = await w.why();
  assert.strictEqual(why.length, 3);
  assert.ok(why.some(x => /^same@gmail\.com .*2 位.*陳小美、王小明/.test(x)), why.join('\n'));
  // 其中一位離職後，另一位就能用
  await w.save('王小明', { on: false });
  assert.strictEqual((await w.google(idToken('same@gmail.com'))).res.id, 'chen');
  // 沒填 Email 的人不會對到空白
  assert.strictEqual((await w.google(idToken(''))).err, 'google_failed');
  await w.settle();
});

test('Google 登入：假的、過期的、發給別的網站的、不是這次登入的權杖都不收', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t, { 陳小美: 'chen@gmail.com' }), me = 'chen@gmail.com', now = Math.floor(Date.now() / 1000);
  const good = idToken(me), [h, p, s] = good.split('.');
  const bad = {
    沒簽章: [h, p, ''].join('.'), 別人簽的: idToken(me, {}, {}, BADKEYS.privateKey), 內容被改: [h, b64(Object.assign(JSON.parse(Buffer.from(p, 'base64url')), { email: 'x@gmail.com' })), s].join('.'),
    不用簽章: [b64({ alg: 'none', kid: 'k1' }), p, ''].join('.'), 換演算法: idToken(me, {}, { alg: 'HS256' }), 沒看過的鑰匙: idToken(me, {}, { kid: 'k9' }),
    過期: idToken(me, { exp: now - 1 }), 沒有期限: idToken(me, { exp: undefined }), 別的網站: idToken(me, { aud: 'other.apps.googleusercontent.com' }), 不是Google發的: idToken(me, { iss: 'https://evil.example' }),
    Email沒確認: idToken(me, { email_verified: false }), 沒有Email: idToken(me, { email: undefined }), 沒有nonce: idToken(me, { nonce: undefined }), nonce沒雜湊: idToken(me, { nonce: NONCE }),
    亂碼: 'a.b.c', 不是文字: { a: 1 }, 空的: '', 太長: 'a'.repeat(9000)
  };
  for (const [k, x] of Object.entries(bad)) assert.strictEqual((await w.google(x)).err, 'google_failed', k);
  assert.strictEqual((await w.google(good, 'x'.repeat(43))).err, 'google_failed', '撿到權杖但不知道亂數原文');
  assert.strictEqual((await w.google(good, 'short')).err, 'google_failed');
  // 直接報 Email、用舊的位置參數、當成別的功能呼叫都不行
  for (const q of [{ params: { email: me, own: true } }, { args: [{ email: me, own: true }] }, { args: [me] }, {}]) assert.strictEqual((await w.post(Object.assign({ fn: 'googleLogin' }, q))).err, 'google_failed');
  for (const fn of ['googleLogin_', 'loginByGoogle', 'stamp_']) assert.strictEqual((await w.post({ fn, params: { email: me, own: true }, tok: w.tok })).err, 'bad_fn');
  assert.ok((await w.google(good)).res, '對的還是能用');
  assert.ok((await w.google(idToken(me, { iss: 'accounts.google.com', email_verified: 'true' }))).res);
  w.env.GOOGLE_CLIENT_ID = '';
  assert.strictEqual((await w.google(good)).err, 'google_off', '沒設用戶端 ID＝關閉');
  await w.settle();
});

test('Google 登入：Email 換掉、密碼重設、離職，原本的登入就失效；有人同時登入不受影響', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t, { 陳小美: 'chen@gmail.com' }), alive = async x => !(await w.post('boot', [], x.res.token)).err;
  const go = () => w.google(idToken('chen@gmail.com'));
  let one = await go();
  await w.save('陳小美', { title: '護理長' });
  assert.ok(await alive(one), '改別的資料不影響');
  await w.save('陳小美', { email: 'other@gmail.com' });
  assert.ok(!await alive(one), 'Email 換掉');
  assert.strictEqual((await go()).err, 'google_new');
  await w.save('陳小美', { email: 'chen@gmail.com' });
  one = await go();
  await w.save('陳小美', { pw: 'newpass1' });
  assert.ok(!await alive(one), '密碼重設');
  one = await go();
  await w.save('陳小美', { on: false });
  assert.ok(!await alive(one), '離職');
  await w.save('陳小美', { on: true });
  const many = await Promise.all(Array.from({ length: 30 }, go));
  assert.deepStrictEqual(count(many), { ok: 30 });
  for (const x of many) assert.ok(await alive(x));
  await w.settle();
});

/** 不是 not 裡面任何一組的 4 位數 */
const other = (...not) => ['0000', '1111', '2222', '3333', '4444'].find(x => !not.includes(x));

test('第一次用 Google 登入：只要輸入 4 位數代碼就接上，之後不用再輸入；沒設密碼、已經有密碼的人都可以', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t);
  assert.strictEqual((await w.google(idToken('wang@gmail.com'))).err, 'google_new');
  const c1 = await w.issue('wang'), c2 = await w.issue('chen');
  assert.notStrictEqual(c1, c2);
  const one = (await w.link('Wang@gmail.com', c1)).res;
  assert.deepStrictEqual([one.id, one.name], ['wang', '王小明']);
  assert.strictEqual((await w.post('boot', [], one.token)).res.who.id, 'wang');
  const a = await w.who('wang');
  assert.deepStrictEqual([a.email, a.hasPw, a.hasCode, !!a.last], ['wang@gmail.com', false, false, true]);
  assert.strictEqual((await w.google(idToken('wang@gmail.com'))).res.id, 'wang', '之後不用代碼');
  // 已經有密碼的人：接上後密碼照舊
  assert.strictEqual((await w.link('chen@gmail.com', c2)).res.id, 'chen');
  assert.ok((await w.post('login', ['chen', 'pass1234'])).res);
  // 用過就失效，不能再接別的 Google 帳號，也不能拿去設密碼
  assert.strictEqual((await w.link('thief@gmail.com', c1)).err, 'wrong_code');
  assert.strictEqual((await w.link('thief@gmail.com', c1, 'wang')).err, 'wrong_code');
  assert.strictEqual((await w.post('firstLogin', ['wang', c1, 'newpass1'])).err, 'wrong_code');
  const log = (await w.post('getLog', [50], w.tok)).res.filter(r => r[3] === '接上 Google 帳號').map(r => r[4]);
  assert.deepStrictEqual(log.sort(), ['王小明', '陳小美'].sort());
  // 原本填的是別的 Email：換成 Google 的，操作紀錄看得到原本的
  await w.save('王小明', { email: 'old@org.example' });
  assert.strictEqual((await w.link('wang@gmail.com', await w.issue('wang'))).res.id, 'wang');
  assert.strictEqual((await w.who('wang')).email, 'wang@gmail.com');
  assert.ok((await w.post('getLog', [50], w.tok)).res.some(r => r[3] === '接上 Google 帳號' && /old@org\.example/.test(r[5])));
  await w.settle();
});

test('第一次用 Google 登入：代碼不能讓不該進來的人進來', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t, { 陳小美: 'same@gmail.com', 張大明: 'sa.me@gmail.com' }), code = await w.issue('wang'), good = idToken('wang@gmail.com');
  assert.strictEqual((await w.link('same@gmail.com', code)).err, 'google_denied', '兩個人填同一個 Email');
  assert.strictEqual((await w.link('wang@yahoo.example', code)).err, 'google_denied', '不是 Google 保證的信箱');
  assert.strictEqual((await w.link('wang@gmail.com', code, '', { email_verified: false })).err, 'google_failed');
  assert.strictEqual((await w.post({ fn: 'googleLogin', params: { credential: good, nonce: 'x'.repeat(43), code } })).err, 'google_failed');
  for (const bad of ['', '123', '12345', 'abcd', ' ', null, {}]) assert.strictEqual((await w.link('wang@gmail.com', bad)).err, 'google_new', String(bad));
  for (const fn of ['googleLink_', 'codeSalts', 'checkCode_']) assert.strictEqual((await w.post({ fn, params: { code }, tok: w.tok })).err, 'bad_fn');
  // 過期、離職
  const now = Date.now(), clock = t.mock.method(Date, 'now', () => now + 7.5 * 86400e3);
  assert.strictEqual((await w.link('wang@gmail.com', code, '', { exp: Math.floor(now / 1000) + 9 * 86400 })).err, 'wrong_code', '過期');
  clock.mock.restore();
  await w.save('王小明', { on: false });
  assert.strictEqual((await w.link('wang@gmail.com', code)).err, 'wrong_code', '離職');
  await w.save('王小明', { on: true });
  assert.strictEqual((await w.link('wang@gmail.com', code)).res.id, 'wang', '前面那些都沒有用掉代碼');
  // 已經接上的人不會因為多送了代碼就換到別人，也不能藉此清掉別人的錯誤次數
  const chen = await w.issue('chen');
  assert.strictEqual((await w.link('wang@gmail.com', chen)).res.id, 'wang');
  for (let i = 0; i < 10; i++) await w.post('login', ['chen', 'nope']);
  assert.strictEqual((await w.link('wang@gmail.com', other(chen), 'chen')).err, 'locked');
  assert.strictEqual((await w.post('login', ['chen', 'pass1234'])).err, 'locked');
  await w.settle();
});
test('第一次用 Google 登入：已經接上的人填別人的帳號，不會清掉那個帳號的錯誤次數', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t, { 王小明: 'wang@gmail.com' });
  for (let i = 0; i < 8; i++) await w.post('login', ['chen', 'nope']);
  assert.strictEqual((await w.link('wang@gmail.com', '0000', 'chen')).res.id, 'wang');
  await w.post('login', ['chen', 'nope']);
  assert.strictEqual((await w.post('login', ['chen', 'pass1234'])).err, 'locked');
  await w.settle();
});

test('第一次用 Google 登入：只輸入代碼最多猜 5 次，換 Google 帳號、換來源、同時送都一樣；之後要連帳號一起填', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t), c1 = await w.issue('wang'), c2 = await w.issue('chen'), bad = other(c1, c2);
  const many = await Promise.all(Array.from({ length: 20 }, (_, i) => w.post({ fn: 'googleLogin', params: { credential: idToken('g' + i + '@gmail.com'), nonce: NONCE, code: bad } }, '2.2.2.' + i)));
  assert.deepStrictEqual(count(many), { wrong_code: 5, code_id: 15 });
  assert.strictEqual((await w.why()).filter(x => /代碼不對/.test(x)).length, 5, '每一次都記在操作紀錄');
  assert.strictEqual((await w.link('wang@gmail.com', c1)).err, 'code_id', '對的代碼也要說是哪個帳號');
  assert.strictEqual((await w.link('wang@gmail.com', c1, 'chen')).err, 'wrong_code', '別人的帳號');
  assert.strictEqual((await w.link('wang@gmail.com', c1, ' WANG')).res.id, 'wang');
  // 新發的代碼重新算，不受前面影響
  const c3 = await w.issue('chen');
  assert.strictEqual((await w.link('chen@gmail.com', c3)).res.id, 'chen');
  // 連帳號一起填的，錯 5 次這組就作廢
  const c4 = await w.issue('wang'), no = other(c4), errs = [];
  for (let i = 0; i < 5; i++) errs.push((await w.link('x@gmail.com', no, 'wang')).err);
  assert.deepStrictEqual(errs, ['wrong_code', 'wrong_code', 'wrong_code', 'wrong_code', 'expired_code']);
  assert.strictEqual((await w.link('new@gmail.com', c4)).err, 'wrong_code');
  await w.settle();
});

test('第一次用 Google 登入：很多人輪流接上不會用掉別人的次數；同一組代碼同時送只有一個人接得上', { skip: !DatabaseSync }, async t => {
  const w = await startGoogle(t), keep = await w.issue('chen');
  for (let i = 0; i < 8; i++) assert.strictEqual((await w.link('w' + i + '@gmail.com', await w.issue('wang'))).res.id, 'wang');
  assert.strictEqual((await w.link('chen@gmail.com', keep)).res.id, 'chen');
  const code = await w.issue('wang');
  const race = await Promise.all(['a', 'b', 'c', 'd'].map(x => w.link('r' + x + '@gmail.com', code)));
  assert.strictEqual(race.filter(r => r.res).length, 1, JSON.stringify(count(race)));
  const email = (await w.who('wang')).email, won = race.findIndex(r => r.res);
  assert.strictEqual(email, 'r' + 'abcd'[won] + '@gmail.com');
  await w.settle();
});

test('以前的紀錄：檔案存到雲端硬碟；要有權限才拿得到連結，連結改過或過期都打不開', { skip: !DatabaseSync }, async t => {
  const crypto = require('node:crypto'), { pathToFileURL } = require('node:url');
  const worker = (await import(pathToFileURL(path.join(__dirname, '../worker/src/index.js')))).default;
  const { post, env, settle } = await startWorker('pass1234');
  const { gas, sent } = linkGas(t, env);
  gas.run('0');
  const tok = {};
  for (const id of ['admin', 'chen', 'wang']) tok[id] = (await post('login', [id, 'pass1234'])).res.token;
  await settle();
  const call = (who, fn, params) => post({ fn, tok: tok[who], params });
  const feat = async who => (await call(who, 'boot', {})).res.features.old;
  assert.strictEqual(await feat('admin'), false, '還沒有檔案就不顯示');

  const bytes = Buffer.from([0, 255, 128, 37, 80, 68, 70]), id = crypto.createHash('sha256').update(bytes).digest('hex');
  const meta = { id, no: '211', name: "王's 紀錄(1).pdf", dir: '甲/乙', year: 2025, date: '2025-03-04', size: bytes.length, type: 'application/pdf' };
  const add = async (m, body, key) => {
    const r = await worker.fetch(new Request('https://api.example/old', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'X-Meta': encodeURIComponent(JSON.stringify(m)) }, body }), env, {});
    return [r.status, await r.json()];
  };
  const b64 = bytes.toString('base64');
  assert.deepStrictEqual(await add(meta, b64, 'the-key'), [403, { err: 'bad_key' }], '還沒有發鑰匙');
  const key = exp => env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('oldkey', ?, ?)").bind(crypto.createHash('sha256').update('the-key').digest('hex'), exp).run();
  await key(Date.now() - 1);
  assert.strictEqual((await add(meta, b64, 'the-key'))[0], 403, '鑰匙過期');
  await key(Date.now() + 60000);
  assert.strictEqual((await add(meta, b64, 'other'))[0], 403);
  assert.strictEqual((await add(meta, b64, ''))[0], 403);
  for (const bad of [{ id: 'x' }, { no: 'a' }, { name: '' }, { size: 3 }, { type: 'text/html\r\nX: 1' }, { date: '' }]) assert.strictEqual((await add({ ...meta, ...bad }, b64, 'the-key'))[0], 400, JSON.stringify(bad));
  assert.strictEqual((await add({ ...meta, size: 26 * 1024 * 1024 }, b64, 'the-key'))[1].err, 'too_big');
  assert.strictEqual((await add({ ...meta, id: 'a'.repeat(64) }, b64, 'the-key'))[0], 502, '內容和雜湊對不起來就不存');
  assert.deepStrictEqual(await add(meta, b64, 'the-key'), [200, { ok: true }]);
  assert.deepStrictEqual(await add(meta, b64, 'the-key'), [200, { ok: true, had: true }], '再送一次不會重複');
  assert.strictEqual(sent.filter(x => x.fn === '_oldPut').length, 2);
  assert.strictEqual(Object.values(gas.ctx.DriveApp._files).length, 1);

  assert.deepStrictEqual([await feat('admin'), await feat('chen'), await feat('wang')], [true, true, false]);
  assert.strictEqual((await call('wang', 'oldForms', {})).err, 'forbidden');
  assert.strictEqual((await call('wang', 'oldFiles', { no: '211' })).err, 'forbidden');
  assert.strictEqual((await post({ fn: 'oldFiles', params: { no: '211' } })).err, 'need_login');
  const forms = (await call('chen', 'oldForms', {})).res;
  assert.deepStrictEqual(forms.map(f => [f.no, f.n, f.from, f.to]), [['211', 1, 2025, 2025]], '只列有檔案的表單');
  const page = (await call('chen', 'oldFiles', { no: forms[0].alias })).res;
  assert.strictEqual(page.files.length, 1);
  assert.ok(!('id' in page.files[0]) && !('file' in page.files[0]));
  const get = (url, more) => worker.fetch(new Request(url), Object.assign({}, env, more), {});
  const r = await get(page.files[0].url);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(Buffer.from(await r.arrayBuffer()), bytes);
  assert.strictEqual(r.headers.get('Cache-Control'), 'private, no-store');
  assert.match(r.headers.get('Content-Disposition'), /^inline; filename\*=UTF-8''%E7%8E%8B%27s%20/);
  assert.strictEqual((await get(page.files[0].url.replace(/sig=(.)/, (_, c) => 'sig=' + (c === 'A' ? 'B' : 'A')))).status, 403);
  assert.strictEqual((await get(page.files[0].url.replace(/exp=\d+/, 'exp=9999999999999'))).status, 403);
  assert.strictEqual((await get('https://api.example/old')).status, 403);
  assert.strictEqual((await get(page.files[0].url, { SYNC_KEY: '' })).status, 403);
  // 別的資料夾的檔案，就算清單裡的代號被換掉也拿不到
  const other = gas.ctx.DriveApp.getRootFolder().createFile({ b: [1], t: 'image/png', n: 'x.png' }).getId();
  await env.DB.prepare('UPDATE old_files SET file = ?').bind(other).run();
  assert.strictEqual((await get(page.files[0].url)).status, 502);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 11 * 60000);
  assert.strictEqual((await get(page.files[0].url)).status, 403, '十分鐘後失效');
  // 會執行的格式一律下載
  await env.DB.prepare("UPDATE old_files SET type = 'text/html'").run();
  const again = (await call('chen', 'oldFiles', { no: '211' })).res.files[0].url;
  await env.DB.prepare('UPDATE old_files SET file = ?').bind('F1').run();
  assert.match((await get(again)).headers.get('Content-Disposition'), /^attachment/);
  await settle();
});

test('以前的紀錄：每張表單都有資料夾；直接放進去、搬動、刪掉的檔案，網站的清單跟著變', { skip: !DatabaseSync }, async t => {
  const { pathToFileURL } = require('node:url');
  const worker = (await import(pathToFileURL(path.join(__dirname, '../worker/src/index.js')))).default;
  const { post, env, settle } = await startWorker('pass1234');
  const { gas, sent } = linkGas(t, env);
  gas.ctx.ss_().insertSheet('表單清單').d = FORMS.map(r => r.slice());
  const tok = (await post('login', ['admin', 'pass1234'])).res.token;
  await settle();
  const drive = gas.ctx.DriveApp, scan = async () => { const l = []; await worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 26, 3, 0) }, env, { waitUntil: p => l.push(p) }); await Promise.all(l); };
  const rows = async sql => (await env.DB.prepare(sql).all()).results;
  await scan();
  const dir = Object.fromEntries((await rows('SELECT no, folder FROM old_folders')).map(x => [x.no, x.folder]));
  assert.deepStrictEqual(Object.keys(dir).sort(), FORMS.slice(1).map(r => r[0]).sort(), '每張表單都有');
  const A = '61', B = '33';
  assert.strictEqual(dir[A], 'ROOT/以前的紀錄/B1_內部品質檢討會議記錄【會議內部公告、簽到表、照片】');
  assert.deepStrictEqual(await rows('SELECT * FROM old_files'), []);

  const put = (folder, n, b, more) => { const id = drive.getFolderById(folder).createFile(gas.ctx.Utilities.newBlob(b, 'application/pdf', n)).getId(); Object.assign(drive._files[id], more); return id; };
  const a = put(dir[A], '113年會議.pdf', [1]), b = put(dir[A], '20250304.pdf', [2]), c = put(dir[A], '簽到表.pdf', [3]), d = put(dir[B], '通報.pdf', [4], { at: '2023-12-31T17:00:00.000Z' });
  const copy = put(dir[A], '簽到表 的副本.pdf', [3]);
  put(dir[A], 'Google 文件', [5], { google: true });
  put(dir[A], '空的.pdf', []);
  put(dir[A] + '/2026 核可紀錄', '核可.pdf', [6]);
  put('ROOT/以前的紀錄', '放錯層.pdf', [7]);
  await scan();
  const now = () => rows('SELECT file, no, year, date FROM old_files ORDER BY file').then(l => l.map(x => [x.file, x.no, x.year, x.date].join()));
  assert.deepStrictEqual(await now(), [a + `,${A},2024,2026-12-02`, b + `,${A},2025,2026-12-02`, c + `,${A},2026,2026-12-02`, d + `,${B},2024,2024-01-01`]);
  const f = (await post({ fn: 'oldFiles', tok, params: { no: A } })).res.files;
  assert.strictEqual(f.length, 3);
  const r = await worker.fetch(new Request(f.find(x => x.year === 2025).url), env, {});
  assert.deepStrictEqual([r.status, ...Buffer.from(await r.arrayBuffer())], [200, 2], '放進去的檔案打得開');
  await scan();
  assert.strictEqual((await now()).length, 4, '再掃一次不會重複');

  drive._dirs[a] = dir[B];
  drive._files[c].trashed = true;
  await scan();
  assert.ok((await now()).includes(a + `,${B},2024,2026-12-02`), '搬到別張表單');
  assert.ok(!(await now()).some(x => x.startsWith(c + ',')), '丟到垃圾桶');
  await scan();
  assert.ok((await now()).some(x => x.startsWith(copy + `,${A},`)), '另一份一樣的還在，就改列那一份');

  // Google 出錯、或 Google 端還是舊版：清單不能動
  const keep = await now(), fetch = gas.ctx.UrlFetchApp.fetch;
  gas.ctx.UrlFetchApp.fetch = () => ({ getResponseCode: () => 500 });
  await scan();
  gas.ctx.UrlFetchApp.fetch = fetch;
  assert.deepStrictEqual(await now(), keep);
  assert.ok(sent.some(x => x.fn === '_oldScan'));
  await settle();
});

test('以前的紀錄：264 張表單的資料夾一次掃得完；掃不成會記下原因', { skip: !DatabaseSync }, async t => {
  const { pathToFileURL } = require('node:url');
  const worker = (await import(pathToFileURL(path.join(__dirname, '../worker/src/index.js')))).default;
  const { post, env, settle } = await startWorker('pass1234');
  const { gas } = linkGas(t, env);
  const all = [FORMS[0].slice()].concat(Array.from({ length: 264 }, (_, i) => { const r = FORMS[1].slice(); r[0] = String(i + 1); r[4] = i ? '表單' + (i + 1) : '宣導資\uF9BE'; return r; }));
  gas.ctx.ss_().insertSheet('表單清單').d = all;
  await post('login', ['admin', 'pass1234']);
  await settle();
  const scan = async () => { const l = []; await worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 26, 3, 0) }, env, { waitUntil: p => l.push(p) }); await Promise.all(l); };
  const rows = async sql => (await env.DB.prepare(sql).all()).results, why = async () => (await rows("SELECT v FROM kv WHERE k = 'oldScan'")).map(x => x.v.slice(25)).join();
  await scan();
  assert.strictEqual(await why(), 'ok');
  const dir = Object.fromEntries((await rows('SELECT no, folder FROM old_folders')).map(x => [x.no, x.folder]));
  assert.strictEqual(Object.keys(dir).length, 264);
  assert.deepStrictEqual((await rows("SELECT v FROM kv WHERE k = 'oldRoot'")).map(x => x.v), [gas.run('oldRoot_().getId()')], '最外層的資料夾也記下來');
  assert.ok(dir['1'].endsWith('宣導資\u6599'), '相容字換成標準字');
  // 檔案多到要換頁：換頁的代號很長，和資料夾代號加起來也不能超過 2 KB
  for (let i = 0; i < 20; i++) gas.ctx.DriveApp.getFolderById(dir[String(250 + i % 15)]).createFile(gas.ctx.Utilities.newBlob([i + 1], 'application/pdf', i + '.pdf'));
  await scan();
  assert.strictEqual(await why(), 'ok');
  assert.strictEqual((await rows('SELECT DISTINCT file FROM old_files')).length, 20);
  // Google 之後把代號變得更長：自己拆小再問
  gas.ctx.DriveApp._pad = 700;
  gas.ctx.DriveApp.getFolderById(dir['250']).createFile(gas.ctx.Utilities.newBlob([99], 'application/pdf', '後來的.pdf'));
  await scan();
  assert.strictEqual(await why(), 'ok');
  assert.strictEqual((await rows('SELECT DISTINCT file FROM old_files')).length, 21);

  const fetch = gas.ctx.UrlFetchApp.fetch;
  gas.ctx.UrlFetchApp.fetch = () => ({ getResponseCode: () => 403, getContentText: () => JSON.stringify({ error: { message: 'Drive API has not been used' } }) });
  await scan();
  assert.strictEqual(await why(), 'drive_list_403 Drive API has not been used');
  gas.ctx.UrlFetchApp.fetch = fetch;
  await scan();
  assert.strictEqual(await why(), 'ok');
  await settle();
});

// ---------- 核可後自動存檔（worker/src/filed.js、apps-script/Filed.gs） ----------
async function startFiled(t) {
  const { pathToFileURL } = require('node:url');
  const worker = (await import(pathToFileURL(path.join(__dirname, '../worker/src/index.js')))).default;
  const w = await startWorker('pass1234'), { gas, sent } = linkGas(t, w.env), drive = gas.ctx.DriveApp;
  gas.ctx.applyOps_([{ t: 'grid', sheet: '表單清單', grid: FORMS }]);
  gas.ctx.DocumentApp = { create: n => Object.assign(drive.getRootFolder().createFile({ b: [1], t: 'application/vnd.google-apps.document', n }), { saveAndClose() {} }) };
  gas.run('var BUILT = [], BREAK = ""; buildDoc_ = function (f, r, data, doc) { if (BREAK) throw new Error(BREAK); BUILT.push(data); return doc; };');
  const tok = {};
  for (const id of ['admin', 'chen', 'wang']) tok[id] = (await w.post('login', [id, 'pass1234'])).res.token;
  const call = async (who, fn, params) => { const x = await w.post({ fn, tok: tok[who], params }); await w.settle(); assert.ok(!x.err, fn + ' ' + x.err); return x.res; };
  const today = (await call('admin', 'boot', {})).today;
  const send = async (time, label) => (await call('wang', 'saveRecord', { no: '211', cycle: '每日', label: label || today, action: 'submit', data: { time, date: label || today, who: '王小明', result: '全部正常', items: { gas: { v: '符合' } } } })).rec;
  const review = (id, ok, comment) => call('chen', 'reviewRecord', { id, ok, comment });
  return { ...w, gas, sent, tok, call, today, send, review,
    cron: async () => { const p = []; await worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 27, 3) }, w.env, { waitUntil: x => p.push(x) }); await Promise.all(p); await w.settle(); },
    files: () => Object.entries(drive._files).filter(([, f]) => !f.trashed).map(([id, f]) => [drive._dirs[id].replace(/^ROOT\//, ''), f.name]),
    all: () => Object.values(drive._files),
    rows: async () => (await w.env.DB.prepare('SELECT * FROM filed').all()).results,
    log: async act => (await call('admin', 'getLog', { n: 100 })).filter(r => r[3] === act) };
}
const DIR = '以前的紀錄/C9_日常火源自行檢查表/';

test('核可後自動存檔：送審、退回不放；核可後排程放進那張表單的資料夾，只放一次', { skip: !DatabaseSync }, async t => {
  const w = await startFiled(t), rec = await w.send('07:50'), file = [[DIR + w.today.slice(0, 4) + ' 核可紀錄', 'C9_日常火源自行檢查表_' + w.today + '.pdf']];
  assert.deepStrictEqual(await w.rows(), []);
  await w.review(rec.id, false, '再看一次');
  assert.deepStrictEqual(await w.rows(), [], '退回不放');
  await w.send('08:10'); await w.review(rec.id, true);
  assert.strictEqual((await w.rows())[0].rec, rec.id);
  assert.ok(!w.sent.some(q => q.fn === '_file'), '不在核可當下做，按下去不用等');
  await w.cron();
  assert.deepStrictEqual(w.files(), file, '暫存的文件也收掉了');
  assert.strictEqual(w.gas.run('BUILT.length + BUILT[0].time'), '108:10', '用核可的內容');
  const [x] = await w.rows();
  assert.deepStrictEqual([x.want, JSON.parse(x.files).length], [null, 1]);
  assert.deepStrictEqual((await w.log('核可存檔')).map(r => [r[1], r[4]]), [['(系統)', '日常火源自行檢查表 ' + w.today]]);
  await w.cron();
  assert.strictEqual(w.sent.filter(q => q.fn === '_file').length, 1, '沒有新的就不再做');
});
test('核可後自動存檔：核可後又改過就換成新的；還原核可就收回；只動自己放的', { skip: !DatabaseSync }, async t => {
  const w = await startFiled(t), rec = await w.send('07:50');
  await w.review(rec.id, true); await w.cron();
  const dir = w.gas.ctx.DriveApp._dirs, mine = Object.keys(dir).find(k => /^F/.test(k) && !w.gas.ctx.DriveApp._files[k].trashed);
  w.gas.ctx.DriveApp.getFolderById(dir[mine]).createFile({ b: [1], t: 'application/pdf', n: 'C9_日常火源自行檢查表_' + w.today + '.pdf' });      // 別人自己放的同名檔案
  const cur = await w.call('admin', 'openRecord', { id: rec.id });
  await w.call('admin', 'saveRecord', { id: rec.id, rev: cur.rec.rev, action: 'draft', data: { ...cur.data, time: '09:30' } });
  await w.cron();
  assert.strictEqual(w.files().length, 2, '換掉舊的，沒有變成三個');
  assert.strictEqual(w.gas.run('BUILT[BUILT.length - 1].time'), '09:30');
  const undo = async act => { const id = (await w.log(act))[0][6], see = await w.call('admin', 'undoInfo', { id }); await w.call('admin', 'undoChange', { id, rev: see.rev }); };
  await undo('核可');
  assert.strictEqual((await w.call('admin', 'openRecord', { id: rec.id })).rec.status, '送審');
  await w.cron();
  assert.strictEqual(w.files().length, 1, '只剩別人放的');
  assert.deepStrictEqual(await w.rows(), []);
  assert.strictEqual((await w.log('收回存檔')).length, 1);
});
test('核可後自動存檔：失敗會隔一段時間再試，三次後寫進操作紀錄；做好了但回應沒收到也不會變兩份', { skip: !DatabaseSync }, async t => {
  const w = await startFiled(t), rec = await w.send('07:50'), real = Date.now; let skip = 0;
  t.mock.method(Date, 'now', () => real() + skip);
  await w.review(rec.id, true);
  w.gas.run('BREAK = "範本壞了"');
  await w.cron(); await w.cron();
  assert.strictEqual(w.sent.filter(q => q.fn === '_file').length, 1, '還沒到時間不重試');
  assert.ok(w.all().every(f => f.trashed), '失敗也不留下暫存檔');
  skip += 10 * 60000; await w.cron();
  assert.strictEqual((await w.log('核可存檔失敗')).length, 0);
  skip += 20 * 60000; await w.cron();
  assert.match((await w.log('核可存檔失敗'))[0][5], /範本壞了/);
  w.gas.run('BREAK = ""');
  const to = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, o) => { const r = await to(url, o); if (JSON.parse(o.body).fn === '_file') throw new Error('timeout'); return r; });
  skip += 3600000; await w.cron();
  assert.deepStrictEqual([w.files().length, (await w.rows())[0].files], [1, '[]'], '檔案做好了，代號沒收到');
  t.mock.method(globalThis, 'fetch', to);
  skip += 3600000; await w.cron();
  assert.strictEqual(w.files().length, 1);
  assert.strictEqual((await w.rows())[0].want, null);
});
test('核可後自動存檔：一次核可很多份都會排進去，一輪最多做 10 份；做到一半又改過的下一輪再做', { skip: !DatabaseSync }, async t => {
  const { Book } = await import('../worker/src/shim.js'), w = await startFiled(t), ids = [];
  for (let d = 10; d < 22; d++) ids.push((await w.send('07:50', '2026-12-' + d)).id);
  const book = await new Book(w.env.DB).load(), sh = book.sheets.get('填寫紀錄'), c = sh.rows[0].vals.indexOf('狀態') + 1;
  sh.rows.forEach((row, i) => { if (i) sh.set(i + 1, c, '核可'); });
  await book.commit();
  assert.deepStrictEqual((await w.rows()).map(x => x.rec).sort(), ids.slice().sort());
  const to = globalThis.fetch; let first = true;
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const q = JSON.parse(o.body);
    if (q.fn === '_file' && first) { first = false; await w.env.DB.prepare("UPDATE filed SET want = 'new', tries = 0, at = ? WHERE rec = ?").bind(Date.now() + 1e6, q.id).run(); }
    return to(url, o);
  });
  await w.cron();
  assert.strictEqual(w.files().length, 10);
  assert.deepStrictEqual((await w.rows()).filter(x => x.want === 'new').map(x => JSON.parse(x.files).length), [1], '要再做一次，但記得已經放了哪個檔案');
  await w.cron();
  assert.strictEqual(w.files().length, 12);
});
test('核可後自動存檔：打勾頁不做檔案；同一天好幾份的檔名分得出來', { skip: !DatabaseSync }, async t => {
  const w = await startFiled(t), name = more => w.gas.run('filedName_({ item: "A6", name: "異常事件通報單" }, ' + JSON.stringify({ cycle: '發生時', label: '2026-12-27', summary: '', created: '2026-12-27 14:05:09', ...more }) + ')');
  assert.strictEqual(name({ summary: '跌倒／一樓/浴室' }), 'A6_異常事件通報單_2026-12-27_跌倒／一樓 浴室');
  assert.strictEqual(name({}), 'A6_異常事件通報單_2026-12-27_1405');
  assert.strictEqual(name({ cycle: '每日', summary: '全部正常' }), 'A6_異常事件通報單_2026-12-27');
  w.gas.run('var was = formOf_; formOf_ = function (no) { var f = was(no); f.schema = Object.assign({}, f.schema, { noExport: true }); return f; };');
  const rec = await w.send('07:50');
  await w.review(rec.id, true); await w.cron();
  assert.deepStrictEqual([w.files(), await w.rows()], [[], []]);
});
test('雲端資料夾的連結：副主任以上預設有，可以在職位權限關掉；資料夾還沒建好是空的', { skip: !DatabaseSync }, async t => {
  const w = await startFiled(t), url = async (who, fn = 'openForm') => { const x = await w.call(who, fn, { no: '211' }); return [x.canFolder, x.folder]; };
  assert.deepStrictEqual(await url('wang'), [true, '']);
  await w.env.DB.prepare("INSERT INTO old_folders (no, folder) VALUES ('211', 'abc-1')").run();
  const link = 'https://drive.google.com/drive/folders/abc-1';
  assert.deepStrictEqual(await url('wang'), [true, link]);
  assert.deepStrictEqual(await url('chen', 'oldFiles'), [true, link]);
  // 「以前的紀錄」清單：每張表單的資料夾，和最外層的資料夾
  await w.env.DB.prepare("INSERT INTO old_files (id, no, name, dir, year, date, size, type, file) VALUES ('x', '211', 'a.pdf', '', 2025, '2025-01-01', 1, 'application/pdf', 'f')").run();
  const list = async who => [(await w.call(who, 'oldForms', {})).map(f => [f.no, f.folder]), (await w.call(who, 'boot', {})).oldFolder];
  assert.deepStrictEqual(await list('chen'), [[['211', link]], ''], '還沒掃描過，不知道最外層是哪一個');
  await w.env.DB.prepare("INSERT INTO kv (k, v) VALUES ('oldRoot', 'top')").run();
  assert.deepStrictEqual(await list('chen'), [[['211', link]], 'https://drive.google.com/drive/folders/top']);
  const p = await w.call('admin', 'getPerms', {});
  assert.ok(!p.grant['填寫者'].includes('records.folder'));
  await w.call('admin', 'savePerms', { rev: p.rev, grant: { 副主任: p.grant['副主任'].filter(k => k !== 'records.folder') } });
  assert.deepStrictEqual(await url('wang'), [false, '']);
  const q = await w.call('admin', 'getPerms', {}), boss = (await w.call('chen', 'boot', {})).who.role;
  await w.call('admin', 'savePerms', { rev: q.rev, grant: { [boss]: q.grant[boss].filter(k => k !== 'records.folder') } });
  assert.deepStrictEqual(await list('chen'), [[['211', '']], undefined], '沒有權限就沒有網址');
});
