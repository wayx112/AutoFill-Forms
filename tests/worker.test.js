// Cloudflare 版：apps-script/*.gs 打包後能在模擬環境執行（完整流程測試見 worker/README 用 wrangler dev）
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { FORMS, STAFF } = require('./harness');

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
