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
  const post = async q => {
    const req = new Request('https://api.example/', { method: 'POST', body: JSON.stringify(q) });
    const res = await worker.fetch(req, env, { waitUntil: p => pending.push(p) });
    return res.json();
  };
  const settle = async () => { while (pending.length) await pending.shift(); };
  return { post, settle };
}

test('Worker：登入錯 10 次會鎖住（失敗次數要寫回 D1）', { skip: !DatabaseSync }, async () => {
  const { post, settle } = await startWorker();
  for (let i = 0; i < 10; i++) assert.strictEqual((await post({ fn: 'login', params: { id: 'wang', pw: 'nope' } })).code, 'bad_login');
  assert.strictEqual((await post({ fn: 'login', params: { id: 'wang', pw: 'pass1234' } })).code, 'locked');
  assert.ok((await post({ fn: 'login', params: { id: 'chu', pw: 'pass1234' } })).res.token, '別的帳號不受影響');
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
