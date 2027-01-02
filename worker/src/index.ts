// 例行表單系統 API（Cloudflare Worker）。
// POST /       網頁呼叫：{fn, tok, params}，回傳 {res} 或 {err, code, msg, detail}（與 Apps Script 的 doPost 相同，契約見 API.md）
// GET /old     以前的紀錄：打開一個檔案（連結由 oldFiles 給）；POST /old 是搬檔程式送檔案進來
// POST /sync   Google 試算表 → D1：{key, ops}（試算表上有人編輯、或第一次連接時整份送來）
// 需要 Google 服務的功能（輸出、上傳、日曆、系統設定）轉給 Apps Script 執行。
import { makeGas } from './gas.js';
import { googleUser } from './google.ts';
import { folderUrl, hasOld, OLD_FNS, oldAdd, oldFile, oldList, oldScan } from './old.ts';
import { fileApproved } from './filed.ts';
import { Book, applyOps, applyFromGas, gridOf, keepPerms, mirrorOps, pendOf, pruneUndo, STALE } from './shim.ts';
import type { Fail, Gas } from './gas.js';
import type { Change, Env, GoogleUser, Op, Pend, Query } from './types.ts';

/** 同一次請求裡，因為資料被別人改過而重做時要留著的東西。 */
type Use = { fail: (e?: unknown) => Fail; google?: GoogleUser; counted?: boolean; salts?: string[]; live?: string[] };
type Headers_ = Record<string, string>;
/** 還沒抄到試算表的一份：k 是 kv 的鍵。 */
type Waiting = { k: string; p: Pend };

const GAS_FNS = new Set(['exportRecord', 'exportMonth', 'uploadFile', 'uploadTemplate', 'parseTemplateSchema', 'syncCalendar', 'installTriggers',
  'getSettings', 'saveSettings', 'connectWorker']);
const BIG_FNS = new Set(['openRecord', 'newRecord', 'saveRecord', 'reviewRecord', 'deleteRecord']);
// 用不到填寫紀錄的功能：不讀全部紀錄。漏列只是慢一點；列錯（或以後改成會用到）也會自動補讀，不會少資料。
const NO_REC = new Set(['login', 'firstLogin', 'googleLogin', 'changePassword', 'logout', 'listForms', 'listAccounts', 'listStaffPage', 'listDuties', 'saveDuty', 'renameDuty', 'addDuty', 'deleteDuty',
  'saveAccount', 'issueFirstCode', 'resetToFirstLogin', 'listFormConfig', 'saveFormConfig', 'saveFormTag', 'saveTagColors', 'saveReviewers', 'addFormItem', 'getFieldRules', 'saveFieldRules', 'getLog', 'getPerms', 'savePerms', 'saveLoginLook', 'getCampuses', 'saveCampus', ...OLD_FNS, ...GAS_FNS]);

function originOk(env: Env, req: Request): boolean {
  const o = req.headers.get('Origin');
  if (!o) return true;
  const allow = (env.ALLOW_ORIGINS || '*').split(',').map(s => s.trim());
  return allow.includes('*') || allow.includes(o);
}
function cors(env: Env, req: Request): Headers_ {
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
const SEC_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const json = (o: unknown, h?: Headers_, status?: number) => new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, SEC_HEADERS, h) });
const errMsg = (e: any): string => String((e && e.message) || e).replace(/^Error:\s*/, '');
function keyOk(env: Env, k: unknown): boolean {
  const a = String(env.SYNC_KEY || ''), b = String(k || '');
  if (a.length < 20 || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function callGas(env: Env, body: Record<string, any>): Promise<any> {
  if (!env.GAS_URL) throw new Error('gas_not_set');
  const r = await fetch(env.GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: env.SYNC_KEY }, body)), redirect: 'follow' });
  const t = await r.text();
  let x;
  try { x = JSON.parse(t); } catch (e) { throw new Error('gas_bad_reply:' + r.status); }
  if (x.err) throw Object.assign(new Error(x.err), { detail: x.detail || null, fromGas: true });
  return x;
}
/** 背景把網站上的修改抄回 Google 試算表、寄信。失敗不影響網頁：沒抄成功的記在 D1，下次（或每 10 分鐘的排程）再抄。
 *  need＝Google 端動工前一定要先抄好的是哪些；那些沒抄好就丟錯，不相干的抄不過去不影響。 */
async function afterCommit(env: Env, db: D1Database, ch: Change, mails: any[], need?: (p: Pend) => unknown): Promise<void> {
  // 沒有跟著資料一起記下來的，先記再抄
  if (!ch.pend && (ch.grid.size || ch.recKeys.size || ch.recDel.length)) {
    ch.pend = 'pend:' + crypto.randomUUID();
    await db.prepare('INSERT INTO kv (k, v) VALUES (?, ?)').bind(ch.pend, pendOf(ch)).run();
  }
  const mark = (l: Waiting[], at: number) => db.prepare("UPDATE kv SET v = json_set(v, '$.at', CAST(? AS INTEGER)) WHERE k IN (SELECT value FROM json_each(?))").bind(at, JSON.stringify(l.map(x => x.k))).run();
  // 別人剛寫、正在抄的（30 秒內）不用搶著抄；沒抄成功的時間會歸零，下一次就一起補
  const list = (await db.prepare("SELECT k, v FROM kv WHERE (k = 'pend' OR k LIKE 'pend:%') AND json_valid(v)").all<{ k: string; v: string }>()).results
    .map(x => ({ k: x.k, p: Object.assign({ at: 0, grid: [], rec: [], del: [] }, JSON.parse(x.v)) })).filter(x => need || x.k === ch.pend || Date.now() - x.p.at >= 30000);
  if (list.some(x => x.k !== ch.pend)) await mark(list, Date.now());
  const bad: Waiting[] = [];
  let down = false;
  const send = async (l: Waiting[], append: Change['append']): Promise<void> => {
    if (down) return void bad.push(...l);
    const all = (k: 'grid' | 'rec' | 'del') => l.flatMap(x => x.p[k]);
    try {
      const ops = await mirrorOps(db, { grid: new Set(all('grid')), recKeys: new Set(all('rec')), recDel: [...new Set(all('del'))], append });
      if (ops.length) await callGas(env, { fn: '_mirror', ops });
      if (l.length) await db.prepare('DELETE FROM kv WHERE k IN (SELECT value FROM json_each(?))').bind(JSON.stringify(l.map(x => x.k))).run();
    } catch (e) {
      console.log('mirror failed', errMsg(e));
      down = !e.fromGas || /lock/i.test(errMsg(e));                // Google 連不上或正在忙：不用再試別的
      if (down || l.length < 2) return void bad.push(...l);
      const m = l.length >> 1;                                      // 其中有抄不過去的：對半分開再抄，不能拖累其他的
      await send(l.slice(0, m), {});
      await send(l.slice(m), append);
    }
  };
  await send(list, ch.append);
  if (bad.length) await mark(bad, 0);
  if (need && (down || bad.some(x => need(x.p)))) throw new Error('gas_bad_reply');
  if (mails.length) { try { await callGas(env, { fn: '_mail', mails }); } catch (e) { console.log('mail failed', errMsg(e)); } }
}

/** D1 還沒有資料（剛部署、還沒同步）：這次照舊交給 Apps Script 處理，同時請 Apps Script 把整份資料送過來。 */
async function passThrough(env: Env, ctx: ExecutionContext, q: Query, h: Headers_): Promise<Response> {
  ctx.waitUntil((async () => {
    const last = await env.DB.prepare("SELECT v FROM kv WHERE k = 'seedAt'").first();
    if (last && Date.now() - Number(last.v) < 120000) return;           // 兩分鐘內只請一次
    await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('seedAt', ?)").bind(String(Date.now())).run();
    let err = '';
    try { await callGas(env, { fn: '_seed' }); } catch (e) { err = errMsg(e); console.log('seed failed', err); }
    await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('seedErr', ?)").bind(err.slice(0, 300)).run();
  })());
  // Google 那邊的公開網址已經不收登入和讀寫，要帶同步金鑰轉過去
  const r = await fetch(env.GAS_URL!, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: env.SYNC_KEY, fn: '_pass', q }), redirect: 'follow' });
  return new Response(await r.text(), { status: 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'X-Backend': 'gas' }, h) });
}
const NO_CHANGE = (): Change => ({ grid: new Set(), recKeys: new Set(), recDel: [], append: {} });
const isStale = (e: any): boolean => !!e && e.message === STALE;
const UNDO_DAYS = 180;                                               // 和 apps-script/Undo.ts 的 UNDO_DAYS 一樣
const TRIES = 5;
const TRY_MS = 600000, TRY_MAX = 10, TRY_MAX_IP = 300, CODE_MS = 8 * 86400e3, CODE_MAX = 5;
/** 帳號的固定寫法，當計次的鍵：再整理一次也不會變，同一個帳號不能換寫法（例如「chen @x」）多試。 */
const cleanId = (x: unknown): string => String(x == null ? '' : x).split('@')[0].slice(0, 60).trim().toLowerCase();
/** 登入前先在 D1 記一次再比對密碼。計數是一句 SQL，同時送很多次也不會少算。
 *  回傳 ms 時間內是否還在 max 次以內；到達上限時重新起算。 */
async function countTry(db: D1Database, k: string, max: number, ms?: number): Promise<boolean> {
  const now = Date.now();
  const r = await db.prepare(`INSERT INTO kv (k, v, exp) VALUES (?1, '1', ?2) ON CONFLICT (k) DO UPDATE SET
    v = CASE WHEN exp > ?3 THEN CAST(CAST(v AS INTEGER) + 1 AS TEXT) ELSE '1' END,
    exp = CASE WHEN exp > ?3 AND CAST(v AS INTEGER) <> ?4 - 1 THEN exp ELSE ?2 END
    RETURNING v`).bind(k, now + (ms || TRY_MS), now, max).first<{ v: string }>();
  return Number(r!.v) <= max;
}
/** 同一個來源錯太多次就先擋下。整個機構共用一個對外 IP，所以只算真的登入失敗的，成功和已鎖住的重試不算。 */
async function checkIp(db: D1Database, k: string): Promise<void> {
  const r = await db.prepare('SELECT v FROM kv WHERE k = ? AND exp > ?').bind(k, Date.now()).first();
  if (r && Number(r.v) >= TRY_MAX_IP) throw new Error('locked');
}
const clearTry = (db: D1Database, id: string) => db.prepare('DELETE FROM kv WHERE k = ?').bind('try:' + id).run();

/** 只輸入代碼、沒說是哪個帳號（第一次用 Google 登入）：猜一次等於每一組代碼都猜了一次，所以每一組都先記一次再比對。
 *  回傳還沒記滿 CODE_MAX 次的；登入成功的那一次用 uncountCodes 扣回來，才不會用到別人的次數。 */
async function countCodes(db: D1Database, salts: string[]): Promise<string[]> {
  const r = await db.prepare(`INSERT INTO kv (k, v, exp) SELECT 'open:' || value, '1', ?2 FROM json_each(?1) WHERE true
    ON CONFLICT (k) DO UPDATE SET v = CAST(CAST(v AS INTEGER) + 1 AS TEXT) RETURNING k, v`).bind(JSON.stringify(salts), Date.now() + CODE_MS).all<{ k: string; v: string }>();
  return r.results.filter(x => Number(x.v) <= CODE_MAX).map(x => x.k.slice(5));
}
const uncountCodes = (db: D1Database, salts: string[]) => db.prepare("UPDATE kv SET v = CAST(CAST(v AS INTEGER) - 1 AS TEXT) WHERE k IN (SELECT 'open:' || value FROM json_each(?))").bind(JSON.stringify(salts)).run();

/** 執行一次：讀 D1 → 跑後端程式 → 寫回 D1。存檔時發現資料被別人改過會丟 STALE。 */
async function runOnce(q: Query, fn: string, env: Env, ctx: ExecutionContext, h: Headers_, use: Use, ip: string, origin: string): Promise<Response> {
  let book!: Book, gas!: Gas, args: any[] = [];
  const first = q.params != null ? (Array.isArray(q.params) ? q.params[0] : q.params) : (q.args || [])[0], key = first && typeof first === 'object' ? first.id : first;
  const undo = key && (fn === 'undoInfo' || fn === 'undoChange') ? { id: key } : key && fn === 'recordChanges' ? { rec: key } : null;
  const open = async (withRec: boolean, big: number[]) => {
    book = await new Book(env.DB).load(fn === 'getLog' ? ['修改紀錄'] : [], withRec, undo);
    gas = makeGas(book.globals(env));
    use.fail = gas.fail;
    const items = fn === 'approveMany' && (gas.argsOf(fn, q)[0] || {}).items;                 // 一次用到很多份內容的，要先一起讀，補讀的次數才夠
    const want = (BIG_FNS.has(fn) ? book.guess(gas.argsOf(fn, q), gas) : fn === 'reviewQueue' ? book.waiting() : Array.isArray(items) ? book.waiting(items.map(x => String(x && x.id))) : []).concat(big);
    if (want.length) await book.loadBig(want);
  };
  // 執行後端程式。用到沒先載入的資料就補讀、從頭再跑一次：這時還沒有寫進資料庫，不會重複存檔。
  const run = async (work: () => any) => {
    const big: number[] = [];
    for (let i = 0; i < 6; i++) {
      let res, fail = null;
      try { res = work(); } catch (e) { fail = e; }
      const miss = book.missing();
      if (!miss) { if (fail) throw fail; return res; }
      big.push(...miss.big);
      await open(true, big);
    }
    throw new Error('busy');
  };
  await open(!NO_REC.has(fn), []);
  if (!book.sheets.get('員工')!.exists()) return passThrough(env, ctx, q, h);
  const google = fn === 'googleLogin';
  if (!google) args = gas.argsOf(fn, q);
  let res: any, err: any = null, viaGas = false;
  // 比對代碼或密碼之前先記一次；needCode＝會用到代碼
  const countId = async (id: string, needCode: boolean) => {
    const code = needCode ? (gas.acctOf_(id) || {}).codeHash : '';
    if (!await countTry(env.DB, 'try:' + id, TRY_MAX)) throw new Error('locked');
    if (code && !await countTry(env.DB, 'code:' + code.split('|')[0], CODE_MAX, CODE_MS)) throw new Error('expired_code');
  };
  if (google) {
    const p = q.params || {}, code = /^\d{4}$/.test(p.code) ? String(p.code) : '';
    args[0] = code ? cleanId(p.id) : '';
    if (!use.google) {                                            // 因 STALE 重做時不用再驗一次，也不重複計次
      await checkIp(env.DB, 'tryip:' + ip);
      const user = await googleUser(p, env.GOOGLE_CLIENT_ID);
      const used = await env.DB.prepare('SELECT 1 AS x FROM kv WHERE k = ? AND exp > ?').bind('gnonce:' + user.nonceHash, Date.now()).first();
      if (used) throw new Error('google_failed');
      if (args[0]) { use.counted = true; await countId(args[0], true); }
      else if (code) { use.salts = gas.codeSalts(); use.live = await countCodes(env.DB, use.salts); }
      use.google = user;
    }
    try { res = await run(() => gas.googleLogin(use.google!, code, args[0], use.live)); } catch (e) { err = e; }      // 沒成功也要往下把修改紀錄寫回
  } else if (gas.isPublic(fn)) {
    args[0] = cleanId(args[0]);
    if (!use.counted) {                                           // 因 STALE 重做時不重複計次
      use.counted = true;
      await checkIp(env.DB, 'tryip:' + ip);
      await countId(args[0], fn === 'firstLogin');
    }
    // 登入失敗也要往下寫回：代碼錯誤次數、作廢、修改紀錄都在這裡面
    try { res = await run(() => gas.callPublic(fn, args)); } catch (e) { err = e; }
  } else if (GAS_FNS.has(fn) || (fn === 'saveFormConfig' && args[0] && args[0].tpl)) {
    viaGas = true;
    const s = await run(() => gas.authorize(q.tok, fn));
    // 呼叫 GAS 前先把還沒抄回試算表的 D1 變更抄完（例如剛存的內容），不然會輸出舊的，或把剛改的設定蓋回去
    const id = String(args[0]), form = (p: Pend) => p.grid.includes('表單清單');
    await afterCommit(env, env.DB, NO_CHANGE(), [], ({ exportRecord: p => form(p) || p.rec.includes(id), exportMonth: p => form(p) || p.rec.length || p.del.length,
      connectWorker: () => true } as Record<string, (p: Pend) => unknown>)[fn] || ((p: Pend) => p.grid.length));       // connectWorker 會用試算表整份蓋掉 D1：一筆都不能漏
    const setBefore = fn === 'getSettings' ? JSON.stringify(await gridOf(env.DB, '設定')) : null;
    const grids = async () => Object.fromEntries(await Promise.all(['設定', '表單清單', '指派'].map(async n => [n, await gridOf(env.DB, n)])));
    const was = fn === 'saveSettings' || fn === 'uploadTemplate' || fn === 'saveFormConfig' ? await grids() : null;
    const x = await callGas(env, { fn: '_call', user: s.id, name: fn, args });
    if (x.ops && x.ops.length) {
      // 操作紀錄等別的都寫好再寫：Google 端是舊版時，要比對前後才補得出還原資料
      const isLog = (o: Op) => !!was && o.t === 'append' && o.sheet === '修改紀錄';
      let log = x.ops.filter(isLog);
      x.ops = x.ops.filter((o: Op) => !isLog(o));
      if (setBefore != null && JSON.stringify(await gridOf(env.DB, '設定')) !== setBefore) x.ops = x.ops.filter((o: Op) => o.sheet !== '設定');
      if (x.ops.length) book.again = await applyFromGas(env.DB, x.ops, args[0], fn);
      if (log.length) {
        try { log = gas.fillUndo(fn, args[0], was, await grids(), log); } catch (e) { console.log('undo failed', errMsg(e)); }
        await applyOps(env.DB, log);
      }
    }
    res = x.res;
  } else res = await run(() => gas.api(q.tok, fn, args));
  if (!err && OLD_FNS.has(fn)) res = await oldList(env, fn, res, origin, gas.oldPeriod);
  if (!err && res && res.canFolder) res.folder = await folderUrl(env, fn === 'openForm' ? res.form.no : res.no);
  if (!err && fn === 'boot') res.features.old = !!res.perms['records.old'] && await hasOld(env);

  let ch = NO_CHANGE();
  // Google 端已經執行完的不能重做；這裡最多只差補欄位標題，下次呼叫會再補。
  // 登入成功只差「最後登入」時間：同一個帳號同時登入時不用重做，也不能因此登不進去
  try { ch = await book.commit(); } catch (e) { if (!(isStale(e) && (viaGas || ((fn === 'login' || google) && !err && !book.changedBeyond('員工', '最後登入'))))) throw e; }
  if (!ch.pend) { book.again.rec.forEach(k => ch.recKeys.add(k)); book.again.grid.forEach(n => ch.grid.add(n)); }      // 上面沒寫成時也要再抄
  if (ch.grid.size || ch.recKeys.size || ch.recDel.length || Object.keys(ch.append).length || book.mails.length) ctx.waitUntil(afterCommit(env, env.DB, ch, book.mails));
  if (err) { await countTry(env.DB, 'tryip:' + ip, TRY_MAX_IP); throw err; }
  // 同一張 Google 權杖只能登入一次：用過的記到它到期為止，被別人撿到也不能再拿來登入
  if (google && use.google && use.google.nonceHash) {
    const now = Date.now(), exp = Math.max(now + 60000, use.google.exp || now + 3600000);
    const claim = await env.DB.prepare(`INSERT INTO kv (k, v, exp) VALUES (?1, '1', ?2) ON CONFLICT (k) DO UPDATE SET
      v = CASE WHEN exp <= ?3 THEN '1' ELSE '2' END,
      exp = CASE WHEN exp <= ?3 THEN ?2 ELSE exp END RETURNING v`).bind('gnonce:' + use.google.nonceHash, exp, now).first<{ v: string }>();
    if (!claim || claim.v !== '1') throw new Error('google_failed');
  }
  // 用 Google 登入時，填的帳號不一定是登入的那一個：不能拿來清掉別人的次數
  if (use.counted && res.id === args[0]) await clearTry(env.DB, args[0]);
  if (use.salts) await uncountCodes(env.DB, use.salts);
  // 重設密碼或發新代碼後，本人可以馬上登入，不用等 10 分鐘
  if (fn === 'issueFirstCode' || fn === 'resetToFirstLogin') await clearTry(env.DB, res.id);
  else if (fn === 'saveAccount' && args[0] && args[0].pw) await clearTry(env.DB, cleanId(args[0].id));
  return json({ res }, h);
}
/**
 * 沒預料到的錯誤：畫面只說「伺服器發生錯誤」，真正的原因記在 kv 的 err:<時間>，留 14 天（到期由排程清掉）。
 * 同一分鐘只留最後一筆，不會被大量寫入。查：SELECT k, v FROM kv WHERE k LIKE 'err:%' ORDER BY k DESC
 */
function keepErr(db: D1Database, fn: string, e: unknown): Promise<unknown> {
  const now = Date.now(), v = fn.replace(/\W/g, '').slice(0, 40) + ' ' + errMsg(e).slice(0, 300);
  console.log('server_error', v);
  return db.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, ?)').bind('err:' + new Date(now).toISOString().slice(0, 16), v, now + 14 * 86400e3).run().catch(() => {});
}
async function handleApi(req: Request, env: Env, ctx: ExecutionContext, h: Headers_): Promise<Response> {
  if (!originOk(env, req)) return json({ err: 'forbidden', code: 'forbidden', msg: '不允許的來源。', detail: null }, h, 403);
  let q: Query | null;
  try { q = JSON.parse(await req.text()); } catch (e) { q = null; }
  if (!q || typeof q !== 'object') return json({ err: 'bad_request', code: 'bad_request', msg: '送出的資料格式不正確，請重新整理再試一次。', detail: null }, h, 400);
  const fn = String(q.fn || ''), t0 = Date.now();
  // 還沒載入後端程式就失敗（例如 D1 連不上）時用這個
  const use: Use = { fail: () => ({ err: 'server_error', code: 'server_error', msg: '伺服器發生錯誤，請再試一次；還是不行請聯絡系統管理員。', detail: null }) };
  for (let i = 1; ; i++) {
    try {
      const r = await runOnce(q, fn, env, ctx, h, use, req.headers.get('CF-Connecting-IP') || '', new URL(req.url).origin);
      r.headers.set('Server-Timing', 'app;dur=' + (Date.now() - t0));
      return r;
    } catch (e) {
      if (isStale(e) && i < TRIES) continue;
      const out = use.fail(isStale(e) ? new Error('busy') : e);
      if (out.code === 'server_error') ctx.waitUntil(keepErr(env.DB, fn, e));
      return json(out, h);
    }
  }
}
async function handleSync(req: Request, env: Env, h: Headers_): Promise<Response> {
  let q: Query;
  try { q = JSON.parse(await req.text()); } catch (e) { return json({ err: 'bad_request' }, h, 400); }
  if (!keyOk(env, q.key)) return json({ err: 'bad_key' }, h, 403);
  try {
    if (q.ops) {
      const kept = await keepPerms(env.DB, q.ops);
      await applyOps(env.DB, q.ops);
      if (kept) await env.DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?)').bind('pend:' + crypto.randomUUID(), JSON.stringify({ at: 0, grid: ['設定'], rec: [], del: [] })).run();
    }
    const c = await env.DB.prepare('SELECT sheet, COUNT(*) AS n FROM rows GROUP BY sheet').all<{ sheet: string; n: number }>();
    return json({ ok: true, rows: Object.fromEntries(c.results.map(x => [x.sheet, x.n])) }, h);
  } catch (e) { return json({ err: errMsg(e) }, h, 500); }
}

export default {
  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(afterCommit(env, env.DB, NO_CHANGE(), [])
      .then(() => fileApproved(env, callGas, id => afterCommit(env, env.DB, NO_CHANGE(), [], p => p.grid.includes('表單清單') || p.rec.includes(id) || p.del.includes(id)))));
    ctx.waitUntil(env.DB.prepare('DELETE FROM kv WHERE exp <= ?').bind(Date.now()).run());
    // 最後一次掃描的結果記在 kv，沒動的時候查得到原因（只有時間和錯誤代碼，沒有檔名）
    ctx.waitUntil(oldScan(env, callGas).then(() => 'ok', errMsg).then(m => env.DB.prepare("INSERT OR REPLACE INTO kv (k, v) VALUES ('oldScan', ?)").bind(new Date().toISOString() + ' ' + String(m).slice(0, 160)).run()));
    const at = new Date(ev.scheduledTime || Date.now());
    if (at.getUTCHours() === 18 && at.getUTCMinutes() < 10) {        // 每天凌晨 2 點：還原資料只留 UNDO_DAYS 天
      ctx.waitUntil(pruneUndo(env.DB, new Date(at.getTime() - UNDO_DAYS * 86400e3 + 8 * 3600e3).toISOString().slice(0, 10)));
    }
  },
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const h = cors(env, req), url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      // 公開端點：只回傳必要資訊，不揭露人數、同步錯誤或金鑰設定狀態
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM rows WHERE sheet = '員工'").first<{ n: number }>().catch(() => null);
      // 登入畫面用哪一種：還沒登入就要知道
      const look = await env.DB.prepare("SELECT json_extract(v, '$[1]') AS v FROM rows WHERE sheet = '設定' AND r > 1 AND json_extract(v, '$[0]') = '登入畫面'").first<{ v: string }>().catch(() => null);
      return json({ ok: true, app: '例行表單系統 API', backend: c && c.n ? 'd1' : 'gas', login: (look && look.v) || '' }, h);
    }
    if (req.method === 'GET' && url.pathname === '/old') return oldFile(url, env, callGas);
    if (req.method !== 'POST') return json({ err: 'bad_request' }, h, 405);
    if (url.pathname === '/old') return oldAdd(req, env, callGas, (o: unknown, status?: number) => json(o, h, status));
    if (url.pathname === '/sync') return handleSync(req, env, h);
    if (url.pathname === '/') return handleApi(req, env, ctx, h);
    return json({ err: 'not_found' }, h, 404);
  }
};
