/**
 * 與 Cloudflare 後端（worker/）同步。
 *
 * 平常的讀寫由 Cloudflare 處理（快），資料存在 Cloudflare D1；這份試算表是可直接編輯的副本：
 *   - 網站上的修改：Cloudflare 寫完後在背景呼叫這裡的 doPost {fn:'_mirror'}，抄回試算表。
 *   - 直接在試算表改：可安裝的 onEdit／onChange 觸發把改過的工作表送到 Cloudflare 的 /sync。
 *   - 輸出 PDF／Word、上傳檔案、日曆、系統設定：Cloudflare 轉給這裡 {fn:'_call'} 執行，
 *     這裡把過程中改到的試算表內容一起回傳（ops），Cloudflare 再寫回 D1。
 * 兩邊用同一把同步金鑰（SYNC_KEY）互相驗證；金鑰只存在 Cloudflare 的 secret 與這裡的指令碼屬性。
 *
 * ops 格式：
 *   {t:'grid', sheet, grid}        整張表（員工、表單清單、指派、設定、系統職位）
 *   {t:'rows', sheet, head, put, del}  依第一欄（紀錄ID）更新／刪除列（填寫紀錄）
 *   {t:'append', sheet, rows}      只附加（修改紀錄）
 * 日期以 {$d: 毫秒} 傳遞。
 */
var SYNC_GRID = ['員工', '表單清單', '指派', '設定', '系統職位'];
var SYNC_ROWS = '填寫紀錄';
var SYNC_APPEND = ['修改紀錄'];
var CAPTURE_: Capture | null = null;               // 轉呼叫期間記錄改了哪些表、哪些列
/** Cloudflare 轉呼叫時可以在這裡執行的功能（需要 Google 服務的）。 */
var GAS_ONLY: Dict<1> = { exportRecord: 1, exportMonth: 1, uploadFile: 1, uploadTemplate: 1, parseTemplateSchema: 1, syncCalendar: 1, installTriggers: 1,
                 getSettings: 1, saveSettings: 1, saveFormConfig: 1, connectWorker: 1 };

function workerConf_() {
  var p = props_();
  // WORKER_URL／SYNC_KEY：也接受在「專案設定 › 指令碼屬性」手動填的名稱
  return { url: p.getProperty('workerUrl') || p.getProperty('WORKER_URL') || '', key: p.getProperty('syncKey') || p.getProperty('SYNC_KEY') || '' };
}
function keyOk_(k: string) {
  var c = workerConf_();
  if (!c.key || c.key.length < 20 || typeof k !== 'string' || k.length !== c.key.length) return false;
  var d = 0;
  for (var i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ c.key.charCodeAt(i);
  return d === 0;
}
function enc_(v: Cell) { return v instanceof Date ? { $d: v.getTime() } : v; }
function dec_(v: Cell) { return v && typeof v === 'object' && '$d' in v ? new Date(v.$d) : (v == null ? '' : v); }
function gridOf_(name: string) {
  var sh = ss_().getSheetByName(name);
  if (!sh || sh.getLastRow() < 1) return [];
  return sh.getDataRange().getValues().map(function (r) { return r.map(enc_); });
}

/** Cloudflare 送來的內部呼叫（doPost 有 key 時）。 */
function syncPost_(q: any) {
  if (!keyOk_(q.key)) throw new Error('bad_key');
  if (q.fn === '_ping') return { ok: true, at: now_() };
  if (q.fn === '_seed') {                       // Cloudflare 還沒有資料：整份送過去，並安裝同步觸發
    var r = pushAll_(true);
    try { installSyncTriggers_(); } catch (e) {}
    return { ok: true, pushed: r };
  }
  if (q.fn === '_pass') { FROM_WORKER_ = true; return { res: publicCall_(q.q || {}) }; }   // Cloudflare 還沒有資料時，網頁的呼叫先由這裡處理
  if (q.fn === '_mirror') return withLock_(function () { applyOps_(q.ops || []); return { ok: true }; });
  if (q.fn === '_mail') {
    (q.mails || []).forEach(function (m: any) { try { MailApp.sendEmail(m); } catch (e) {} });
    return { ok: true };
  }
  if (q.fn === '_oldPut') return oldPut_(q);
  if (q.fn === '_oldGet') return oldGet_(q.id);
  if (q.fn === '_oldScan') return oldScan_(q.known || {});
  if (q.fn === '_call') {
    if (!own_(GAS_ONLY, q.name)) throw new Error('bad_fn');
    var a = acctOf_(nid_(q.user));
    if (!a || !a.on || !a.level) throw new Error('need_login');
    SESSION_ = sessionOf_(a);
    var spec = apiTable_()[q.name];
    gate_(spec);                                // Cloudflare 已經驗過，這裡用試算表的資料再驗一次
    return captured_(function () { return spec.run.apply(null, q.args || []); });
  }
  if (q.fn === '_file') return captured_(function () { return filePut_(q); });
  throw new Error('bad_fn');
}

// ---------- 轉呼叫時記錄寫入 ----------
/** 執行 run，把過程中改到的試算表內容（ops）一起回傳。 */
function captured_<T>(run: () => T) {
  var res, ops;
  CAPTURE_ = { grid: {}, rows: {}, del: [], append: [] };
  try { res = run(); }
  finally { ops = captureOps_(); CAPTURE_ = null; }
  return { res: res, ops: ops };
}
/** table_ 的工作表物件在轉呼叫期間包一層，記下寫到哪些表、哪些列。 */
function capSheet_(sh: Sheet, name: string) {
  if (!CAPTURE_ || !sh || typeof Proxy === 'undefined') return sh;
  var mark = function (r: number, n: number) {
      if (SYNC_GRID.indexOf(name) >= 0) CAPTURE_!.grid[name] = 1;
    else if (name === SYNC_ROWS) for (var i = 0; i < (n || 1); i++) if (r + i > 1) CAPTURE_!.rows[r + i] = 1; else CAPTURE_!.grid[name] = 1;
  };
  return new Proxy(sh, { get: function (s: any, k): any {
    if (k === 'getRange') return function (r: number, c: number, nr?: number, nc?: number) {
      var rg = s.getRange(r, c, nr || 1, nc || 1), px: any;
      px = new Proxy(rg, { get: function (x: any, m): any {
        if (m === 'setValue' || m === 'setValues' || m === 'clearContent') return function () { mark(r, nr || 1); x[m].apply(x, arguments); return px; };
        // Apps Script V8 的 Range 鏈式呼叫（如 setNumberFormat('@').setValue(...)）會回傳新代理物件，o === x 會是 false；set* 一律回傳 px 才能攔到後續寫入
        if (typeof m === 'string' && /^set[A-Z]/.test(m) && typeof x[m] === 'function') return function () { x[m].apply(x, arguments); return px; };
        var f = x[m];
        return typeof f === 'function' ? function () { var o = f.apply(x, arguments); return o === x ? px : o; } : f;
      } });
      return px;
    };
    if (k === 'appendRow') return function (this: any, v: Cell[]) {
      if (SYNC_APPEND.indexOf(name) >= 0) CAPTURE_!.append.push({ sheet: name, row: v.map(enc_) });
      else mark(s.getLastRow() + 1, 1);
      s.appendRow(v);
      return this;
    };
    if (k === 'deleteRow') return function (this: any, r: number) {
      if (name === SYNC_ROWS) CAPTURE_!.del.push(String(s.getRange(r, 1).getValue()));
      else mark(r, 1);
      s.deleteRow(r);
      return this;
    };
    var f = s[k]; return typeof f === 'function' ? f.bind(s) : f;
  } });
}
function captureOps_() {
  try { if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.flush) SpreadsheetApp.flush(); } catch (e) {}
  var ops = [];
  Object.keys(CAPTURE_!.grid).forEach(function (n) { ops.push({ t: 'grid', sheet: n, grid: gridOf_(n) }); });
  var rows = Object.keys(CAPTURE_!.rows).map(Number);
  if ((rows.length || CAPTURE_!.del.length) && !CAPTURE_!.grid[SYNC_ROWS]) {
    var sh = ss_().getSheetByName(SYNC_ROWS)!, w = sh.getLastColumn();
    var head = sh.getRange(1, 1, 1, w).getValues()[0];
    var put = rows.filter(function (r) { return r <= sh.getLastRow(); })
      .map(function (r) { return sh.getRange(r, 1, 1, w).getValues()[0].map(enc_); })
      .filter(function (r) { return r[0]; });
    ops.push({ t: 'rows', sheet: SYNC_ROWS, head: head, put: put, del: CAPTURE_!.del });
  }
  var app: Dict = {};
  CAPTURE_!.append.forEach(function (a) { (app[a.sheet] = app[a.sheet] || []).push(a.row); });
  Object.keys(app).forEach(function (n) { ops.push({ t: 'append', sheet: n, rows: app[n] }); });
  return ops;
}

// ---------- 把 Cloudflare 的修改寫進試算表 ----------
function fmtOf_(v: Cell) { return v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : typeof v === 'number' ? '0.##########' : typeof v === 'boolean' ? 'General' : '@'; }
function sheetFor_(name: string) {
  var sh = ss_().getSheetByName(name);
  if (!sh) sh = ss_().insertSheet(name);
  return sh;
}
function writeGrid_(sh: Sheet, grid: Grid) {
  var w = grid.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
  if (!w) return;
  grid = grid.map(function (r) { var x = r.map(dec_); while (x.length < w) x.push(''); return x; });
  widen_(sh, w);
  tall_(sh, grid.length);
  var last = Math.max(sh.getLastRow(), 1), lastC = Math.max(sh.getLastColumn(), 1);
  if (last > grid.length) sh.getRange(grid.length + 1, 1, last - grid.length, lastC).clearContent();
  if (lastC > w) sh.getRange(1, w + 1, grid.length, lastC - w).clearContent();
  var rg = sh.getRange(1, 1, grid.length, w);
  rg.setNumberFormats(grid.map(function (r) { return r.map(fmtOf_); }));
  rg.setValues(grid);
}
/** 最近抄過的版本（每一筆紀錄、每一張表）：比較舊的晚到就略過。快取用不了時照樣抄，不能因此卡住。 */
function seenVer_(ids: string[]) {
  var out: Dict = {};
  try {
    var c = CacheService.getScriptCache();
    for (var i = 0; i < ids.length; i += 100) {
      var got = c.getAll(ids.slice(i, i + 100).map(function (k) { return 'mr_' + k; }));
      Object.keys(got).forEach(function (k) { out[k.slice(3)] = Number(got[k]) || 0; });
    }
  } catch (e) {}
  return out;
}
function saveVer_(ids: string[], ver: number) {
  try {
    var c = CacheService.getScriptCache();
    for (var i = 0; i < ids.length; i += 100) {
      var o: Dict = {};
      ids.slice(i, i + 100).forEach(function (k) { o['mr_' + k] = String(ver); });
      c.putAll(o, 3600);
    }
  } catch (e) {}
}
/** 日曆ID、資料夾ID、網址是 Google 端自己建立後填的，網站可能還不知道：送來的是空白時保留試算表上的，不然會再建一個新日曆。 */
function keepOwn_(sh: Sheet, grid: Grid) {
  if (!sh.getLastRow() || !grid || !grid.length) return;
  sh.getRange(1, 1, sh.getLastRow(), 3).getValues().forEach(function (r) {
    if (!/(ID|^網址)$/.test(String(r[0])) || r[1] === '') return;
    var mine = grid.filter(function (g) { return String(g[0]) === String(r[0]); })[0];
    if (!mine) grid.push([r[0], r[1], r[2] == null ? '' : r[2]]);
    else if (mine[1] === '' || mine[1] == null) mine[1] = r[1];
  });
}
function applyOps_(ops: Op[]) {
  var p = props_();
  ops.forEach(function (op: any) {
    var sh = sheetFor_(op.sheet);
    if (op.t === 'grid') {
      var vk = 'mv:' + op.sheet, last = Math.max(Number(p.getProperty(vk) || 0), seenVer_([op.sheet])[op.sheet] || 0);
      if (op.ver && op.ver < last) return;                       // 比較舊的同步晚到：略過
      if (op.sheet === SETTINGS_SHEET) keepOwn_(sh, op.grid);
      writeGrid_(sh, op.grid || []);
      if (op.ver) p.setProperty(vk, String(op.ver));
    } else if (op.t === 'rows') {
      var head = (op.head || []).map(function (h: any) { return String(h).replace(/\s+/g, ''); });
      var w = Math.max(sh.getLastColumn(), 1);
      var H = sh.getLastRow() ? sh.getRange(1, 1, 1, w).getValues()[0].map(function (h) { return String(h).replace(/\s+/g, ''); }) : [];
      var add = head.filter(function (h: any) { return h && H.indexOf(h) < 0; });
      if (!H.filter(String).length) { H = head.slice(); widen_(sh, H.length); sh.getRange(1, 1, 1, H.length).setValues([H]); }
      else if (add.length) { widen_(sh, H.length + add.length); sh.getRange(1, H.length + 1, 1, add.length).setValues([add]); H = H.concat(add); }
      var n = sh.getLastRow(), keys = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
      // 剛存的不會變回舊的，刪掉的也不會再出現
      var all = (op.put || []).map(function (r: any) { return String(r[0]); }).concat((op.del || []).map(String), op.sheet), seen = op.ver ? seenVer_(all) : {};
      var late = function (id: string) { return op.ver < (seen[id] || 0); };
      (op.put || []).forEach(function (row: any) {
        if (late(String(row[0]))) return;
        var vals = H.map(function (h) { var i = head.indexOf(h); return i < 0 ? '' : dec_(row[i]); });
        var at = keys.indexOf(String(row[0]));
        var r = at >= 0 ? at + 2 : sh.getLastRow() + 1;
        if (at < 0) keys.push(String(row[0]));
        tall_(sh, r);
        var rg = sh.getRange(r, 1, 1, H.length);
        rg.setNumberFormats([vals.map(fmtOf_)]);
        rg.setValues([vals]);
      });
      (op.del || []).filter(function (k: any) { return !late(String(k)); }).map(function (k: any) { return keys.indexOf(String(k)); }).filter(function (i: number) { return i >= 0; })
        .sort(function (a: any, b: any) { return b - a; }).forEach(function (i: number) { sh.deleteRow(i + 2); keys.splice(i, 1); });
      if (op.ver) saveVer_(all.filter(function (id: any) { return !late(id); }), op.ver);              // 只會往上加，晚到的不能把版本拉回去
    } else if (op.t === 'append') {
      (op.rows || []).forEach(function (r: any) { sh.appendRow(r.map(dec_)); });
    }
  });
  bumpCache_();
}

// ---------- 試算表上的修改送到 Cloudflare ----------
function pushOps_(ops: Op[]) {
  var c = workerConf_();
  if (!c.url || !c.key || !ops.length) return null;
  var res = UrlFetchApp.fetch(c.url.replace(/\/+$/, '') + '/sync', {
    method: 'post', contentType: 'text/plain;charset=utf-8', muteHttpExceptions: true,
    payload: JSON.stringify({ key: c.key, ops: ops })
  });
  if (res.getResponseCode() >= 300) throw new Error('sync_failed:' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText());
}
/** 可安裝觸發：有人在試算表上編輯。 */
function onSheetEdit(e: GoogleAppsScript.Events.SheetsOnEdit) {
  var c = workerConf_();
  if (!c.url) return;
  var sh = e && e.range && e.range.getSheet(), name = sh && sh.getName();
  if (!name) return;
  if (name === STAFF_SHEET) { try { hashPlain_(); } catch (err) {} }
  if (SYNC_GRID.indexOf(name) >= 0) pushOps_([{ t: 'grid', sheet: name, grid: gridOf_(name) }]);
  else if (name === SYNC_ROWS) {
    var w = sh.getLastColumn(), head = sh.getRange(1, 1, 1, w).getValues()[0], r0 = Math.max(2, e.range.getRow()), r1 = Math.min(e.range.getLastRow(), sh.getLastRow());
    if (e.range.getRow() === 1) return pushOps_([{ t: 'grid', sheet: name, grid: gridOf_(name) }]);
    var put = r1 >= r0 ? sh.getRange(r0, 1, r1 - r0 + 1, w).getValues().map(function (r) { return r.map(enc_); }).filter(function (r) { return r[0]; }) : [];
    pushOps_([{ t: 'rows', sheet: name, head: head, put: put, del: [] }]);
  }
}
/** 可安裝觸發：插入／刪除列、改工作表名稱等結構變動，整份重送。 */
function onSheetChange(e: GoogleAppsScript.Events.SheetsOnChange) {
  if (!(e && e.source && typeof e.source.getId === 'function')) return;
  bumpCache_();
  var c = workerConf_();
  if (!c.url) return;
  var type = e.changeType;
  if (type === 'EDIT' || type === 'FORMAT') return;                 // 一般編輯由 onSheetEdit 處理
  // 只重送設定類的表；填寫紀錄以網站為主，不在這裡整份覆蓋（要重送請到系統設定按「重新同步」）
  pushOps_(SYNC_GRID.map(function (n) { return { t: 'grid', sheet: n, grid: gridOf_(n) }; }));
}
/** 把整份資料送到 Cloudflare（第一次連接、或按「重新同步」）。 */
function pushAll_(withLogs: boolean) {
  var ops: Op[] = SYNC_GRID.concat([SYNC_ROWS]).concat(withLogs ? SYNC_APPEND : []).map(function (n) { return { t: 'grid', sheet: n, grid: gridOf_(n) }; });
  ops.push({ t: 'kv', k: 'sessSecret', v: secret_() });   // 同一把登入簽章：已登入的人不用重新登入
  return pushOps_(ops);
}

// ---------- 系統設定頁：連接 Cloudflare ----------
/** 系統管理員：設定 Cloudflare 網址與同步金鑰，送出整份資料，並安裝同步用的觸發。 */
function connectWorker(o: Input) {
  guard_('connectWorker');
  o = o || {};
  var url = String(o.url || '').trim().replace(/\/+$/, ''), key = String(o.key || '').trim() || workerConf_().key;
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[\w.-]*)*$/i.test(url) || /^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url)) throw new Error('bad_setting');
  if (key.length < 20) throw new Error('bad_setting');
  props_().setProperty('workerUrl', url);
  props_().setProperty('syncKey', key);
  var res = pushAll_(true);
  installSyncTriggers_();
  log_('連接 Cloudflare', url, '');
  return { ok: true, url: url, pushed: res };
}
function installSyncTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'onSheetEdit' || t.getHandlerFunction() === 'onSheetChange') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(ss_()).onEdit().create();
  ScriptApp.newTrigger('onSheetChange').forSpreadsheet(ss_()).onChange().create();
}
