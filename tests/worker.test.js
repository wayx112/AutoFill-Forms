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
  const { post, settle, env } = await startWorker();
  const tok = {};
  for (const id of ['wang', 'chu']) tok[id] = (await post({ fn: 'login', params: { id, pw: 'pass1234' } })).res.token;
  const go = async (who, fn, params) => { const x = await post({ fn, tok: tok[who], params }); assert.ok(!x.err, fn + '：' + x.err); return x.res; };
  const boot = await go('wang', 'boot', {});
  assert.deepStrictEqual(boot.features, { flow: true, perms: true, myRecords: true });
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
  await go('chu', 'reviewRecord', { id: rec.id, ok: false, comment: '時間不對' });
  await go('wang', 'saveRecord', { id: rec.id, action: 'draft', data: { time: '09:30' } });
  const back = await go('wang', 'openRecord', { id: rec.id });
  assert.deepStrictEqual([back.rec.status, back.base.time, back.data.time], ['退回', '08:00', '09:30']);
  assert.strictEqual(JSON.parse((await row(2)).big).length, 8);
  await set('送審');
  const done = await go('chu', 'reviewRecord', { id: rec.id, ok: true });
  assert.deepStrictEqual([done.rec.status, done.base, done.data.time], ['核可', null, '09:30']);
  assert.strictEqual((await go('wang', 'myRecords', {}))[0].id, rec.id);
  await settle();
});

test('Worker：少了某個內容欄名時，其他欄不會錯位；只缺「內容～內容4」時會補回來', { skip: !DatabaseSync }, async () => {
  const { applyOps, gridOf, mirrorOps, Book } = await import('../worker/src/shim.js');
  const { env, settle } = await startWorker();
  const H = ['紀錄ID', '表單序號', '內容', '內容2', '內容3', '內容4', '退回時內容', '退回時內容2', '退回時內容3', '退回時內容4'];
  const row = ['x1', '211', 'a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4'];
  const put = async () => { await applyOps(env.DB, [{ t: 'grid', sheet: '填寫紀錄', grid: [H, row] }]); };
  const setHead = h => env.DB.prepare("UPDATE rows SET v = ? WHERE sheet = '填寫紀錄' AND r = 1").bind(JSON.stringify(h)).run();
  const read = async () => {
    const b = await new Book(env.DB).load(); await b.loadBig(['211']);
    const sh = b.sheets.get('填寫紀錄'), o = {};
    sh.rows[0].vals.forEach((h, i) => { if (h) o[h] = sh.rows[1].vals[i]; });
    return o;
  };
  await put();
  await setHead(H.map(h => (h === '內容4' ? '' : h)));                    // 有人在試算表刪掉一個用不到的欄名
  let o = await read();
  assert.deepStrictEqual([o['內容3'], o['內容4'], o['退回時內容'], o['退回時內容4']], ['a3', undefined, 'b1', 'b4']);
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
  const { post, settle, env } = await startWorker();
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
