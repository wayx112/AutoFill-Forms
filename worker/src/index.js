// 例行表單系統 API（Cloudflare Worker）。
// POST /       網頁呼叫：{fn:'login', args} 或 {fn, tok, args}，回傳 {res} 或 {err}（與 Apps Script 的 doPost 相同）
// POST /sync   Google 試算表 → D1：{key, ops}（試算表上有人編輯、或第一次連接時整份送來）
// 需要 Google 服務的功能（輸出、上傳、日曆、系統設定）轉給 Apps Script 執行。
import { makeGas } from './gas.js';
import { Book, applyOps, mirrorOps } from './shim.js';

const GAS_FNS = new Set(['exportRecord', 'exportMonth', 'uploadFile', 'uploadTemplate', 'syncCalendar', 'installTriggers',
  'getSettings', 'saveSettings', 'saveFormConfig', 'saveFieldRules', 'connectWorker']);
const BIG_FNS = new Set(['openRecord', 'newRecord', 'saveRecord', 'reviewRecord']);

function cors(env, req) {
  const o = req.headers.get('Origin') || '';
  const allow = (env.ALLOW_ORIGINS || '*').split(',').map(s => s.trim());
  return {
    'Access-Control-Allow-Origin': allow.indexOf('*') >= 0 ? '*' : allow.indexOf(o) >= 0 ? o : allow[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'X-Backend, Server-Timing',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
const json = (o, h, status) => new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, h) });
const errMsg = e => String((e && e.message) || e).replace(/^Error:\s*/, '');
function keyOk(env, k) {
  const a = String(env.SYNC_KEY || ''), b = String(k || '');
  if (a.length < 20 || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function callGas(env, body) {
  if (!env.GAS_URL) throw new Error('gas_not_set');
  const r = await fetch(env.GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: env.SYNC_KEY }, body)), redirect: 'follow' });
  const t = await r.text();
  let x;
  try { x = JSON.parse(t); } catch (e) { throw new Error('gas_bad_reply:' + r.status); }
  if (x.err) throw new Error(x.err);
  return x;
}
/** 背景把網站上的修改抄回 Google 試算表、寄信。失敗不影響網頁（下次修改或整份同步時會補上）。 */
async function afterCommit(env, db, ch, mails) {
  // 上次沒抄成功的一起補上；這次也失敗就記下來，下次（或每 10 分鐘的排程）再試
  let pend = null;
  try { const p = await db.prepare("SELECT v FROM kv WHERE k = 'pend'").first(); pend = p ? JSON.parse(p.v) : null; } catch (e) {}
  if (pend) {
    (pend.grid || []).forEach(n => ch.grid.add(n));
    (pend.rec || []).forEach(k => ch.recKeys.add(k));
    ch.recDel = ch.recDel.concat(pend.del || []);
  }
  try {
    const ops = await mirrorOps(db, ch);
    if (ops.length) await callGas(env, { fn: '_mirror', ops });
    if (pend) await db.prepare("DELETE FROM kv WHERE k = 'pend'").run();
  } catch (e) {
    console.log('mirror failed', errMsg(e));
    const p = { grid: [...ch.grid], rec: [...ch.recKeys], del: ch.recDel };
    await db.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('pend', ?)").bind(JSON.stringify(p)).run();
  }
  if (mails.length) { try { await callGas(env, { fn: '_mail', mails }); } catch (e) { console.log('mail failed', errMsg(e)); } }
}

/** D1 還沒有資料（剛部署、還沒同步）：這次照舊交給 Apps Script 處理，同時請 Apps Script 把整份資料送過來。 */
async function passThrough(env, ctx, q, h) {
  ctx.waitUntil((async () => {
    const last = await env.DB.prepare("SELECT v FROM kv WHERE k = 'seedAt'").first();
    if (last && Date.now() - Number(last.v) < 120000) return;           // 兩分鐘內只請一次
    await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('seedAt', ?)").bind(String(Date.now())).run();
    let err = '';
    try { await callGas(env, { fn: '_seed' }); } catch (e) { err = errMsg(e); console.log('seed failed', err); }
    await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('seedErr', ?)").bind(err.slice(0, 300)).run();
  })());
  const r = await fetch(env.GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(q), redirect: 'follow' });
  return new Response(await r.text(), { status: 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'X-Backend': 'gas' }, h) });
}
async function handleApi(req, env, ctx, h) {
  let q;
  try { q = JSON.parse(await req.text()); } catch (e) { return json({ err: 'bad_request' }, h, 400); }
  const fn = String(q.fn || ''), args = Array.isArray(q.args) ? q.args : [];
  const t0 = Date.now();
  try {
    const book = await new Book(env.DB).load(fn === 'getLog' ? ['修改紀錄'] : []);
    if (!book.sheets.get('員工').exists()) return await passThrough(env, ctx, q, h);
    if (BIG_FNS.has(fn)) await book.loadBig(book.formNosIn(args));
    const gas = makeGas(book.globals(env));
    let res;
    if (fn === 'login') res = gas.login(args[0], args[1]);
    else if (fn === 'firstLogin') res = gas.firstLogin(args[0], args[1], args[2]);
    else if (GAS_FNS.has(fn)) {
      const s = gas.session_(q.tok);
      if (!s) throw new Error('need_login');
      const x = await callGas(env, { fn: '_call', user: s.id, name: fn, args });
      if (x.ops && x.ops.length) await applyOps(env.DB, x.ops);
      res = x.res;
    } else res = gas.api(q.tok, fn, args);
    const ch = await book.commit();
    if (ch.grid.size || ch.recKeys.size || ch.recDel.length || Object.keys(ch.append).length || book.mails.length) ctx.waitUntil(afterCommit(env, env.DB, ch, book.mails));
    return json({ res }, Object.assign({ 'Server-Timing': 'app;dur=' + (Date.now() - t0) }, h));
  } catch (e) {
    return json({ err: errMsg(e) }, h);
  }
}
async function handleSync(req, env, h) {
  let q;
  try { q = JSON.parse(await req.text()); } catch (e) { return json({ err: 'bad_request' }, h, 400); }
  if (!keyOk(env, q.key)) return json({ err: 'bad_key' }, h, 403);
  try {
    if (q.ops) await applyOps(env.DB, q.ops);
    const c = await env.DB.prepare('SELECT sheet, COUNT(*) AS n FROM rows GROUP BY sheet').all();
    return json({ ok: true, rows: Object.fromEntries(c.results.map(x => [x.sheet, x.n])) }, h);
  } catch (e) { return json({ err: errMsg(e) }, h, 500); }
}

export default {
  async scheduled(ev, env, ctx) {
    ctx.waitUntil(afterCommit(env, env.DB, { grid: new Set(), recKeys: new Set(), recDel: [], append: {} }, []));
  },
  async fetch(req, env, ctx) {
    const h = cors(env, req), url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM rows WHERE sheet = '員工'").first().catch(() => null);
      const s = await env.DB.prepare("SELECT k, v FROM kv WHERE k IN ('seedAt', 'seedErr')").all().catch(() => ({ results: [] }));
      const m = Object.fromEntries(s.results.map(x => [x.k, x.v]));
      return json({ ok: true, app: '例行表單系統 API', backend: c && c.n ? 'd1' : 'gas', staffRows: c ? c.n : 0,
        seedAt: m.seedAt ? new Date(Number(m.seedAt)).toISOString() : '', seedErr: m.seedErr || '', keySet: String(env.SYNC_KEY || '').length >= 20 }, h);
    }
    if (req.method !== 'POST') return json({ err: 'bad_request' }, h, 405);
    if (url.pathname === '/sync') return handleSync(req, env, h);
    if (url.pathname === '/') return handleApi(req, env, ctx, h);
    return json({ err: 'not_found' }, h, 404);
  }
};
