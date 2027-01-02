// 在 node 上模擬 Apps Script 的試算表、快取、屬性等服務，載入 apps-script/*.ts 做本機測試。
// 只模擬這個專案用到的部分；日曆、雲端硬碟、文件、寄信只記錄呼叫。
import vm from 'node:vm';
import crypto from 'node:crypto';
import { gasFiles } from '../scripts/gas.ts';

const CODE = gasFiles();

function pad(n) { return String(n).padStart(2, '0'); }
function fmtDate(d: Date, _tz: string, f: string) {
  return f.replace('yyyy', String(d.getFullYear())).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()))
    .replace('HH', pad(d.getHours())).replace('mm', pad(d.getMinutes())).replace('ss', pad(d.getSeconds()));
}
const bytesOf = (b: any) => Buffer.from(b.map ? b.map(x => (x + 256) % 256) : b);
const signed = (buf: Buffer) => Array.from(buf).map(x => (x > 127 ? x - 256 : x));

class Range {
  declare sh: Sheet;
  declare r: number;
  declare c: number;
  declare nr: number;
  declare nc: number;
  constructor(sh, r, c, nr, nc) {
    Object.assign(this, { sh, r, c, nr: nr || 1, nc: nc || 1 });
    if (r + this.nr - 1 > sh.getMaxRows()) throw new Error('範圍的座標超出工作表的大小');
    if (c + this.nc - 1 > sh.getMaxColumns()) throw new Error('範圍的座標超出工作表的大小');      // 真的試算表也會：要先 insertColumnsAfter
  }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.get(this.r + i, this.c + j)); out.push(row); }
    return out;
  }
  setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, ''); return this; }
  setValue(x) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, x); return this; }
  setNumberFormat() { return this; }
  setNumberFormats() { return this; }
  setFontWeight() { return this; }
}
class Sheet {
  declare name: string;
  declare d: any[][];
  declare maxCols: number;
  declare maxRows?: number;
  constructor(name: string, rows: any[][]) { this.name = name; this.d = (rows || []).map(r => r.slice()); this.maxCols = 26; }
  getName() { return this.name; }
  get(r, c) { const row = this.d[r - 1]; const v = row ? row[c - 1] : ''; return v == null ? '' : v; }
  set(r, c, v) { while (this.d.length < r) this.d.push([]); const row = this.d[r - 1]; while (row.length < c) row.push(''); row[c - 1] = typeof v === 'string' && /^'/.test(v) ? v.slice(1) : v; }
  getLastRow() { for (let i = this.d.length; i > 0; i--) if (this.d[i - 1].some(x => x !== '' && x != null)) return i; return 0; }
  getLastColumn() { return Math.max(0, ...this.d.map(r => { for (let j = r.length; j > 0; j--) if (r[j - 1] !== '' && r[j - 1] != null) return j; return 0; })); }
  getMaxRows() { return Math.max(this.maxRows || 1000, this.d.length); }
  insertRowsAfter(_a, n) { this.maxRows = this.getMaxRows() + n; }
  getMaxColumns() { return Math.max(this.maxCols, this.getLastColumn()); }
  insertColumnsAfter(_a, n) { this.maxCols += n; }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(v) { if (this.getLastRow() + 1 > this.getMaxRows()) this.insertRowsAfter(0, 1); this.getRange(this.getLastRow() + 1, 1, 1, v.length).setValues([v]); }
  deleteRow(r) { this.d.splice(r - 1, 1); }
  setFrozenRows() {}
}

/** seed：{ 工作表名稱: 二維陣列 }。ctx 是整個後端程式，裡面的函式都叫得到。 */
export function load(seed?: Record<string, any[][]>) {
  const sheets: Record<string, Sheet> = {};
  Object.keys(seed || {}).forEach(k => { sheets[k] = new Sheet(k, seed[k]); });
  const props: Record<string, any> = {}, cache: Record<string, any> = {}, calls: any[][] = [], user = { active: 'owner@example.com', effective: 'owner@example.com' };
  const ss = {
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = new Sheet(n, [])),
    getId: () => 'SS_ID'
  };
  const ctx: Record<string, any> = {
    console,
    Logger: { log: () => {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    Session: {
      getScriptTimeZone: () => 'Asia/Taipei',
      getActiveUser: () => ({ getEmail: () => user.active }),
      getEffectiveUser: () => ({ getEmail: () => user.effective })
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; },
      getAll: ks => { const o = {}; ks.forEach(k => { if (k in cache) o[k] = cache[k]; }); return o; }, putAll: o => { Object.assign(cache, o); } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: fmtDate,
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_alg, s) => signed(crypto.createHash('sha256').update(typeof s === 'string' ? s : bytesOf(s)).digest()),
      computeHmacSha256Signature: (s, k) => signed(crypto.createHmac('sha256', k).update(s).digest()),
      pbkdf2Sha256: (pw, salt, iter) => crypto.pbkdf2Sync(String(pw), String(salt), iter, 32, 'sha256').toString('base64'),
      base64Encode: b => bytesOf(b).toString('base64'),
      base64EncodeWebSafe: b => bytesOf(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64Decode: s => signed(Buffer.from(s, 'base64')),
      newBlob: (b, t, n) => ({ b, t, n, getBytes: () => (Array.isArray(b) ? b : Array.from(Buffer.from(String(b), 'utf8'))) })
    },
    MimeType: { GOOGLE_DOCS: 'application/vnd.google-apps.document', GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet', PDF: 'application/pdf' },
    DriveApp: (() => {
      const files = {}, dirs = {}; let n = 0;
      const iter = l => ({ hasNext: () => l.length > 0, next: () => l.shift() });
      const up = id => iter(dirs[id] ? [folder(dirs[id])] : []);
      const file = id => ({ getId: () => id, getUrl: () => 'https://drive.google.com/file/d/' + id + '/view', getName: () => files[id].name, getMimeType: () => files[id].mime, getBlob: () => files[id].blob, getParents: () => up(id),
        getAs: t => ({ b: files[id].blob.b, t, n: '', setName(x) { this.n = x; return this; } }),
        makeCopy: (nm, to) => to.createFile({ ...files[id].blob, n: nm }),
        getDescription: () => files[id].desc || '', setDescription(d) { files[id].desc = d; return this; },
        isTrashed: () => !!files[id].trashed, setTrashed(x) { files[id].trashed = x; return this; } });
      const folder = id => ({ getId: () => id, getParents: () => up(id),
        createFile: blob => { const fid = 'F' + (++n); files[fid] = { name: blob.n, mime: blob.t, blob }; dirs[fid] = id; calls.push(['drive.create', blob.n]); return file(fid); },
        getFilesByName: nm => iter(Object.keys(files).filter(k => dirs[k] === id && files[k].name === nm).map(file)),
        getFoldersByName: nm => iter(dirs[id + '/' + nm] ? [folder(id + '/' + nm)] : []), createFolder: nm => { dirs[id + '/' + nm] = id; return folder(id + '/' + nm); } });
      // Drive REST 的 files.list：一頁 3 筆，換頁也測得到
      const list = u => {
        const q = u.searchParams.get('q'), up = new Set([...q.matchAll(/'([^']*)' in parents/g)].map(m => m[1])), at = Number((u.searchParams.get('pageToken') || '0').split('.')[0]);
        const all = /google-apps\.folder/.test(q) ? Object.keys(dirs).filter(id => !files[id] && up.has(dirs[id])).map(id => ({ id, name: id.slice(dirs[id].length + 1), createdTime: '2026-12-27T13:56:45.819Z' }))
          : Object.keys(files).filter(id => up.has(dirs[id])).map(id => ({ id, name: files[id].name, mimeType: files[id].mime, size: String(files[id].blob.b.length), modifiedTime: files[id].at || '2026-12-01T16:30:00.000Z',
            parents: [dirs[id]], trashed: !!files[id].trashed, sha256Checksum: files[id].google ? undefined : crypto.createHash('sha256').update(Buffer.from(files[id].blob.b)).digest('hex') }));
        return { files: all.slice(at, at + 3), nextPageToken: all.length > at + 3 ? (at + 3 + '.').padEnd(465 + 43 * up.size + ctx.DriveApp._pad, 'x') : undefined };      // 代號的長度照 2026-12-27 實際量到的：每多一個資料夾多 43 個字
      };
      return { _files: files, _dirs: dirs, _list: list, _pad: 0, getFolderById: id => folder(id), getRootFolder: () => folder('ROOT'),
        getFileById: id => { if (id === 'SS_ID') return { getParents: () => iter([]) }; if (!files[id]) throw new Error('nf'); return file(id); } };
    })(),
    UrlFetchApp: { fetch: (url, o) => { calls.push(['fetch', url.split('?')[0]]); if (url.startsWith('https://www.googleapis.com/drive/v3/files?')) {
      // Google 的上限是一次 2 KB；假的資料夾代號換成真的長度（33 個字）再算
      const q = new URL(url).searchParams.get('q'), real = q.replace(/'[^']*' in parents/g, `'${'x'.repeat(33)}' in parents`);
      if (url.length - encodeURIComponent(q).length + encodeURIComponent(real).length > 2048) throw new Error('Limit Exceeded: URLFetch URL Length.');
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(ctx.DriveApp._list(new URL(url))) };
      }
      if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
        let parent = 'ROOT';
        try {
          const s = bytesOf(o && o.payload || []).toString('utf8'), m = /"parents":\["([^"]+)"\]/.exec(s);
          if (m) parent = m[1];
        } catch (e) {}
        ctx.DriveApp._files.DOC1 = { name: 'DOC1', mime: 'application/vnd.google-apps.document', blob: { b: [], t: 'application/vnd.google-apps.document', n: 'DOC1' } };
        ctx.DriveApp._dirs.DOC1 = parent;
      }
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ id: 'DOC1', mimeType: 'application/vnd.google-apps.document' }) }; } },
    ContentService: { createTextOutput: s => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    MailApp: { sendEmail: o => calls.push(['mail', o.to, o.subject]), getRemainingDailyQuota: () => 100 },
    ScriptApp: { getOAuthToken: () => 'TOKEN', getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }), getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyDays: () => ({ atHour: () => ({ inTimezone: () => ({ create: () => calls.push(['trigger']) }) }) }) }) }) },
    CalendarApp: { createCalendar: () => ({ getId: () => 'CAL_ID' }), Color: { PINK: 'pink' } },
    Calendar: {
      Calendars: { patch: (b, cal) => calls.push(['cal.desc', cal, b.description]) },
      CalendarList: { patch: (b, cal) => calls.push(['cal.reminders', cal, b.defaultReminders]) },
      Acl: { insert: (b, cal) => calls.push(['cal.acl', cal, b.role, b.scope && b.scope.value]) },
      Events: {
        insert: b => { calls.push(['cal.insert', b.summary, b.recurrence[0], b.start.dateTime, b.attendees.length]); return { id: 'EV' + calls.length }; },
        patch: (b, _cal, id) => calls.push(['cal.patch', id, b && b.recurrence ? b.recurrence[0] : '']),
        remove: () => calls.push(['cal.remove'])
      }
    }
  };
  vm.createContext(ctx);
  CODE.forEach(f => vm.runInContext(f.code, ctx, { filename: f.name }));
  // 每次呼叫前清掉 MEMO_（Apps Script 每次呼叫都是新的執行環境）
  const fresh = () => vm.runInContext('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false; FROM_WORKER_ = false;', ctx);
  return {
    ctx, sheets, props, calls, cache, user,
    login: (id: string, pw: string): any => { fresh(); return ctx.login(id, pw); },
    api: (tok: string, fn: string, ...args: any[]): any => { fresh(); return JSON.parse(JSON.stringify(ctx.api(tok, fn, args))); },
    run: (code: string): any => { fresh(); return vm.runInContext(code, ctx); }
  };
}

// 測試用資料：取自「例行表單系統」試算表的表單清單與員工（只取一部分）
export const FORMS = [
  ['序號', '週期', '其他週期', '評鑑項次', '表單名稱', '負責單位', '督促協助單位', '導入系統', '備註'],
  ['33', '發生時', '', 'A6', '異常事件通報單', '副主任', '主任', '', ''],
  ['61', '每季', '', 'B1', '內部品質檢討會議記錄【會議內部公告、簽到表、照片】', '社工行政、副主任', '主任', '', '決議事項追踪管考'],
  ['65', '每日', '', 'B2', '生命徵象表', '護理師、副主任', '護理長、主任', '', ''],
  ['197', '每月', '', 'C7', '廚房管理及膳食衛生自主檢查表', '副主任', '主任', '', ''],
  ['211', '每日', '', 'C9', '日常火源自行檢查表', '防火管理人', '副主任、主任', '', ''],
  ['214', '每月', '', 'C9', '發電機消防泵浦發動測試紀錄', '防火管理人', '副主任、主任', 'ⅴ', ''],
  ['1', '每年', '', '', '收費標準報備社會局核准', '會計、副主任', '主任', 'ⅴ', '']
];
export const STAFF = [
  ['姓名', '職稱', '部門', '在職', '對應總表職稱（建議）', '建議系統職位', '備註'],
  ['林大同', '執行長', '總部', '是', '執行長、負責人', '管理員', ''],
  ['張大明', '總監', '總部', '是', '（總表未列）', '系統管理員', ''],
  ['陳小美', '護理副主任', '主任室', '是', '副主任、主任？、護理長？', '主任', ''],
  ['王小明', '儲備副主任', '行政組', '是', '副主任、防火管理人', '副主任', ''],
  ['李小華', '護理師', '護理組', '是', '護理師', '填寫者', ''],
  ['吳小玲', '專案社工', '社工組', '是', '社工行政', '填寫者', ''],
  ['黃大年', '巡診醫師', '醫師組', '是', '（簽到對象）', '不需登入？', ''],
  [],
  ['來源：住民服務計畫資料 › 員工分頁（帳號、密碼等欄位未複製）']
];
