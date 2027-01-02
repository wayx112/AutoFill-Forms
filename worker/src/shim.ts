// 在 Cloudflare Workers 上模擬 Apps Script 用到的 Google 服務，讓 apps-script/*.ts 原封不動地執行。
// 試算表＝D1 的 rows 表（每列一筆），指令碼屬性＝kv 表。一次呼叫：先把需要的工作表全部讀進記憶體，
// 程式照常讀寫，最後把改過的列一次寫回 D1（commit），並整理出要抄回 Google 試算表的內容（mirrorOps）。
import { createHash, createHmac, pbkdf2Sync, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import type { Gas } from './gas.js';
import type { Cell, Change, DbRow, Env, Grid, Op } from './types.ts';

export const FULL = ['員工', '表單清單', '指派', '設定', '系統職位'];
export const REC = '填寫紀錄';
// 新的欄位只能加在後面：D1 的 big 照這個順序存
export const BIG = ['內容', '內容2', '內容3', '內容4', '退回時內容', '退回時內容2', '退回時內容3', '退回時內容4'];
// 還原用的「修改前內容」（apps-script/Undo.ts）：只留在 D1，不抄到試算表。最後一欄（內容）放 big，k2＝紀錄ID
export const UNDO = '還原資料';
export const UNDO_HEAD = ['編號', '時間', '帳號', '姓名', '動作', '對象', '類型', '紀錄ID', '改了什麼', '還原自', '內容'];
/** 寫進 D1 的一列：v 是各欄，big 是很長的內容，k2 是另外拿來查的欄。 */
type SqlRow = { v: string; big: string | null; k2: string | null };
const undoSql = (v: Cell[]): SqlRow => ({ v: JSON.stringify(v.slice(0, -1)), big: v[v.length - 1], k2: String(v[7] == null ? '' : v[7]) });
export const APPEND = ['修改紀錄', '提醒紀錄', '日曆事件', UNDO];
const enc = (v: Cell): Cell => (v instanceof Date ? { $d: v.getTime() } : v === undefined ? '' : v);
const dec = (v: any): Cell => (v && typeof v === 'object' && '$d' in v ? new Date(v.$d) : v == null ? '' : v);
const norm = (h: unknown): string => String(h).replace(/\s+/g, '');
/** BIG 每一欄在標題列的位置，順序固定（缺的是 -1，不能略過：略過的話後面的內容會錯位到別欄）。全部都沒有時是 []。 */
const bigAt = (head: string[]): number[] => { const at = BIG.map(b => head.indexOf(b)); return at.some(i => i >= 0) ? at : []; };

/** 讀取之後資料被別的呼叫改過：這次全部不寫，由 index.ts 用最新資料重做一次。 */
export const STALE = 'stale_write';

/** D1 的一列 → 陣列。多數格子不用換，直接改原陣列，不另外複製。 */
const parseRow = (s: string): Cell[] => { const a = JSON.parse(s); for (let i = 0; i < a.length; i++) { const v = a[i]; if (v === null || typeof v === 'object') a[i] = dec(v); } return a; };

/** 讀到這次沒有先載入的資料。index.ts 會補讀後重跑一次，所以少載入只影響速度，不影響結果。 */
export class NeedMore extends Error { constructor() { super('need_more'); } }

// 網址代號（form|、period|）每次呼叫都要算好幾百個，同一個輸入結果永遠相同：記住算過的。登入簽章不記。
const HMAC_ = new Map<string, Buffer>();
function hmac(s: string, k: string): Buffer {
  const run = () => createHmac('sha256', k).update(s).digest();
  if (!/^(form|period)\|/.test(s)) return run();
  const id = k + '\n' + s;
  let v = HMAC_.get(id);
  if (!v) { if (HMAC_.size >= 20000) HMAC_.clear(); HMAC_.set(id, v = run()); }
  return v;
}

class Row {
  // noBig：D1 裡有內容欄，但這次還沒讀進來；bigSet：還沒讀就先寫了哪幾欄
  declare orig: number | null;
  declare vals: Cell[];
  declare raw?: string;
  declare rawBig: string | null;
  declare dirty: boolean;
  declare bigDirty: boolean;
  declare noBig: boolean;
  declare bigSet: Set<number> | null;
  constructor(orig: number | null, vals: Cell[], raw?: string) { this.orig = orig; this.vals = vals; this.raw = raw; this.rawBig = null; this.dirty = false; this.bigDirty = false; this.noBig = false; this.bigSet = null; }
}

class Range {
  declare sh: Sheet;
  declare r: number;
  declare c: number;
  declare nr: number;
  declare nc: number;
  constructor(sh: Sheet, r: number, c: number, nr?: number, nc?: number) { Object.assign(this, { sh, r, c, nr: nr || 1, nc: nc || 1 }); }
  getValues(): Grid {
    const { sh, r, c, nr, nc } = this, out: Grid = new Array(nr);
    sh.need(r + nr - 1);
    for (let i = 0; i < nr; i++) {
      const row = sh.rows[r - 1 + i], vals = row ? row.vals : [], o = new Array(nc);
      if (nr === 1 && row && row.noBig) sh.needBig(row, c, nc);          // 整張表一起讀的是列表，用不到內容，給空的就好
      for (let j = 0; j < nc; j++) { const v = vals[c - 1 + j]; o[j] = v == null ? '' : v; }
      out[i] = o;
    }
    return out;
  }
  getValue(): Cell { return this.sh.get(this.r, this.c); }
  setValues(v: Grid) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
  setValue(x: Cell) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, x); return this; }
  clearContent() { return this.setValue(''); }
  setNumberFormat() { return this; }
  setNumberFormats() { return this; }
  setFontWeight() { return this; }
  getRow() { return this.r; }
  getColumn() { return this.c; }
}

/** 這次缺了什麼要補讀：整張填寫紀錄，或哪幾列的內容。 */
type Miss = { rec: boolean; big: Set<number> };
export class Sheet {
  // partial：只載入了標題列；miss：缺資料時記下要補什麼（Book.miss）
  declare name: string;
  declare rows: Row[];
  declare deleted: { orig: number; raw?: string; rawBig: string | null; key: string }[];
  declare extraCols: number;
  declare extraRows: number;
  declare loaded: number;
  declare partial: boolean;
  declare miss: Miss | null;
  declare big_: number[] | null;
  declare repaired?: boolean;
  constructor(name: string) { this.name = name; this.rows = []; this.deleted = []; this.extraCols = 0; this.extraRows = 0; this.loaded = 0; this.partial = false; this.miss = null; this.big_ = null; }
  bigIdx(): number[] {
    if (this.name !== REC || !this.rows[0]) return [];
    if (!this.big_) this.big_ = bigAt(this.rows[0].vals.map(norm));      // 標題列改了才重算
    return this.big_;
  }
  getName() { return this.name; }
  /** 要用到第 r 列（不給＝整張表）。只載入標題列時，讀寫其他列要先補讀。 */
  need(r?: number) { if (this.partial && !(r! <= 1)) { this.miss!.rec = true; throw new NeedMore(); } }
  /** 要讀這一列的內容欄，但還沒載入。 */
  needBig(row: Row, c: number, nc: number) { if (this.bigIdx().some(i => i >= c - 1 && i < c - 1 + nc)) { this.miss!.big.add(row.orig!); throw new NeedMore(); } }
  get(r: number, c: number): Cell {
    this.need(r);
    const row = this.rows[r - 1];
    if (row && row.noBig) this.needBig(row, c, 1);
    const v = row ? row.vals[c - 1] : '';
    return v == null ? '' : v;
  }
  set(r: number, c: number, v: Cell) {
    this.need(r);
    while (this.rows.length < r) this.rows.push(new Row(null, []));
    const row = this.rows[r - 1];
    while (row.vals.length < c) row.vals.push('');
    row.vals[c - 1] = typeof v === 'string' && v[0] === "'" ? v.slice(1) : v;
    row.dirty = true;
    if (r === 1) { this.big_ = null; return; }                           // 標題列的「內容」只是欄名，不是內容
    if (this.bigIdx().indexOf(c - 1) < 0) return;
    row.bigDirty = true;
    if (row.noBig && (row.bigSet = row.bigSet || new Set()).add(c - 1).size === this.bigIdx().filter(i => i >= 0).length) row.noBig = false;     // 內容欄全部重寫了，不用再讀舊的
  }
  getLastRow() { this.need(); for (let i = this.rows.length; i > 0; i--) if (this.rows[i - 1].vals.some(x => x !== '' && x != null)) return i; return 0; }
  getLastColumn() {
    this.need();
    let w = 0;
    for (const r of this.rows) for (let j = r.vals.length; j > w; j--) if (r.vals[j - 1] !== '' && r.vals[j - 1] != null) { w = j; break; }
    return w;
  }
  getMaxColumns() { return Math.max(26, this.getLastColumn()) + this.extraCols; }
  getMaxRows() { return Math.max(1000, this.rows.length) + this.extraRows; }
  insertColumnsAfter(_a: number, n: number) { this.extraCols += n; }
  insertRowsAfter(_a: number, n: number) { this.extraRows += n; }
  getRange(r: number, c: number, nr?: number, nc?: number) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(v: Cell[]) { this.getRange(this.getLastRow() + 1, 1, 1, v.length).setValues([v]); return this; }
  deleteRow(r: number) {
    this.need();
    const row = this.rows[r - 1];
    if (!row) return;
    if (row.orig) this.deleted.push({ orig: row.orig, raw: row.raw, rawBig: row.rawBig, key: String(row.vals[0] == null ? '' : row.vals[0]) });
    this.rows.splice(r - 1, 1);
  }
  setFrozenRows() {}
  exists() { return this.rows.length > 0; }
}

/** 清掉太舊的還原資料。 */
export const pruneUndo = (db: D1Database, before: string) => db.prepare("DELETE FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[1]') < ?").bind(UNDO, before).run();

export const pendOf = (ch: Change): string => JSON.stringify({ at: Date.now(), grid: [...ch.grid], rec: [...ch.recKeys], del: ch.recDel });

/** 一次呼叫用到的資料。 */
export class Book {
  declare db: D1Database;
  declare sheets: Map<string, Sheet>;
  declare kv: Map<string, string>;
  declare kvSet: Map<string, string | null>;
  declare mails: any[];
  declare created: Set<string>;
  declare again: { rec: string[]; grid: string[] };
  declare miss: Miss;
  constructor(db: D1Database) { this.db = db; this.sheets = new Map(); this.kv = new Map(); this.kvSet = new Map(); this.mails = []; this.created = new Set(); this.again = { rec: [], grid: [] }; this.miss = { rec: false, big: new Set() }; }
  /** withRec＝false：填寫紀錄只讀標題列（用不到紀錄的功能，不必每次把全部紀錄讀一遍）。
   *  undo：要用到哪些還原資料，{id}＝這一筆（含內容）、{rec}＝這份紀錄最近的幾筆（不含內容）。 */
  async load(fullExtra?: string[], withRec = true, undo: { id?: unknown; rec?: unknown } | null = null): Promise<this> {
    const db = this.db, full = FULL.concat(withRec ? [REC] : [], fullExtra || []);
    const heads = APPEND.concat(REC).filter(n => full.indexOf(n) < 0);
    const q = (a: string[]) => a.map(() => '?').join(',');
    const [rs, hs, kv] = await db.batch<DbRow>([
      db.prepare(`SELECT sheet, r, v, big IS NOT NULL AS b FROM rows WHERE sheet IN (${q(full)}) ORDER BY sheet, r`).bind(...full),
      db.prepare(`SELECT sheet, r, v FROM rows WHERE sheet IN (${q(heads)}) AND r = 1`).bind(...heads),
      db.prepare("SELECT k, v FROM kv WHERE exp IS NULL AND k NOT LIKE 'pend%'")      // 登入次數（有到期時間）和待抄清單這裡用不到
    ]);
    full.concat(heads).forEach(n => this.sheets.set(n, new Sheet(n)));
    const rec = this.sheets.get(REC)!;
    rec.miss = this.miss;
    rec.partial = !withRec;
    rs.results.concat(hs.results).forEach(x => {
      const sh = this.sheets.get(x.sheet)!;
      while (sh.rows.length < x.r - 1) sh.rows.push(new Row(null, []));       // 中間空列
      const row = sh.rows[x.r - 1] = new Row(x.r, parseRow(x.v), x.v);
      row.noBig = !!x.b && x.r > 1;
      sh.loaded = Math.max(sh.loaded, x.r);
    });
    kv.results.forEach(x => this.kv.set(x.k, x.v));
    if (undo && this.sheets.get(UNDO)!.exists()) {
      const got = undo.id
        ? await db.prepare("SELECT r, v, big FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?").bind(UNDO, String(undo.id)).all<DbRow>()
        : await db.prepare('SELECT r, v, NULL AS big FROM rows WHERE sheet = ? AND k2 = ? AND r > 1 ORDER BY r DESC LIMIT 60').bind(UNDO, String(undo.rec)).all<DbRow>();
      got.results.sort((a, b) => a.r - b.r).forEach(x => this.sheets.get(UNDO)!.rows.push(new Row(x.r, parseRow(x.v).concat([x.big || '']), x.v)));
    }
    // 舊版會把標題列的「內容」欄名清掉，內容本身還在 big：先補回欄名，不然讀出來是空白
    if (withRec && rec.rows[0] && [0, 1, 2, 3].some(i => !(rec.bigIdx()[i] >= 0))) {
      rec.repaired = true;
      const at = rec.bigIdx(), head = rec.rows[0].vals.map(v => norm(v == null ? '' : v));
      // 全部被清掉、位置還空著：放回原位（右邊可能還有後來加的欄）；不然就接在最右邊
      const gap = at.length ? -1 : head.findIndex((_h, i) => i + BIG.length <= head.length && head.slice(i, i + BIG.length).every(x => !x));
      BIG.forEach((b, i) => { if (!(at[i] >= 0)) rec.set(1, gap < 0 ? rec.getLastColumn() + 1 : gap + i + 1, b); });
    }
    return this;
  }
  /** 還缺什麼（沒缺回傳 null）。程式可能自己接住 NeedMore，所以跑完一律看這裡，不看有沒有丟錯。 */
  missing(): Miss | null {
    const sh = this.sheets.get(REC)!;
    sh.rows.forEach(row => { if (row.bigDirty && row.noBig) this.miss.big.add(row.orig!); });     // 只改了一部分內容欄：要有原本的才能寫回
    return this.miss.rec || this.miss.big.size ? this.miss : null;
  }
  /** 填寫紀錄的內容欄：只讀這幾列（D1 列號）。 */
  async loadBig(at: number[]): Promise<void> {
    const sh = this.sheets.get(REC)!;
    if (!sh.exists() || sh.partial) return;
    const idx = sh.bigIdx(), list = [...new Set(at)].filter(r => sh.rows[r - 1] && sh.rows[r - 1].noBig), st: D1PreparedStatement[] = [];
    for (let i = 0; i < list.length; i += 50) {
      const part = list.slice(i, i + 50);
      st.push(this.db.prepare(`SELECT r, json_extract(v, '$[0]') AS id, big FROM rows WHERE sheet = ? AND r IN (${part.map(() => '?').join(',')})`).bind(REC, ...part));
    }
    if (!st.length) return;
    const got = new Map((await this.db.batch<DbRow>(st)).flatMap(x => x.results).map(x => [x.r, x]));
    list.forEach(r => {
      const row = sh.rows[r - 1], x = got.get(r);
      // 兩次讀取之間有人刪了紀錄、列號往前移：這列已經不是同一筆，整個重讀
      if (!x || String(x.id) !== String(row.vals[0])) { this.miss.rec = true; return; }
      row.rawBig = x.big;
      JSON.parse(x.big || '[]').forEach((v: Cell, i: number) => { if (idx[i] >= 0) { while (row.vals.length <= idx[i]) row.vals.push(''); row.vals[idx[i]] = dec(v); } });
      row.noBig = false;
    });
  }
  /** 這次除了 name 這張表的 col 欄，還有沒有改到別的。 */
  changedBeyond(name: string, col: string): boolean {
    const txt = (v: Cell) => JSON.stringify(v == null ? '' : v);
    return this.kvSet.size > 0 || [...this.sheets.values()].some(sh => sh.deleted.length > 0 || sh.rows.some((row, r) => {
      if (!row.dirty) return false;
      const old = row.raw ? JSON.parse(row.raw) : [], n = Math.max(row.vals.length, old.length);
      for (let i = 0; i < n; i++) if (txt(enc(row.vals[i])) !== txt(old[i]) && !(r && sh.name === name && norm(sh.rows[0].vals[i]) === col)) return true;
      return false;
    }));
  }
  /** 從參數猜這次會用到哪幾列的內容：指定的那一筆（或那一期），加上畫面要帶出來參考的「上一期」。
   *  參數裡的表單可以是序號或網址代號。猜漏了不會錯，只是要多讀一次（見 NeedMore）。 */
  guess(args: any[], gas: Gas): number[] {
    const rows = this.sheets.get(REC)!.rows, forms = this.sheets.get('表單清單')!;
    if (rows.length < 2) return [];
    const head = rows[0].vals.map(norm), at = (h: string) => head.indexOf(h);
    const cId = at('紀錄ID'), cNo = at('表單序號'), cCy = at('週期'), cLb = at('期別'), cSt = at('狀態'), cCp = at('院區');
    if ([cId, cNo, cCy, cLb, cSt].some(i => i < 0)) return [];
    const val = (row: Row, i: number) => String(row.vals[i] == null ? '' : row.vals[i]);
    const ids = new Set<string>(), nos = new Set<string>(), labels = new Set<string>(), out = new Set<number>();
    let pa = '';
    const see = (v: unknown) => { if (v != null && typeof v !== 'object') { ids.add(String(v)); nos.add(String(v)); } };
    (args || []).forEach(a => {
      if (!a || typeof a !== 'object') return see(a);
      see(a.id); see(a.no);
      if (a.label) labels.add(String(a.label));
      if (a.pa) pa = String(a.pa);
    });
    rows.forEach((row, i) => { if (i && ids.has(val(row, cId))) { out.add(row.orig!); nos.add(val(row, cNo)); labels.add(val(row, cLb)); } });
    if (gas.formAlias_) forms.rows.forEach((row, i) => { const no = String(row.vals[0]); if (i && no && !nos.has(no) && nos.has(gas.formAlias_(no))) nos.add(no); });
    const same = rows.filter((row, i) => i && nos.has(val(row, cNo)));
    if (pa && gas.pAlias_) same.forEach(row => { if (gas.pAlias_(val(row, cNo), val(row, cCy), val(row, cLb), cCp < 0 ? '' : val(row, cCp)) === pa) labels.add(val(row, cLb)); });
    // 上一期：送審過的裡面，比這一期早、離得最近的；不知道是哪一期（或沒有固定週期）就是最新的兩期
    const done = same.filter(row => /^(送審|待複核|核可)$/.test(val(row, cSt))), all = [...new Set(done.map(row => val(row, cLb)))].sort().reverse();
    const prev = new Set(all.slice(0, 2));
    labels.forEach(l => { const p = all.find(x => x < l); if (p) prev.add(p); });
    done.forEach(row => { if (prev.has(val(row, cLb))) out.add(row.orig!); });
    same.forEach(row => { if (labels.has(val(row, cLb))) out.add(row.orig!); });
    return [...out].filter(Boolean);
  }
  /** 等審核、等複核的是哪幾列；有給 ids 就是這幾份（可能剛被別人審過，不看狀態）。 */
  waiting(ids?: string[]): number[] {
    const rows = this.sheets.get(REC)!.rows, at = rows.length ? rows[0].vals.map(norm).indexOf(ids ? '紀錄ID' : '狀態') : -1, want = new Set(ids || ['送審', '待複核']);
    return at < 0 ? [] : rows.filter((row, i) => i && want.has(String(row.vals[at]))).map(row => row.orig!);
  }

  // ---------- Google 服務 ----------
  globals(env: Env): Record<string, any> {
    const book = this;
    const gasOnly = (name: string) => new Proxy({}, { get: () => () => { throw new Error('gas_only:' + name); } });
    const ss = {
      getSheetByName: (n: string) => { const s = book.sheets.get(n); return s && s.exists() ? s : (book.created.has(n) ? s : null); },
      insertSheet: (n: string) => { let s = book.sheets.get(n); if (!s) { s = new Sheet(n); book.sheets.set(n, s); } book.created.add(n); return s; },
      getId: () => 'D1'
    };
    const props: Record<string, any> = {
      getProperty: (k: string) => (book.kvSet.has(k) ? book.kvSet.get(k) : book.kv.has(k) ? book.kv.get(k) : null),
      setProperty: (k: string, v: unknown) => { book.kvSet.set(k, String(v)); return props; },
      deleteProperty: (k: string) => { book.kvSet.set(k, null); return props; }
    };
    // 快取在這裡不需要：資料已在記憶體，登入錯誤次數由 index.ts 的 countTry 記在 D1。off：告訴 Code.ts 現在是在 Cloudflare 上
    const cache = { off: true, get: () => null, put: () => {}, remove: () => {}, getAll: () => ({}), putAll: () => {}, removeAll: () => {} };
    const pad = (n: number) => String(n).padStart(2, '0');
    const bytes = (b: string | number[]) => (typeof b === 'string' ? Buffer.from(b, 'utf8') : Buffer.from(b.map(x => (x + 256) % 256)));
    const signed = (buf: Buffer) => Array.from(buf).map(x => (x > 127 ? x - 256 : x));
    return {
      SpreadsheetApp: { getActiveSpreadsheet: () => ss },
      PropertiesService: { getScriptProperties: () => props },
      CacheService: { getScriptCache: () => cache },
      LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
      Session: { getScriptTimeZone: () => 'Asia/Taipei' },
      Utilities: {
        getUuid: () => randomUUID(),
        formatDate: (d: Date, _tz: string, f: string) => {                                      // 台灣沒有夏令時間：固定 +8
          const t = new Date(d.getTime() + 8 * 3600e3);
          return f.replace('yyyy', t.getUTCFullYear() as any).replace('MM', pad(t.getUTCMonth() + 1)).replace('dd', pad(t.getUTCDate()))
            .replace('HH', pad(t.getUTCHours())).replace('mm', pad(t.getUTCMinutes())).replace('ss', pad(t.getUTCSeconds()));
        },
        DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
        computeDigest: (_alg: string, s: unknown) => signed(createHash('sha256').update(String(s), 'utf8').digest()),
        computeHmacSha256Signature: (s: string, k: string) => signed(hmac(s, k)),
        pbkdf2Sha256: (pw: unknown, salt: unknown, iter: number) => pbkdf2Sync(String(pw), String(salt), iter, 32, 'sha256').toString('base64'),
        base64Encode: (b: string | number[]) => bytes(b).toString('base64'),
        base64EncodeWebSafe: (b: string | number[]) => bytes(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
        base64Decode: (s: string) => signed(Buffer.from(s, 'base64')),
        newBlob: () => { throw new Error('gas_only:Blob'); }
      },
      MailApp: { sendEmail: (o: unknown) => { book.mails.push(o); }, getRemainingDailyQuota: () => -1 },
      ScriptApp: { getService: () => ({ getUrl: () => env.APP_URL || '' }), getProjectTriggers: () => [], getOAuthToken: () => { throw new Error('gas_only'); } },
      Logger: { log: () => {} },
      DriveApp: gasOnly('DriveApp'), DocumentApp: gasOnly('DocumentApp'), CalendarApp: gasOnly('CalendarApp'), Calendar: gasOnly('Calendar'),
      MimeType: { GOOGLE_DOCS: 'application/vnd.google-apps.document', GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet', PDF: 'application/pdf' },
      UrlFetchApp: gasOnly('UrlFetchApp'), HtmlService: gasOnly('HtmlService'), ContentService: gasOnly('ContentService')
    };
  }

  // ---------- 寫回 D1 ----------
  rowSql(sh: Sheet, row: Row): SqlRow {
    if (sh.name === UNDO && row !== sh.rows[0]) return undoSql(row.vals);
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
    const db = this.db, old: unknown[][] = [], max: [string, number][] = [];
    for (const sh of this.sheets.values()) {
      if (APPEND.indexOf(sh.name) >= 0) continue;                 // 只附加的紀錄表：同時寫也不會互蓋
      sh.deleted.forEach(d => old.push([sh.name, d.orig, d.raw, d.rawBig || null]));
      let added = false;
      sh.rows.forEach(row => {
        if (!row.dirty) return;
        if (row.orig) old.push([sh.name, row.orig, row.raw, row.rawBig || null]); else added = true;
      });
      if (added) max.push([sh.name, sh.loaded]);
    }
    const stop = "INSERT INTO kv (k, v) SELECT '_guard', NULL WHERE EXISTS (SELECT 1 FROM json_each(?) j WHERE ";
    const at = (i: number) => `json_extract(j.value, '$[${i}]')`, st: D1PreparedStatement[] = [];
    if (old.length) st.push(db.prepare(`${stop} NOT EXISTS (SELECT 1 FROM rows WHERE sheet = ${at(0)} AND r = ${at(1)} AND v = ${at(2)} AND (${at(3)} IS NULL OR big = ${at(3)})))`).bind(JSON.stringify(old)));
    if (max.length) st.push(db.prepare(`${stop} (SELECT COALESCE(MAX(r), 0) FROM rows WHERE sheet = ${at(0)}) <> ${at(1)})`).bind(JSON.stringify(max)));
    return st;
  }
  /** 把改過的列寫回 D1，回傳變動摘要（給 mirrorOps 用）。讀取後資料被別人改過時丟 STALE，什麼都不寫。 */
  async commit(): Promise<Change> {
    const db = this.db, st: D1PreparedStatement[] = [], ch: Change = { grid: new Set(this.again.grid), recKeys: new Set(this.again.rec), recDel: [], append: {}, pend: null };
    // 核可的紀錄（剛核可、核可後又改過）和本來核可、現在不是的：記下來，排程會去做檔案或收回檔案（filed.ts）
    const file = new Set<string>(), okAt = this.sheets.get(REC)!.exists() ? this.sheets.get(REC)!.rows[0].vals.map(norm).indexOf('狀態') : -1;
    const wasOk = (raw?: string) => okAt >= 0 && !!raw && JSON.parse(raw)[okAt] === '核可';
    for (const sh of this.sheets.values()) {
      const isRec = sh.name === REC, isApp = APPEND.indexOf(sh.name) >= 0;
      sh.rows.forEach(row => {
        if (!row.dirty || !row.vals.some(x => x !== '' && x != null)) return;
        if (sh.name !== UNDO && row.vals.some(v => typeof v === 'string' && v.length > 50000)) throw new Error('too_big');      // 試算表一格的上限：存了也抄不過去
        const x = this.rowSql(sh, row);
        if (row.orig) {
          if (isRec && row.orig > 1) {
            if (row.bigDirty) st.push(db.prepare('UPDATE rows SET v = ?, big = ?, k2 = ? WHERE sheet = ? AND r = ?').bind(x.v, x.big, x.k2, sh.name, row.orig));
            else st.push(db.prepare('UPDATE rows SET v = ?, k2 = ? WHERE sheet = ? AND r = ?').bind(x.v, x.k2, sh.name, row.orig));
          } else st.push(db.prepare('UPDATE rows SET v = ?, big = NULL WHERE sheet = ? AND r = ?').bind(x.v, sh.name, row.orig));
        }
        if (sh.name === UNDO) return;
        if (isRec && row !== sh.rows[0] && row.vals[0]) {
          ch.recKeys.add(String(row.vals[0]));
          if (row.vals[okAt] === '核可' || wasOk(row.raw)) file.add(String(row.vals[0]));
        }
        else if (isApp && row !== sh.rows[0]) { if (!row.orig) (ch.append[sh.name] = ch.append[sh.name] || []).push(row.vals.map(enc)); }
        else if (isRec && !sh.repaired) ch.recKeys.add('_head');     // 只是多了欄位：送標題就好，整張表晚到會蓋掉剛抄過去的新內容
        else ch.grid.add(sh.name);
      });
      sh.deleted.slice().sort((a, b) => b.orig - a.orig).forEach(d => {
        st.push(db.prepare('DELETE FROM rows WHERE sheet = ? AND r = ?').bind(sh.name, d.orig));
        st.push(db.prepare('UPDATE rows SET r = -(r - 1) WHERE sheet = ? AND r > ?').bind(sh.name, d.orig));
        st.push(db.prepare('UPDATE rows SET r = -r WHERE sheet = ? AND r < 0').bind(sh.name));
        if (isRec) { ch.recDel.push(d.key); if (wasOk(d.raw)) file.add(d.key); } else if (!isApp) ch.grid.add(sh.name);
      });
      sh.rows.forEach(row => {                                   // 新增的列：接在 D1 目前最後一列之後（同時有人新增也不會互蓋）
        if (row.orig || !row.dirty || !row.vals.some(x => x !== '' && x != null)) return;
        const x = this.rowSql(sh, row);
        st.push(db.prepare('INSERT INTO rows (sheet, r, v, big, k2) SELECT ?, COALESCE(MAX(r), 0) + 1, ?, ?, ? FROM rows WHERE sheet = ?')
          .bind(sh.name, x.v, x.big, x.k2, sh.name));
      });
    }
    ch.grid.forEach(n => delete ch.append[n]);                     // 剛補了標題欄的紀錄表會整張抄，新的那幾列已經在裡面
    for (const [k, v] of this.kvSet) {
      if (v == null) st.push(db.prepare('DELETE FROM kv WHERE k = ?').bind(k));
      else st.push(db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').bind(k, v));
    }
    file.forEach(id => st.push(db.prepare('INSERT INTO filed (rec, want) VALUES (?, ?) ON CONFLICT (rec) DO UPDATE SET want = excluded.want, tries = 0, at = 0').bind(id, randomUUID())));
    // 還沒抄到試算表的先記著（抄成功才刪）：Google 端動工前會先補抄，不會用到舊的
    if (ch.grid.size || ch.recKeys.size || ch.recDel.length) {
      ch.pend = 'pend:' + randomUUID();
      st.push(db.prepare('INSERT INTO kv (k, v) VALUES (?, ?)').bind(ch.pend, pendOf(ch)));
    }
    if (st.length) {
      try { await db.batch(this.guards().concat(st)); }
      catch (e) { throw /NOT NULL constraint failed: kv\.v/i.test(String((e && e.message) || e)) ? new Error(STALE) : e; }
    }
    return ch;
  }
}

// ---------- 與 Google 試算表交換的 ops（格式見 apps-script/Sync.ts） ----------
export async function gridOf(db: D1Database, sheet: string): Promise<Grid> {
  const res = await db.prepare('SELECT r, v, big FROM rows WHERE sheet = ? ORDER BY r').bind(sheet).all<DbRow>();
  const grid: Grid = [];
  let idx: number[] = [];
  res.results.forEach(x => {
    const v = JSON.parse(x.v);
    if (x.r === 1 && sheet === REC) idx = bigAt(v.map(norm));
    if (x.big && x.r > 1) JSON.parse(x.big).forEach((b: any, i: number) => { if (idx[i] >= 0) { while (v.length <= idx[i]) v.push(''); v[idx[i]] = b; } });
    while (grid.length < x.r - 1) grid.push([]);
    grid[x.r - 1] = v.map((y: any) => (y == null ? '' : y));
  });
  return grid;
}
/** 網站上的修改 → 要抄回試算表的 ops。 */
/** 每抄一次就加一的版本（大約是現在的毫秒數）。由 D1 統一發，不同機器的時鐘差一點也不會排錯。 */
async function nextVer(db: D1Database): Promise<number> {
  const r = await db.prepare(`INSERT INTO kv (k, v) VALUES ('mver', CAST(?1 AS INTEGER)) ON CONFLICT (k) DO UPDATE SET
    v = MAX(CAST(?1 AS INTEGER), CAST(v AS INTEGER) + 1) RETURNING v`).bind(Date.now()).first<{ v: string }>();
  return Number(r!.v);
}
export async function mirrorOps(db: D1Database, ch: Change): Promise<Op[]> {
  const ops: Op[] = [], ver = ch.grid.size || ch.recKeys.size || ch.recDel.length ? await nextVer(db) : 0;      // 要在讀資料之前拿
  for (const n of ch.grid) ops.push({ t: 'grid', sheet: n, ver, grid: await gridOf(db, n) });
  if (ch.recKeys.size || ch.recDel.length) {
    const head = await db.prepare('SELECT v FROM rows WHERE sheet = ? AND r = 1').bind(REC).first<{ v: string }>();
    const h = head ? JSON.parse(head.v) : [];
    const idx = bigAt(h.map(norm));
    const keys = [...ch.recKeys];
    const put: Grid = [];
    for (let i = 0; i < keys.length; i += 50) {
      const part = keys.slice(i, i + 50);
      const res = await db.prepare(`SELECT v, big FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') IN (${part.map(() => '?').join(',')})`).bind(REC, ...part).all<{ v: string; big: string | null }>();
      res.results.forEach(x => {
        const v = JSON.parse(x.v);
        if (x.big) JSON.parse(x.big).forEach((b: any, j: any) => { if (idx[j] >= 0) { while (v.length <= idx[j]) v.push(''); v[idx[j]] = b; } });
        put.push(v.map((y: any) => (y == null ? '' : y)));
      });
    }
    ops.push({ t: 'rows', sheet: REC, ver, head: h, put, del: ch.recDel.filter(k => !put.some(r => String(r[0]) === k)) });
  }
  // 紀錄裡有外面輸入的文字（例如登入失敗的帳號）：開頭像公式的加上 '，抄到試算表時才不會被執行
  const text = (v: Cell) => (typeof v === 'string' && (/^[\s]*['=+\-@]|^[\t\r]/.test(v)) ? "'" + v : v);
  Object.keys(ch.append).forEach(n => ops.push({ t: 'append', sheet: n, rows: ch.append[n].map(r => r.map(text)) }));
  return ops;
}
function splitRow(sheet: string, v: Cell[], idx: number[], noCol: number): SqlRow {
  if (sheet !== REC || !idx.length) return { v: JSON.stringify(v), big: null, k2: null };
  const big = idx.map(i => (i < 0 || v[i] == null ? '' : v[i]));
  const w = v.slice();
  idx.forEach(i => { if (i >= 0 && i < w.length) w[i] = null; });
  return { v: JSON.stringify(w), big: JSON.stringify(big), k2: noCol >= 0 ? String(v[noCol] == null ? '' : v[noCol]) : null };
}
/** 「職位權限」只在網站上改，以 D1 的為準：試算表送來的可能是還沒抄過去的舊的。有換掉就回傳 true（試算表要再抄一次）。 */
export async function keepPerms(db: D1Database, ops: Op[]): Promise<boolean> {
  let kept = false;
  for (const op of ops || []) {
    if (op.sheet !== '設定' || op.t !== 'grid') continue;
    const cur = await gridOf(db, '設定');
    const empty = !Array.isArray(op.grid) || !op.grid.some(r => (r || []).some((x: any) => x !== '' && x != null));
    if (empty) {
      if (cur.length) { op.grid = cur; kept = true; }
      continue;
    }
    const is = (r: Cell[]) => norm((r || [])[0]) === '職位權限', mine = cur.find(is), at = op.grid.findIndex(is);
    if (!mine || at >= 0 && String(op.grid[at][1]) === String(mine[1])) continue;
    op.grid.splice(at < 0 ? op.grid.length : at, at < 0 ? 0 : 1, mine);
    kept = true;
  }
  return kept;
}
/** 上傳範本後 Google 送回整張表單清單，只收那一張表單的那一列：這幾秒別人改的其他表單不能被蓋回去。 */
async function onlyForm(db: D1Database, ops: Op[], no: unknown, fn?: string): Promise<boolean> {
  const op = ops.find(x => x.sheet === '表單清單' && x.t === 'grid');
  if (!op || !no) return false;
  const sent: Grid = op.grid || [], is = (r: Cell[]) => String((r || [])[0]) === String(no);
  const row = sent.find((r, i) => i && is(r));
  if (!row) return false;
  const cur = await gridOf(db, '表單清單'), at = cur.findIndex(is);
  if (at < 1) { op.grid = cur; return true; }
  const H = (cur[0] || []).map(norm), G = (sent[0] || []).map(norm), txt = (x: Cell) => JSON.stringify(x == null ? '' : x);
  const cSch = H.indexOf('欄位設定'), emptySchema = cSch < 0 || !String(cur[at][cSch] == null ? '' : cur[at][cSch]).trim();
  const byNo = new Map();
  for (let i = 1; i < sent.length; i++) {
    const k = String((sent[i] || [])[0] == null ? '' : sent[i][0]);
    if (k && !byNo.has(k)) byNo.set(k, sent[i]);
  }
  for (let j = 0; j < G.length; j++) {
    const n = G[j];
    if (!n || H.includes(n)) continue;
    for (let i = 1; i < cur.length; i++) while (cur[i].length < cur[0].length) cur[i].push('');
    cur[0].push(sent[0][j]);
    H.push(n);
    for (let i = 1; i < cur.length; i++) {
      const sr = byNo.get(String((cur[i] || [])[0] == null ? '' : cur[i][0]));
      cur[i].push(sr && sr[j] != null ? sr[j] : '');
    }
  }
  // Google 只有自動對應出欄位時才會寫這兩格；沒寫就不能拿它送回的舊值
  const gSch = G.indexOf('欄位設定'), wrote = emptySchema && gSch >= 0 && !!String(row[gSch] == null ? '' : row[gSch]).trim();
  const keep = fn === 'uploadTemplate'
    ? new Set(['範本檔ID', '範本檔名', '範本類型'].concat(wrote ? ['欄位設定', '啟用填寫'] : []))
    : null;
  cur[at] = H.map((n, i) => {
    const j = n ? G.indexOf(n) : -1;
    if (j >= 0 && (!keep || keep.has(n))) return row[j] == null ? '' : row[j];
    return cur[at][i] == null ? '' : cur[at][i];
  });
  const sameRow = (a: Cell[], b: Cell[]) => {
    const m = Math.max((a || []).length, (b || []).length);
    for (let j = 0; j < m; j++) if (txt((a || [])[j]) !== txt((b || [])[j])) return false;
    return true;
  };
  const diff = cur.length !== sent.length || cur.some((r, i) => !sameRow(r, sent[i]));
  op.grid = cur;
  return diff;
}
/**
 * Google 端做完輸出、上傳後帶回來的變更。它送回整列，但這段時間 D1 可能已經有人存了更新的內容，
 * 所以填寫紀錄只收 Google 端會寫的「輸出檔」，而且只改輸出的那一筆（id）的那一格。
 * 回傳 true＝那一筆在輸出途中被存過：試算表上的「輸出檔」可能已被那次存檔的抄寫蓋成空白，要再抄一次。
 */
export async function applyFromGas(db: D1Database, ops: Op[], id: any, fn?: string): Promise<{ rec: string[]; grid: string[] }> {
  const again: { rec: string[]; grid: string[] } = { rec: [], grid: [] };
  if (await keepPerms(db, ops)) again.grid.push('設定');
  if (await onlyForm(db, ops, id && typeof id === 'object' ? id.no : '', fn)) again.grid.push('表單清單');
  await applyOps(db, ops.filter(op => op.sheet !== REC));
  for (const op of ops) {
    if (op.sheet !== REC) continue;
    // 試算表剛好補了標題欄時，送回來的是整張表
    const [names, put] = op.t === 'grid' ? [op.grid[0], op.grid.slice(1)] : [op.head, op.put];
    const from = (names || []).map(norm).indexOf('輸出檔');
    if (from < 0) continue;
    const head = await db.prepare('SELECT v FROM rows WHERE sheet = ? AND r = 1').bind(REC).first<{ v: string }>();
    const cols = head ? JSON.parse(head.v).map(norm) : [], to = cols.indexOf('輸出檔');
    const row = (put || []).find((x: any) => x[from] && String(x[0]) === String(id));
    if (to < 0 || !row) continue;
    const [, now] = await db.batch<{ v: string }>([
      db.prepare("UPDATE rows SET v = json_set(v, ?, ?) WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?").bind('$[' + to + ']', String(row[from]), REC, String(id)),
      db.prepare("SELECT v FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?").bind(REC, String(id))]);
    const mine = now.results[0] && JSON.parse(now.results[0].v), txt = (x: Cell) => JSON.stringify(x == null ? '' : x);
    // 內容欄另外存在 big，不比；多抄一次沒有壞處
    if (mine && names.map(norm).some((n: any, i: number) => i !== from && BIG.indexOf(n) < 0 && cols.includes(n) && txt(row[i]) !== txt(mine[cols.indexOf(n)]))) again.rec.push(String(id));
  }
  return again;
}
/** 試算表上的修改（或 Google 端執行的功能改到的內容）→ 寫進 D1。 */
export async function applyOps(db: D1Database, ops: Op[]): Promise<void> {
  for (const op of ops || []) {
    const sheet = String(op.sheet || '');
    if (!sheet && op.t !== 'kv') continue;
    if (op.t === 'grid') {
      const grid = (op.grid || []).filter((r: any, i: number) => i === 0 || (r || []).some((x: any) => x !== '' && x != null));
      const head = (grid[0] || []).map(norm);
      const idx = bigAt(head), noCol = head.indexOf('表單序號');
      const st = [db.prepare('DELETE FROM rows WHERE sheet = ?').bind(sheet)];
      grid.forEach((row: any, i: number) => {
        const x = splitRow(sheet, row, i ? idx : [], noCol);
        st.push(db.prepare('INSERT INTO rows (sheet, r, v, big, k2) VALUES (?, ?, ?, ?, ?)').bind(sheet, i + 1, x.v, x.big, x.k2));
      });
      await db.batch(st);
    } else if (op.t === 'rows') {
      const src = (op.head || []).map(norm);
      const hrow = await db.prepare('SELECT v FROM rows WHERE sheet = ? AND r = 1').bind(sheet).first<{ v: string }>();
      let H = hrow ? JSON.parse(hrow.v).map(norm) : [];
      const add = src.filter((h: any) => h && H.indexOf(h) < 0);
      if (!hrow) { H = src.slice(); await db.prepare('INSERT INTO rows (sheet, r, v) VALUES (?, 1, ?)').bind(sheet, JSON.stringify(H)).run(); }
      else if (add.length) { H = H.concat(add); await db.prepare('UPDATE rows SET v = ? WHERE sheet = ? AND r = 1').bind(JSON.stringify(H), sheet).run(); }
      const idx = bigAt(H), noCol = H.indexOf('表單序號');
      for (const row of op.put || []) {
        const at = await db.prepare("SELECT r, v, big FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?").bind(sheet, String(row[0])).first<{ r: number; v: string; big: string | null }>();
        const old = at ? JSON.parse(at.v) : [];
        if (at && at.big) JSON.parse(at.big).forEach((b: any, j: any) => { if (idx[j] >= 0) old[idx[j]] = b; });
        // 只覆蓋送來的欄位，其他欄保留 D1 原本的值
        const vals = H.map((h: any, k: any) => { const i = src.indexOf(h); return i < 0 ? (old[k] == null ? '' : old[k]) : row[i] == null ? '' : row[i]; });
        const x = splitRow(sheet, vals, idx, noCol);
        if (at) await db.prepare('UPDATE rows SET v = ?, big = ?, k2 = ? WHERE sheet = ? AND r = ?').bind(x.v, x.big, x.k2, sheet, at.r).run();
        else await db.prepare('INSERT INTO rows (sheet, r, v, big, k2) SELECT ?, COALESCE(MAX(r), 0) + 1, ?, ?, ? FROM rows WHERE sheet = ?').bind(sheet, x.v, x.big, x.k2, sheet).run();
      }
      for (const key of op.del || []) {
        const at = await db.prepare("SELECT r FROM rows WHERE sheet = ? AND r > 1 AND json_extract(v, '$[0]') = ?").bind(sheet, String(key)).first<{ r: number }>();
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
      const st = (op.rows || []).map((r: any) => {
        const x = sheet === UNDO ? undoSql(r) : { v: JSON.stringify(r), big: null, k2: null };
        return db.prepare('INSERT INTO rows (sheet, r, v, big, k2) SELECT ?, COALESCE(MAX(r), 0) + 1, ?, ?, ? FROM rows WHERE sheet = ?').bind(sheet, x.v, x.big, x.k2, sheet);
      });
      // Google 端先送來、網站還沒存過：補標題列
      if (sheet === UNDO && st.length) st.unshift(db.prepare('INSERT OR IGNORE INTO rows (sheet, r, v) VALUES (?, 1, ?)').bind(sheet, JSON.stringify(UNDO_HEAD)));
      if (st.length) await db.batch(st);
    }
  }
}
