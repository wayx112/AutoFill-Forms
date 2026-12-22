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
/** 員工：admin、chu 有密碼；wang 還沒設密碼。 */
async function startWorker() {
  execFileSync(process.execPath, [path.join(__dirname, '../worker/build.cjs')]);
  const worker = (await import('../worker/src/index.js')).default;
  const { applyOps } = await import('../worker/src/shim.js');
  const env = { DB: fakeD1() }, pending = [];
  const ids = { 許泰彬: ['admin', 'pass1234'], 朱淑靜: ['chu', 'pass1234'], 王又生: ['wang', ''] };
  const staff = STAFF.filter(r => r.length > 1).map((r, i) => r.concat(i ? ids[r[0]] || ['', ''] : ['帳號', '密碼']));
  await applyOps(env.DB, [{ t: 'grid', sheet: '員工', grid: staff }, { t: 'grid', sheet: '表單清單', grid: FORMS }]);
  const post = async (fn, args, tok, ip) => {
    const req = new Request('https://api.example/', { method: 'POST', headers: { 'CF-Connecting-IP': ip || '1.1.1.1' }, body: JSON.stringify({ fn, args, tok }) });
    return (await worker.fetch(req, env, { waitUntil: p => pending.push(p) })).json();
  };
  return { post, env, settle: async () => { while (pending.length) await pending.shift(); } };
}
const count = list => list.reduce((o, x) => { const k = x.err || 'ok'; o[k] = (o[k] || 0) + 1; return o; }, {});

test('Worker：密碼錯 10 次鎖 10 分鐘；同時送、換大小寫都不能多試；別的帳號不受影響', { skip: !DatabaseSync }, async t => {
  const { post, settle } = await startWorker();
  const tries = await Promise.all(Array.from({ length: 40 }, (_, i) => post('login', [['chu', ' CHU', 'chu@x.tw', 'chu' + ' '.repeat(i) + '@x', 'chu' + ' '.repeat(57) + i][i % 5], 'nope' + i])));
  assert.deepStrictEqual(count(tries), { bad_login: 10, locked: 30 });
  assert.strictEqual((await post('login', ['chu @x', 'pass1234'])).err, 'locked');
  assert.strictEqual((await post('login', ['chu', 'pass1234'])).err, 'locked');
  const tok = (await post('login', ['admin', 'pass1234'])).res.token;
  const log = (await post('getLog', [50], tok)).res.filter(r => r[3] === '登入失敗');
  assert.strictEqual(log.length, 10, '失敗有寫進操作紀錄');
  await settle();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 601000);
  assert.ok((await post('login', ['chu', 'pass1234'])).res, '10 分鐘後可以再登入');
  await settle();
});
test('Worker：登入成功會清掉錯誤次數；同一個來源錯太多次只擋那個來源', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker();
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 9; i++) assert.strictEqual((await post('login', ['chu', 'nope'])).err, 'bad_login');
    assert.ok((await post('login', ['chu', 'pass1234'])).res, '錯 9 次還能登入');
  }
  // 登入成功、帳號已鎖住的重試不算在來源的次數裡
  for (let i = 0; i < 20; i++) await post('login', ['admin', 'pass1234'], '', '9.9.9.9');
  for (let i = 0; i < 40; i++) await post('login', ['nobody', 'x'], '', '9.9.9.9');
  for (let i = 0; i < 289; i++) await post('login', ['nobody' + i, 'x'], '', '9.9.9.9');
  assert.ok((await post('login', ['chu', 'pass1234'], '', '9.9.9.9')).res, '只錯了 299 次');
  const rush = await Promise.all(Array.from({ length: 12 }, (_, i) => post('login', [i % 2 ? 'chu' : 'admin', 'pass1234'], '', '9.9.9.9')));
  assert.deepStrictEqual(count(rush), { ok: 12 }, '交班時很多人同時登入不會互相擋到');
  await post('login', ['nobody', 'x'], '', '9.9.9.9');
  assert.ok((await post('login', ['chu', 'pass1234'], '', '9.9.9.9')).res);
  await post('login', ['last', 'x'], '', '9.9.9.9');
  assert.strictEqual((await post('login', ['chu', 'pass1234'], '', '9.9.9.9')).err, 'locked');
  assert.ok((await post('login', ['chu', 'pass1234'])).res);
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
  assert.deepStrictEqual(count(many), { wrong_code: 5, expired_code: 5 });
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
  await env.DB.prepare("DELETE FROM kv WHERE k = 'pend'").run();
  await post('login', ['admin', 'nope']);
  await settle();
  assert.strictEqual(await env.DB.prepare("SELECT v FROM kv WHERE k = 'pend'").first(), null);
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
const FIRE = { time: '07:50', who: '許泰彬', items: { gas: { v: '符合', note: '已關閉' } } };

for (const [name, head] of [['還沒有填寫紀錄表', null], ['標題的「內容」欄名已被清掉（線上現況）', BROKEN]]) {
  test('Worker：存檔後再打開，內容還在，抄到試算表的也是完整內容──' + name, { skip: !DatabaseSync }, async t => {
    const { post, env, settle } = await startWorker(), { gas } = linkGas(t, env);
    if (head) await env.DB.prepare("INSERT INTO rows (sheet, r, v) VALUES ('填寫紀錄', 1, ?)").bind(JSON.stringify(head)).run();
    const call = async (fn, ...args) => { const x = await post(fn, args, tok); assert.ok(!x.err, fn + ' ' + x.err); await settle(); return x.res; };
    const tok = (await post('login', ['admin', 'pass1234'])).res.token;
    const { rec: { label } } = await call('openRecord', { no: '211', cycle: '每日' });
    const { rec: { id }, data } = await call('saveRecord', { no: '211', cycle: '每日', label, data: FIRE, action: 'draft' });
    assert.strictEqual(data.who, '許泰彬');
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
    assert.deepStrictEqual(JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v), H);
  });
}

test('Worker：D1 還沒有資料時，登入帶金鑰轉給 Google 處理', { skip: !DatabaseSync }, async t => {
  const { post, env, settle } = await startWorker(), { gas, sent } = linkGas(t, env);
  gas.sheets['員工'] = gas.run("ss_().insertSheet('員工')");
  STAFF.filter(r => r.length > 1).forEach((r, i) => gas.sheets['員工'].appendRow(r.concat(i ? [r[0] === '許泰彬' ? 'admin' : '', r[0] === '許泰彬' ? 'pass1234' : ''] : ['帳號', '密碼'])));
  await env.DB.prepare('DELETE FROM rows').run();
  assert.ok((await post('login', ['admin', 'pass1234'])).res.token);
  await settle();
  assert.ok(sent.every(q => q.key === env.SYNC_KEY));
});
