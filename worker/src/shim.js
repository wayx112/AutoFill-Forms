// 在 Cloudflare Workers 上模擬 Apps Script 用到的 Google 服務，讓 apps-script/*.gs 原封不動地執行。
// 試算表＝D1 的 rows 表（每列一筆），指令碼屬性＝kv 表。一次呼叫：先把需要的工作表全部讀進記憶體，
// 程式照常讀寫，最後把改過的列一次寫回 D1（commit），並整理出要抄回 Google 試算表的內容（mirrorOps）。
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';

export const FULL = ['員工', '表單清單', '指派', '設定', '系統職位'];
export const REC = '填寫紀錄';
// 新的欄位只能加在後面：D1 的 big 照這個順序存
export const BIG = ['內容', '內容2', '內容3', '內容4', '退回時內容', '退回時內容2', '退回時內容3', '退回時內容4'];
export const APPEND = ['修改紀錄', '提醒紀錄', '日曆事件'];
const enc = v => (v instanceof Date ? { $d: v.getTime() } : v === undefined ? '' : v);
const dec = v => (v && typeof v === 'object' && '$d' in v ? new Date(v.$d) : v == null ? '' : v);
const norm = h => String(h).replace(/\s+/g, '');
/** BIG 每一欄在標題列的位置，順序固定（缺的是 -1，不能略過：略過的話後面的內容會錯位到別欄）。全部都沒有時是 []。 */
const bigAt = head => { const at = BIG.map(b => head.indexOf(b)); return at.some(i => i >= 0) ? at : []; };

/** 讀取之後資料被別的呼叫改過：這次全部不寫，由 index.js 用最新資料重做一次。 */
export const STALE = 'stale_write';

class Row {
  constructor(orig, vals, raw) { this.orig = orig; this.vals = vals; this.raw = raw; this.dirty = false; this.bigDirty = false; }
}

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr: nr || 1, nc: nc || 1 }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.get(this.r + i, this.c + j)); out.push(row); }
    return out;
  }
  getValue() { return this.sh.get(this.r, this.c); }
  setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
  setValue(x) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, x); return this; }
  clearContent() { return this.setValue(''); }
  setNumberFormat() { return this; }
  setNumberFormats() { return this; }
  setFontWeight() { return this; }
  getRow() { return this.r; }
  getColumn() { return this.c; }
}

export class Sheet {
  constructor(name) { this.name = name; this.rows = []; this.deleted = []; this.extraCols = 0; this.loaded = 0; }
  bigIdx() {
    if (this.name !== REC || !this.rows[0]) return [];
    return bigAt(this.rows[0].vals.map(norm));
  }
  getName() { return this.name; }
  get(r, c) { const row = this.rows[r - 1]; const v = row ? row.vals[c - 1] : ''; return v == null ? '' : v; }
  set(r, c, v) {
    while (this.rows.length < r) this.rows.push(new Row(null, []));
    const row = this.rows[r - 1];
    while (row.vals.length < c) row.vals.push('');
    row.vals[c - 1] = typeof v === 'string' && v[0] === "'" ? v.slice(1) : v;
    row.dirty = true;
    if (this.bigIdx().indexOf(c - 1) >= 0) row.bigDirty = true;
  }
  getLastRow() { for (let i = this.rows.length; i > 0; i--) if (this.rows[i - 1].vals.some(x => x !== '' && x != null)) return i; return 0; }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => { for (let j = r.vals.length; j > 0; j--) if (r.vals[j - 1] !== '' && r.vals[j - 1] != null) return j; return 0; })); }
  getMaxColumns() { return Math.max(26, this.getLastColumn()) + this.extraCols; }
  getMaxRows() { return Math.max(1000, this.rows.length); }
  insertColumnsAfter(a, n) { this.extraCols += n; }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(v) { this.getRange(this.getLastRow() + 1, 1, 1, v.length).setValues([v]); return this; }
  deleteRow(r) {
    const row = this.rows[r - 1];
    if (!row) return;
    if (row.orig) this.deleted.push({ orig: row.orig, raw: row.raw, key: String(row.vals[0] == null ? '' : row.vals[0]) });
    this.rows.splice(r - 1, 1);
  }
  setFrozenRows() {}
  exists() { return this.rows.length > 0; }
}

/** 一次呼叫用到的資料。 */
export class Book {
  constructor(db) { this.db = db; this.sheets = new Map(); this.kv = new Map(); this.kvSet = new Map(); this.mails = []; this.created = new Set(); }
  async load(fullExtra) {
    const db = this.db, full = FULL.concat([REC], fullExtra || []);
    const heads = APPEND.filter(n => full.indexOf(n) < 0);
    const q = (a) => a.map(() => '?').join(',');
    const [rs, hs, kv] = await db.batch([
      db.prepare(`SELECT sheet, r, v FROM rows WHERE sheet IN (${q(full)}) ORDER BY sheet, r`).bind(...full),
      db.prepare(`SELECT sheet, r, v FROM rows WHERE sheet IN (${q(heads)}) AND r = 1`).bind(...heads),
      db.prepare('SELECT k, v FROM kv WHERE exp IS NULL')      // 有到期時間的是登入次數，這裡用不到
    ]);
    full.concat(heads).forEach(n => this.sheets.set(n, new Sheet(n)));
    rs.results.concat(hs.results).forEach(x => {
      const sh = this.sheets.get(x.sheet);
      while (sh.rows.length < x.r - 1) sh.rows.push(new Row(null, []));       // 中間空列
      sh.rows[x.r - 1] = new Row(x.r, JSON.parse(x.v).map(dec), x.v);
      sh.loaded = Math.max(sh.loaded, x.r);
    });
    kv.results.forEach(x => this.kv.set(x.k, x.v));
    // 舊版會把標題列的「內容」欄名清掉，內容本身還在 big：先補回欄名，不然讀出來是空白
    const rec = this.sheets.get(REC);
    if (rec.rows[0] && !rec.bigIdx().slice(0, 4).some(i => i >= 0)) {
      rec.repaired = true;
      const at = rec.bigIdx();
      BIG.forEach((b, i) => { if (!(at[i] >= 0)) rec.set(1, rec.getLastColumn() + 1, b); });
    }
    return this;
  }
  /** 填寫紀錄的內容欄：只讀這些表單的。 */
  async loadBig(nos) {
    nos = [...new Set(nos.filter(Boolean).map(String))];
    if (!nos.length) return;
    const sh = this.sheets.get(REC), idx = sh.bigIdx();
    if (!idx.length) return;
    const res = await this.db.prepare(`SELECT r, big FROM rows WHERE sheet = ? AND k2 IN (${nos.map(() => '?').join(',')})`).bind(REC, ...nos).all();
    res.results.forEach(x => {
      const row = sh.rows[x.r - 1];
      if (!row || row.orig !== x.r || !x.big) return;
      row.rawBig = x.big;
      JSON.parse(x.big).forEach((v, i) => { if (idx[i] >= 0) { while (row.vals.length <= idx[i]) row.vals.push(''); row.vals[idx[i]] = dec(v); } });
    });
  }
  /** 從參數猜這次呼叫跟哪些表單有關（紀錄ID、表單序號，或網址用的 12 碼代號，代號由 aliasToNo 換回序號）。 */
  formNosIn(args, aliasToNo) {
    const rec = this.sheets.get(REC), forms = this.sheets.get('表單清單');
    const recHead = rec.rows[0] ? rec.rows[0].vals.map(norm) : [], noCol = recHead.indexOf('表單序號');
    const ids = new Map(rec.rows.slice(1).map(r => [String(r.vals[0]), String(r.vals[noCol])]));
    const fnos = new Set(forms.rows.slice(1).map(r => String(r.vals[0])));
    const out = [];
    const see = v => { if (v == null || typeof v === 'object') return; v = String(v); if (ids.has(v)) out.push(ids.get(v)); else if (fnos.has(v)) out.push(v); else if (aliasToNo && /^[\w-]{12}$/.test(v)) out.push(aliasToNo(v)); };
    (args || []).forEach(a => { if (a && typeof a === 'object') { see(a.id); see(a.no); } else see(a); });
    return out;
  }

  // ---------- Google 服務 ----------
  globals(env) {
    const book = this;
    const gasOnly = name => new Proxy({}, { get: () => () => { throw new Error('gas_only:' + name); } });
    const ss = {
      getSheetByName: n => { const s = book.sheets.get(n); return s && s.exists() ? s : (book.created.has(n) ? s : null); },
      insertSheet: n => { let s = book.sheets.get(n); if (!s) { s = new Sheet(n); book.sheets.set(n, s); } book.created.add(n); return s; },
      getId: () => 'D1'
    };
    const props = {
      getProperty: k => (book.kvSet.has(k) ? book.kvSet.get(k) : book.kv.has(k) ? book.kv.get(k) : null),
      setProperty: (k, v) => { book.kvSet.set(k, String(v)); return props; },
      deleteProperty: k => { book.kvSet.set(k, null); return props; }
    };
    // 快取在這裡不需要：資料已在記憶體，登入錯誤次數由 index.js 的 countTry 記在 D1
    const cache = { get: () => null, put: () => {}, remove: () => {}, getAll: () => ({}), putAll: () => {}, removeAll: () => {} };
    const pad = n => String(n).padStart(2, '0');
    const bytes = b => (typeof b === 'string' ? Buffer.from(b, 'utf8') : Buffer.from(b.map(x => (x + 256) % 256)));
    const signed = buf => Array.from(buf).map(x => (x > 127 ? x - 256 : x));
    return {
      SpreadsheetApp: { getActiveSpreadsheet: () => ss },
      PropertiesService: { getScriptProperties: () => props },
      CacheService: { getScriptCache: () => cache },
      LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
      Session: { getScriptTimeZone: () => 'Asia/Taipei' },
      Utilities: {
        getUuid: () => randomUUID(),
        formatDate: (d, tz, f) => {                                      // 台灣沒有夏令時間：固定 +8
          const t = new Date(d.getTime() + 8 * 3600e3);
          return f.replace('yyyy', t.getUTCFullYear()).replace('MM', pad(t.getUTCMonth() + 1)).replace('dd', pad(t.getUTCDate()))
            .replace('HH', pad(t.getUTCHours())).replace('mm', pad(t.getUTCMinutes())).replace('ss', pad(t.getUTCSeconds()));
        },
        DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
        computeDigest: (alg, s) => signed(createHash('sha256').update(String(s), 'utf8').digest()),
        computeHmacSha256Signature: (s, k) => signed(createHmac('sha256', k).update(s).digest()),
        base64Encode: b => bytes(b).toString('base64'),
        base64EncodeWebSafe: b => bytes(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
        base64Decode: s => signed(Buffer.from(s, 'base64')),
        newBlob: () => { throw new Error('gas_only:Blob'); }
      },
      MailApp: { sendEmail: o => { book.mails.push(o); }, getRemainingDailyQuota: () => -1 },
      ScriptApp: { getService: () => ({ getUrl: () => env.APP_URL || '' }), getProjectTriggers: () => [], getOAuthToken: () => { throw new Error('gas_only'); } },
      Logger: { log: () => {} },
      DriveApp: gasOnly('DriveApp'), DocumentApp: gasOnly('DocumentApp'), CalendarApp: gasOnly('CalendarApp'), Calendar: gasOnly('Calendar'),
      MimeType: { GOOGLE_DOCS: 'application/vnd.google-apps.document', GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet', PDF: 'application/pdf' },
      UrlFetchApp: gasOnly('UrlFetchApp'), HtmlService: gasOnly('HtmlService'), ContentService: gasOnly('ContentService')
    };
  }

  // ---------- 寫回 D1 ----------
  rowSql(sh, row) {
    const idx = sh.bigIdx(), v = row.vals.map(enc);
    // 標題列不拆：「內容」這幾個欄名清掉的話，下次就認不出內容欄，讀出來會是空白
    if (sh.name !== REC || !idx.length || row === sh.rows[0]) return { v: JSON.stringify(v), big: null, k2: null };
    const head = sh.rows[0].vals.map(norm), noCol = head.indexOf('表單序號');
    const big = idx.map(i => (i < 0 || v[i] == null ? '' : v[i]));
    idx.forEach(i => { if (i >= 0 && i < v.length) v[i] = null; });
    return { v: JSON.stringify(v), big: JSON.stringify(big), k2: noCol >= 0 ? String(row.vals[noCol] == null ? '' : row.vals[noCol]) : null };
  }
  /**
   * 寫入前的檢查，和寫入放在同一個 batch（D1 的 batch 是一筆交易，其中一句失敗就全部不寫）。
   * D1 沒有 LockService 那種鎖，所以用比對代替：要改或刪的列必須和讀進來時一樣、要新增列的表不能多出別的列。
   * 不符合時故意違反 kv.v 的 NOT NULL，讓整批取消。
   */
  guards() {
    const db = this.db, old = [], max = [];
    for (const sh of this.sheets.values()) {
      if (APPEND.indexOf(sh.name) >= 0) continue;                 // 只附加的紀錄表：同時寫也不會互蓋
      sh.deleted.forEach(d => old.push([sh.name, d.orig, d.raw]));
      let added = false;
      sh.rows.forEach(row => {
        if (!row.dirty) return;
        if (row.orig) old.push([sh.name, row.orig, row.raw, row.rawBig || null]); else added = true;
      });
      if (added) max.push([sh.name, sh.loaded]);
    }
    const stop = "INSERT INTO kv (k, v) SELECT '_guard', NULL WHERE EXISTS (SELECT 1 FROM json_each(?) j WHERE ";
    const at = i => `json_extract(j.value, '$[${i}]')`, st = [];
    if (old.length) st.push(db.prepare(`${stop} NOT EXISTS (SELECT 1 FROM rows WHERE sheet = ${at(0)} AND r = ${at(1)} AND v = ${at(2)} AND (${at(3)} IS NULL OR big = ${at(3)})))`).bind(JSON.stringify(old)));
    if (max.length) st.push(db.prepare(`${stop} (SELECT COALESCE(MAX(r), 0) FROM rows WHERE sheet = ${at(0)}) <> ${at(1)})`).bind(JSON.stringify(max)));
    return st;
  }
  /** 把改過的列寫回 D1，回傳變動摘要（給 mirrorOps 用）。讀取後資料被別人改過時丟 STALE，什麼都不寫。 */
  async commit() {
    const db = this.db, st = [], ch = { grid: new Set(), recKeys: new Set(), recDel: [], append: {} };
    for (const sh of this.sheets.values()) {
      const isRec = sh.name === REC, isApp = APPEND.indexOf(sh.name) >= 0;
      sh.rows.forEach(row => {
        if (!row.dirty || !row.vals.some(x => x !== '' && x != null)) return;
        const x = this.rowSql(sh, row);
        if (row.orig) {
          if (isRec && row.orig > 1) {
            if (row.bigDirty) st.push(db.prepare('UPDATE rows SET v = ?, big = ?, k2 = ? WHERE sheet = ? AND r = ?').bind(x.v, x.big, x.k2, sh.name, row.orig));
            else st.push(db.prepare('UPDATE rows SET v = ?, k2 = ? WHERE sheet = ? AND r = ?').bind(x.v, x.k2, sh.name, row.orig));
          } else st.push(db.prepare('UPDATE rows SET v = ? WHERE sheet = ? AND r = ?').bind(x.v, sh.name, row.orig));
        }
        if (isRec && row !== sh.rows[0] && row.vals[0]) ch.recKeys.add(String(row.vals[0]));
        else if (isApp && row !== sh.rows[0]) { if (!row.orig) (ch.append[sh.name] = ch.append[sh.name] || []).push(row.vals.map(enc)); }
        else if (isRec && !sh.repaired) ch.recKeys.add('_head');     // 只是多了欄位：送標題就好，整張表晚到會蓋掉剛抄過去的新內容
        else ch.grid.add(sh.name);
      });
      sh.deleted.slice().sort((a, b) => b.orig - a.orig).forEach(d => {
        st.push(db.prepare('DELETE FROM rows WHERE sheet = ? AND r = ?').bind(sh.name, d.orig));
        st.push(db.prepare('UPDATE rows SET r = -(r - 1) WHERE sheet = ? AND r > ?').bind(sh.name, d.orig));
        st.push(db.prepare('UPDATE rows SET r = -r WHERE sheet = ? AND r < 0').bind(sh.name));
        if (isRec) ch.recDel.push(d.key); else if (!isApp) ch.grid.add(sh.name);
      });
      sh.rows.forEach(row => {                                   // 新增的列：接在 D1 目前最後一列之後（同時有人新增也不會互蓋）
        if (row.orig || !row.dirty || !row.vals.some(x => x !== '' && x != null)) return;
        const x = this.rowSql(sh, row);
        st.push(db.prepare('INSERT INTO rows (sheet, r, v, big, k2) SELECT ?, COALESCE(MAX(r), 0) + 1, ?, ?, ? FROM rows WHERE sheet = ?')
          .bind(sh.name, x.v, x.big, x.k2, sh.name));
      });
    }
    for (const [k, v] of this.kvSet) {
      if (v == null) st.push(db.prepare('DELETE FROM kv WHERE k = ?').bind(k));
      else st.push(db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').bind(k, v));
    }
    if (st.length) {
      try { await db.batch(this.guards().concat(st)); }
      catch (e) { throw /NOT NULL constraint failed: kv\.v/i.test(String((e && e.message) || e)) ? new Error(STALE) : e; }
    }
    return ch;
  }
}

// ---------- 與 Google 試算表交換的 ops（格式見 apps-script/Sync.gs） ----------
export async function gridOf(db, sheet) {
  const res = await db.prepare('SELECT r, v, big FROM rows WHERE sheet = ? ORDER BY r').bind(sheet).all();
  const grid = [];
  let idx = [];
  res.results.forEach(x => {
    const v = JSON.parse(x.v);
    if (x.r === 1 && sheet === REC) idx = bigAt(v.map(norm));
    if (x.big) JSON.parse(x.big).forEach((b, i) => { if (idx[i] >= 0) { while (v.length <= idx[i]) v.push(''); v[idx[i]] = b; } });
    while (grid.length < x.r - 1) grid.push([]);
    grid[x.r - 1] = v.map(y => (y == null ? '' : y));
  });
  return grid;
}
/** 網站上的修改 → 要抄回試算表的 ops。 */
export async function mirrorOps(db, ch) {
  const ops = [], ver = Date.now();
  for (const n of ch.grid) ops.push({ t: 'grid', sheet: n, ver, grid: await gridOf(db, n) });
  if (ch.recKeys.size || ch.recDel.length) {
    const head = await db.prepare('SELECT v FROM rows WHERE sheet = ? AND r = 1').bind(REC).first();
    const h = head ? JSON.parse(head.v) : [];
    const idx = bigAt(h.map(norm));
    const keys = [...ch.recKeys];
    const put = [];
    for (let i = 0; i < keys.length; i += 50) {
      const part = keys.slice(i, i + 50);
      const res = await db.prepare(`SELECT v, big FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') IN (${part.map(() => '?').join(',')})`).bind(REC, ...part).all();
      res.results.forEach(x => {
        const v = JSON.parse(x.v);
        if (x.big) JSON.parse(x.big).forEach((b, j) => { if (idx[j] >= 0) { while (v.length <= idx[j]) v.push(''); v[idx[j]] = b; } });
        put.push(v.map(y => (y == null ? '' : y)));
      });
    }
    ops.push({ t: 'rows', sheet: REC, head: h, put, del: ch.recDel });
  }
  // 紀錄裡有外面輸入的文字（例如登入失敗的帳號）：開頭像公式的加上 '，抄到試算表時才不會被執行
  const text = v => (typeof v === 'string' && /^['=+-]/.test(v) ? "'" + v : v);
  Object.keys(ch.append).forEach(n => ops.push({ t: 'append', sheet: n, rows: ch.append[n].map(r => r.map(text)) }));
  return ops;
}
function splitRow(sheet, v, idx, noCol) {
  if (sheet !== REC || !idx.length) return { v: JSON.stringify(v), big: null, k2: null };
  const big = idx.map(i => (i < 0 || v[i] == null ? '' : v[i]));
  const w = v.slice();
  idx.forEach(i => { if (i >= 0 && i < w.length) w[i] = null; });
  return { v: JSON.stringify(w), big: JSON.stringify(big), k2: noCol >= 0 ? String(v[noCol] == null ? '' : v[noCol]) : null };
}
/**
 * Google 端做完輸出、上傳後帶回來的變更。它送回整列，但這段時間 D1 可能已經有人存了更新的內容，
 * 所以填寫紀錄只收 Google 端會寫的「輸出檔」，而且只改輸出的那一筆（id）的那一格。
 */
export async function applyFromGas(db, ops, id) {
  await applyOps(db, ops.filter(op => op.sheet !== REC));
  for (const op of ops) {
    if (op.sheet !== REC) continue;
    // 試算表剛好補了標題欄時，送回來的是整張表
    const [names, put] = op.t === 'grid' ? [op.grid[0], op.grid.slice(1)] : [op.head, op.put];
    const from = (names || []).map(norm).indexOf('輸出檔');
    if (from < 0) continue;
    const head = await db.prepare('SELECT v FROM rows WHERE sheet = ? AND r = 1').bind(REC).first();
    const to = head ? JSON.parse(head.v).map(norm).indexOf('輸出檔') : -1;
    if (to < 0) continue;
    const st = (put || []).filter(row => row[from] && String(row[0]) === String(id)).map(row => db.prepare("UPDATE rows SET v = json_set(v, ?, ?) WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?")
      .bind('$[' + to + ']', String(row[from]), REC, String(row[0])));
    if (st.length) await db.batch(st);
  }
}
/** 試算表上的修改（或 Google 端執行的功能改到的內容）→ 寫進 D1。 */
export async function applyOps(db, ops) {
  for (const op of ops || []) {
    const sheet = String(op.sheet || '');
    if (!sheet && op.t !== 'kv') continue;
    if (op.t === 'grid') {
      const grid = (op.grid || []).filter((r, i) => i === 0 || (r || []).some(x => x !== '' && x != null));
      const head = (grid[0] || []).map(norm);
      const idx = bigAt(head), noCol = head.indexOf('表單序號');
      const st = [db.prepare('DELETE FROM rows WHERE sheet = ?').bind(sheet)];
      grid.forEach((row, i) => {
        const x = splitRow(sheet, row, i ? idx : [], noCol);
        st.push(db.prepare('INSERT INTO rows (sheet, r, v, big, k2) VALUES (?, ?, ?, ?, ?)').bind(sheet, i + 1, x.v, x.big, x.k2));
      });
      await db.batch(st);
    } else if (op.t === 'rows') {
      const src = (op.head || []).map(norm);
      const hrow = await db.prepare('SELECT v FROM rows WHERE sheet = ? AND r = 1').bind(sheet).first();
      let H = hrow ? JSON.parse(hrow.v).map(norm) : [];
      const add = src.filter(h => h && H.indexOf(h) < 0);
      if (!hrow) { H = src.slice(); await db.prepare('INSERT INTO rows (sheet, r, v) VALUES (?, 1, ?)').bind(sheet, JSON.stringify(H)).run(); }
      else if (add.length) { H = H.concat(add); await db.prepare('UPDATE rows SET v = ? WHERE sheet = ? AND r = 1').bind(JSON.stringify(H), sheet).run(); }
      const idx = bigAt(H), noCol = H.indexOf('表單序號');
      for (const row of op.put || []) {
        const at = await db.prepare("SELECT r, v, big FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?").bind(sheet, String(row[0])).first();
        const old = at ? JSON.parse(at.v) : [];
        if (at && at.big) JSON.parse(at.big).forEach((b, j) => { if (idx[j] >= 0) old[idx[j]] = b; });
        // 只覆蓋送來的欄位，其他欄保留 D1 原本的值
        const vals = H.map((h, k) => { const i = src.indexOf(h); return i < 0 ? (old[k] == null ? '' : old[k]) : row[i] == null ? '' : row[i]; });
        const x = splitRow(sheet, vals, idx, noCol);
        if (at) await db.prepare('UPDATE rows SET v = ?, big = ?, k2 = ? WHERE sheet = ? AND r = ?').bind(x.v, x.big, x.k2, sheet, at.r).run();
        else await db.prepare('INSERT INTO rows (sheet, r, v, big, k2) SELECT ?, COALESCE(MAX(r), 0) + 1, ?, ?, ? FROM rows WHERE sheet = ?').bind(sheet, x.v, x.big, x.k2, sheet).run();
      }
      for (const key of op.del || []) {
        const at = await db.prepare("SELECT r FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?").bind(sheet, String(key)).first();
        if (!at) continue;
        await db.batch([
          db.prepare('DELETE FROM rows WHERE sheet = ? AND r = ?').bind(sheet, at.r),
          db.prepare('UPDATE rows SET r = -(r - 1) WHERE sheet = ? AND r > ?').bind(sheet, at.r),
          db.prepare('UPDATE rows SET r = -r WHERE sheet = ? AND r < 0').bind(sheet)
        ]);
      }
    } else if (op.t === 'kv' && op.k === 'sessSecret' && op.v) {
      await db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').bind('sessSecret', String(op.v)).run();
    } else if (op.t === 'append') {
      const st = (op.rows || []).map(r => db.prepare('INSERT INTO rows (sheet, r, v) SELECT ?, COALESCE(MAX(r), 0) + 1, ? FROM rows WHERE sheet = ?').bind(sheet, JSON.stringify(r), sheet));
      if (st.length) await db.batch(st);
    }
  }
}
