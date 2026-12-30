// 以前的紀錄：網站啟用前就填好的檔案。清單在 D1 的 old_files，內容在 Google 雲端硬碟（apps-script/Old.gs）。
// 看檔案要先登入、有「查看以前的紀錄」、看得到那張表單，才拿得到連結；連結幾分鐘就失效，沒有登入也不能自己組出來。
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const LINK_MS = 10 * 60000;
const MAX = 25 * 1024 * 1024;
// 直接在瀏覽器裡看的格式；其他的一律下載。網頁類（html、svg）不能直接開，裡面可以藏程式
const SHOW = /^(application\/pdf|image\/(jpeg|png|gif|webp))$/;

const sign = (env, id, exp) => createHmac('sha256', String(env.SYNC_KEY)).update('old|' + id + '|' + exp).digest('base64url');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const TYPE = /^[\w.+-]+\/[\w.+-]+$/;
const text = (msg, status) => new Response(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

export const OLD_FNS = new Set(['oldForms', 'oldFiles']);

/** 後端程式已經依權限挑出看得到的表單，這裡補上檔案。 */
export async function oldList(env, fn, res, origin) {
  if (fn === 'oldForms') {
    const n = (await env.DB.prepare('SELECT no, COUNT(*) AS n, MIN(year) AS a, MAX(year) AS b FROM old_files GROUP BY no').all()).results;
    const by = new Map(n.map(x => [x.no, x]));
    // 有「打開表單的雲端資料夾」的人，清單上就能直接打開每張表單的資料夾
    const dir = new Map(res.some(f => f.canFolder) ? (await env.DB.prepare('SELECT no, folder FROM old_folders').all()).results.map(x => [x.no, x.folder]) : []);
    return res.filter(f => by.has(f.no)).map(({ canFolder, ...f }) => ({ ...f, folder: driveUrl(dir.get(f.no)), n: by.get(f.no).n, from: by.get(f.no).a, to: by.get(f.no).b }));
  }
  const exp = Date.now() + LINK_MS;
  const list = (await env.DB.prepare('SELECT id, name, dir, year, date, size FROM old_files WHERE no = ? ORDER BY year DESC').bind(res.no).all()).results;
  return { ...res, files: list.map(({ id, ...x }) => ({ ...x, url: `${origin}/old?id=${id}&exp=${exp}&sig=${sign(env, id, exp)}` })) };
}
/** 有沒有放進任何舊檔案；沒有就不顯示這個功能。 */
export const hasOld = env => env.DB.prepare('SELECT 1 AS x FROM old_files LIMIT 1').first().then(x => !!x, () => false);

const driveUrl = id => (id ? 'https://drive.google.com/drive/folders/' + id : '');
/** 一張表單的雲端資料夾；還沒建好是空字串。能不能打開看 Google 那邊有沒有分享給這個人。 */
export async function folderUrl(env, no) {
  const x = await env.DB.prepare('SELECT folder FROM old_folders WHERE no = ?').bind(no).first();
  return driveUrl(x && x.folder);
}
/** 最外層的「以前的紀錄」資料夾，裡面是每張表單的資料夾；掃描時記在 kv。 */
export const rootUrl = env => env.DB.prepare("SELECT v FROM kv WHERE k = 'oldRoot'").first().then(x => driveUrl(x && x.v));

/** GET /old：點了連結，從雲端硬碟拿內容。 */
export async function oldFile(url, env, callGas) {
  const id = url.searchParams.get('id') || '', exp = url.searchParams.get('exp') || '', sig = url.searchParams.get('sig') || '';
  if (!env.SYNC_KEY || !same(sig, sign(env, id, exp))) return text('連結不正確，請回到網站再點一次。', 403);
  if (Date.now() > Number(exp)) return text('連結已經過期，請回到網站再點一次。', 403);
  const f = await env.DB.prepare('SELECT name, type, file FROM old_files WHERE id = ?').bind(id).first();
  if (!f) return text('找不到這個檔案，可能已經移除。', 404);
  let body;
  try { body = Buffer.from((await callGas(env, { fn: '_oldGet', id: f.file })).b64, 'base64'); } catch (e) {
    console.log('old file failed', String((e && e.message) || e).slice(0, 80));
    return text('現在打不開這個檔案，請稍後再試一次。', 502);
  }
  return new Response(body, { headers: {
    'Content-Type': f.type,
    'Content-Disposition': `${SHOW.test(f.type) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex'
  } });
}

/** POST /old：搬檔案的程式一次送一個。內容是 base64，其他資料放在 X-Meta。
 *  用搬檔專用的臨時鑰匙（kv 的 oldkey，存雜湊、有到期日），只能新增檔案，不能看也不能刪。 */
export async function oldAdd(req, env, callGas, json) {
  const key = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const k = await env.DB.prepare("SELECT v FROM kv WHERE k = 'oldkey' AND exp > ?").bind(Date.now()).first();
  if (!k || !same(k.v, createHash('sha256').update(key).digest('hex'))) return json({ err: 'bad_key' }, 403);
  let m;
  try { m = JSON.parse(decodeURIComponent(req.headers.get('X-Meta') || '')); } catch (e) { return json({ err: 'bad_request' }, 400); }
  const ok = m && /^[0-9a-f]{64}$/.test(m.id) && /^\d+$/.test(m.no) && ['name', 'dir', 'date', 'type'].every(x => typeof m[x] === 'string' && m[x].length <= 300) && m.name &&
    /^\d{4}-\d\d-\d\d$/.test(m.date) && Number.isInteger(m.year) && Number.isInteger(m.size) && m.size > 0 && TYPE.test(m.type);
  if (!ok) return json({ err: 'bad_request' }, 400);
  if (m.size > MAX) return json({ err: 'too_big' }, 400);
  if (await env.DB.prepare('SELECT 1 AS x FROM old_files WHERE id = ?').bind(m.id).first()) return json({ ok: true, had: true });
  const b64 = await req.text();
  if (Buffer.byteLength(b64, 'base64') !== m.size) return json({ err: 'bad_request' }, 400);
  try {
    const { file } = await callGas(env, { fn: '_oldPut', id: m.id, no: m.no, name: m.name, type: m.type, b64 });
    await env.DB.prepare('INSERT OR IGNORE INTO old_files (id, no, name, dir, year, date, size, type, file) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(m.id, m.no, m.name, m.dir, m.year, m.date, m.size, m.type, file).run();
  } catch (e) { return json({ err: String((e && e.message) || e).slice(0, 80) }, 502); }
  return json({ ok: true });
}

/** 每 10 分鐘：直接放進雲端硬碟表單資料夾的檔案列進清單，搬到別張表單的、丟到垃圾桶的跟著改；順便記下每張表單的資料夾。 */
export async function oldScan(env, callGas) {
  const list = (await env.DB.prepare('SELECT file, no FROM old_files').all()).results;
  const x = await callGas(env, { fn: '_oldScan', known: Object.fromEntries(list.map(f => [f.file, f.no])) });
  const files = x.files.filter(f => TYPE.test(f.type)).map(f => ({ ...f, name: f.name.slice(0, 300) }));
  const run = (sql, v) => env.DB.prepare(sql).bind(JSON.stringify(v));
  const todo = [run('INSERT INTO old_folders (no, folder) SELECT key, value FROM json_each(?) WHERE true ON CONFLICT (no) DO UPDATE SET folder = excluded.folder WHERE folder <> excluded.folder', x.folders)];
  if (x.gone.length) todo.push(run('DELETE FROM old_files WHERE file IN (SELECT value FROM json_each(?))', x.gone));
  for (const [file, no] of x.moved) todo.push(env.DB.prepare('UPDATE old_files SET no = ? WHERE file = ?').bind(no, file));
  if (files.length) todo.push(run(`INSERT OR IGNORE INTO old_files (id, no, name, dir, year, date, size, type, file)
    SELECT value->>'id', value->>'no', value->>'name', '直接放進雲端資料夾', value->>'year', value->>'date', value->>'size', value->>'type', value->>'file' FROM json_each(?)`, files));
  if (x.root) todo.push(env.DB.prepare("INSERT INTO kv (k, v) VALUES ('oldRoot', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v WHERE v <> excluded.v").bind(x.root));
  await env.DB.batch(todo);
}
