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
  const stmt = (sql, args) => {
    const s = { sql, args, bind: (...a) => stmt(sql, a), all: async () => run(s), run: async () => run(s), first: async () => run(s).results[0] || null };
    return s;
  };
  return {
    prepare: sql => stmt(sql, []),
    batch: async list => {
      db.exec('BEGIN');
      try { const out = list.map(run); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  };
}
async function startWorker() {
  execFileSync(process.execPath, [path.join(__dirname, '../worker/build.cjs')]);
  const worker = (await import('../worker/src/index.js')).default;
  const { applyOps } = await import('../worker/src/shim.js');
  const env = { DB: fakeD1() }, pending = [];
  const ids = { 許泰彬: 'admin', 朱淑靜: 'chu', 王又生: 'wang' };
  const staff = STAFF.filter(r => r.length > 1).map((r, i) => r.concat(i ? [ids[r[0]] || '', ids[r[0]] ? 'pass1234' : ''] : ['帳號', '密碼']));
  await applyOps(env.DB, [{ t: 'grid', sheet: '員工', grid: staff }, { t: 'grid', sheet: '表單清單', grid: FORMS }]);
  const post = async (q, ip) => {
    const req = new Request('https://api.example/', { method: 'POST', headers: { 'CF-Connecting-IP': ip || '1.1.1.1' }, body: JSON.stringify(q) });
    const res = await worker.fetch(req, env, { waitUntil: p => pending.push(p) });
    return res.json();
  };
  const settle = async () => { while (pending.length) await pending.shift(); };
  return { post, settle, env };
}

test('Worker：登入錯 10 次會鎖住（失敗次數要寫回 D1）', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker();
  for (let i = 0; i < 10; i++) assert.strictEqual((await post({ fn: 'login', params: { id: 'wang', pw: 'nope' } })).code, 'bad_login');
  assert.strictEqual((await post({ fn: 'login', params: { id: 'wang', pw: 'pass1234' } })).code, 'locked');
  assert.ok((await post({ fn: 'login', params: { id: 'chu', pw: 'pass1234' } })).res.token, '別的帳號不受影響');
  await settle();
});

test('Worker：同時送很多次、換大小寫也只能試 10 次；登入成功清掉次數；同一來源錯太多只擋那個來源', { skip: !DatabaseSync }, async t => {
  const { post, settle } = await startWorker();
  const login = (id, pw, ip) => post({ fn: 'login', params: { id, pw } }, ip);
  for (let i = 0; i < 9; i++) await login('wang', 'nope');
  assert.ok((await login('wang', 'pass1234')).res, '錯 9 次還能登入');
  for (let i = 0; i < 9; i++) assert.strictEqual((await login('wang', 'nope')).code, 'bad_login', '成功後重新計次');
  const tries = await Promise.all(Array.from({ length: 40 }, (_, i) => login(['chu', ' CHU', 'chu@x.tw', 'chu' + ' '.repeat(i) + '@x', 'chu' + ' '.repeat(57) + i][i % 5], 'nope' + i)));
  assert.strictEqual(tries.filter(x => x.code === 'bad_login').length, 10);
  assert.strictEqual(tries.filter(x => x.code === 'locked').length, 30);
  assert.strictEqual((await login('chu @x', 'pass1234')).code, 'locked');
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
  assert.ok((await login('chu', 'pass1234')).res, '10 分鐘後可以再登入');
  await settle();
});

test('Worker：存檔後重新打開、再存一次，內容都還在', { skip: !DatabaseSync }, async () => {
  const { post, settle, env } = await startWorker();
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
  const names = ['內容', '內容2', '內容3', '內容4'];
  assert.deepStrictEqual(head.filter(x => /^內容/.test(String(x))), names);
  // 舊版已經把標題列的內容欄名清掉的資料庫：打開就補回原位，之前存的內容讀得到
  const broken = JSON.stringify(head.map(x => (names.includes(x) ? null : x)));
  await env.DB.prepare("UPDATE rows SET v = ? WHERE sheet = '填寫紀錄' AND r = 1").bind(broken).run();
  assert.strictEqual((await post({ fn: 'openRecord', tok, params: { id: rec.id } })).res.data.time, '09:00');
  assert.deepStrictEqual(JSON.parse((await env.DB.prepare("SELECT v FROM rows WHERE sheet = '填寫紀錄' AND r = 1").first()).v), head);
  await settle();
});

test('Worker：兩人同時存同一份，只有一個成功；用網址代號打開讀得到內容', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker();
  const tok = {};
  for (const id of ['wang', 'chu']) tok[id] = (await post({ fn: 'login', params: { id, pw: 'pass1234' } })).res.token;
  const boot = (await post({ fn: 'boot', tok: tok.wang, params: {} })).res;
  const key = { no: '211', cycle: '每日', label: boot.today };
  const save = (who, time, more) => post({ fn: 'saveRecord', tok: tok[who], params: { ...key, data: { time }, action: 'draft', ...more } });
  // 兩人同時新增同一期
  const a = await Promise.all([save('wang', '08:00', { rev: '' }), save('chu', '09:00', { rev: '' })]);
  assert.deepStrictEqual(a.map(x => x.code || 'ok').sort(), ['conflict', 'ok']);
  const rec = a.find(x => x.res).res.rec;
  assert.strictEqual((await post({ fn: 'listRecords', tok: tok.chu, params: { no: '211' } })).res.length, 1, '不會變成兩份');
  // 兩人同時改同一份
  const b = await Promise.all([save('wang', '08:01', { id: rec.id, rev: rec.rev, data: { time: '08:01', who: '王又生' } }), save('chu', '09:01', { id: rec.id, rev: rec.rev, data: { time: '09:01', who: '朱淑靜' } })]);
  assert.deepStrictEqual(b.map(x => x.code || 'ok').sort(), ['conflict', 'ok']);
  // 首頁待辦用「表單代號＋期別代號」打開
  const pa = (await post({ fn: 'openForm', tok: tok.wang, params: { no: '211' } })).res.periods.find(p => p.label === boot.today).pa;
  const opened = (await post({ fn: 'openRecord', tok: tok.wang, params: { no: boot.aliases['211'], pa } })).res;
  assert.strictEqual(opened.rec.id, rec.id);
  assert.match(opened.data.time, /^0[89]:01$/);
  await settle();
});
test('Worker：抄到試算表失敗時，登入失敗不會把待補清單蓋成空的', { skip: !DatabaseSync }, async () => {
  const { post, env, settle } = await startWorker();
  await post({ fn: 'login', params: { id: 'admin', pw: 'nope' } });                    // 第一次會補標題欄，那些要記
  await settle();
  await env.DB.prepare("DELETE FROM kv WHERE k = 'pend'").run();
  await post({ fn: 'login', params: { id: 'admin', pw: 'nope' } });
  await settle();
  assert.strictEqual(await env.DB.prepare("SELECT v FROM kv WHERE k = 'pend'").first(), null);
});
