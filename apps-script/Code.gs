/**
 * 例行表單系統：Google Apps Script 網站後端（綁定在「例行表單系統」試算表上）
 *
 * 工作表：
 *   表單清單   263 張表的主檔（序號、週期、其他週期、評鑑項次、表單名稱、負責單位、督促協助單位、導入系統…）
 *              系統會在右邊自動補上「啟用填寫、欄位設定、範本檔ID、輸出格式」四欄
 *   員工       同仁與帳號（帳號、密碼、系統職位、Email…；密碼填完自動加密，試算表不留原密碼）
 *   系統職位   各職位說明（給人看的）
 *   指派       （選填）某張表指定由誰填、誰審，優先於「負責單位」自動對應
 *   填寫紀錄   每一期／每一筆填寫內容（JSON）
 *   設定       通知方式、提醒天數、輸出資料夾等
 *   修改紀錄   稽核軌跡
 *   提醒紀錄   寄過的 Email、日曆同步紀錄
 *
 * 權限全部在伺服器端判斷：網頁只拿得到登入者看得到的資料。
 */
var APP_TITLE = '例行表單系統';
var CHUNK = 45000;                 // 儲存格上限 50,000 字，JSON 分段存

// 共用元件檔（UiKit.html）嵌入頁面用；Index.html 寫 <?!= include('UiKit') ?>
function include(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

function doGet() {
  var t = HtmlService.createTemplateFromFile('Index');
  t.logo = LOGO_B64;
  t.appVersion = APP_VERSION_;
  return t.evaluate()
    .setTitle(APP_TITLE)
    .setFaviconUrl('https://wayx112.github.io/AutoFill-Forms/favicon.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * JSON API：body 是 JSON 字串，Content-Type text/plain。
 * {fn:'login', args:[帳號, 密碼]} 或 {fn:<api 名稱>, tok:<登入憑證>, args:[...]}，回傳 {res} 或 {err}。
 * 權限判斷和 google.script.run 走的 api() 完全一樣。接上 Cloudflare 之後這裡只收帶金鑰的內部呼叫（見 closed_）。
 */
function doPost(e) {
  var out;
  try {
    var q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (q.key) return ContentService.createTextOutput(JSON.stringify(syncPost_(q))).setMimeType(ContentService.MimeType.JSON);
    out = { res: publicCall_(q) };
  } catch (err) {
    out = { err: String(err && err.message || err).replace(/^Error:\s*/, '') };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- 試算表小工具 ----------
var MEMO_ = {};
function ss_() { return MEMO_.ss || (MEMO_.ss = SpreadsheetApp.getActiveSpreadsheet()); }
/** 取得工作表，沒有就建立並寫入標題列；標題缺的欄位補在最右邊。回傳 {sh, col:{標題:欄號}, w}。
 *  讀取型的網頁呼叫會先找快取（見下方「讀取快取」），找到就連試算表都不用開。 */
function table_(name, head) {
  var key = 'tbl_' + name;
  if (MEMO_[key]) return MEMO_[key];
  var g = cacheGrid_(name);
  if (g) {
    var CH = g[0];
    if (!(head || []).some(function (c) { return CH.indexOf(c) < 0; })) return (MEMO_[key] = tableObj_(name, null, CH, g));
  }
  var sh = ss_().getSheetByName(name);
  if (!sh) {
    sh = ss_().insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  var w = Math.max(sh.getLastColumn(), 1);
  var H = sh.getRange(1, 1, 1, w).getValues()[0].map(function (h) { return String(h).replace(/\s+/g, ''); });
  var miss = (head || []).filter(function (c) { return H.indexOf(c) < 0; });
  if (miss.length) {
    var max = sh.getMaxColumns(), need = H.length + miss.length;
    if (need > max) sh.insertColumnsAfter(max, need - max);
    sh.getRange(1, H.length + 1, 1, miss.length).setValues([miss]).setFontWeight('bold');
    H = H.concat(miss);
    bumpCache_();
  }
  return (MEMO_[key] = tableObj_(name, sh, H, null));
}
function tableObj_(name, sh, H, grid) {
  var col = {};
  H.forEach(function (h, i) { if (h && !(h in col)) col[h] = i + 1; });
  var t = { name: name, col: col, w: H.length, head: H, grid: grid, lazy: grid ? grid.lazy || null : null, _sh: sh };
  // 工作表物件用到才開（從快取來的時候通常用不到）
  Object.defineProperty(t, 'sh', { get: function () { var s = t._sh || (t._sh = ss_().getSheetByName(name)); return CAPTURE_ ? capSheet_(s, name) : s; } });
  return t;
}
/** 讀整張表成物件陣列（_row＝列號）。快取裡的資料只用第一次，之後（例如寫入後重讀）一律讀試算表。 */
function rows_(t, lazyCols) {
  var data;
  if (t.grid) { data = t.grid.slice(1); t.grid = null; }
  else {
    // lazyCols：很大的欄（填寫紀錄的內容）如果都排在最右邊，就不讀，要用時再讀單列
    var n = t.sh.getLastRow(), w = t.w, cut = (lazyCols || []).map(function (h) { return t.col[h] || 0; });
    var first = Math.min.apply(null, cut.length ? cut : [0]);
    if (first > 1 && cut.every(function (c) { return c >= first; }) && t.head.slice(first - 1).every(function (h) { return !h || lazyCols.indexOf(h) >= 0; })) {
      w = first - 1; t.lazy = lazyCols;
    }
    // 在 Cloudflare 上整張表一起讀時本來就沒有內容欄（shim.js 只先讀用得到的那幾列），欄位不在最右邊也一樣要用時再讀
    if (first > 0 && cache_().off) t.lazy = lazyCols;
    data = n < 2 ? [] : t.sh.getRange(2, 1, n - 1, w).getValues();
    if (CACHE_ON_) cachePutGrid_(t.name, [t.head].concat(data));
  }
  var H = t.head, m = H.length;
  return data.map(function (r, i) {
    var o = { _row: i + 2 };
    for (var j = 0; j < m; j++) { var h = H[j], v = r[j]; if (h) o[h] = v == null ? '' : v; }
    return o;
  });
}

// ---------- 讀取快取 ----------
// 每次開網頁都要讀員工、表單清單、填寫紀錄等好幾張工作表，每張要 0.1–0.3 秒。
// 讀過就把整張表放進 CacheService（伺服器記憶體），10 分鐘內再讀直接拿；
// 只有「讀取型」的網頁呼叫會用快取，存檔、審核、排程等寫入一律讀試算表最新資料，
// 寫完（或有人直接在試算表上改）就換版本號，舊快取全部作廢。
var CACHE_ON_ = false;
var CACHE_TTL = 600;
var CACHE_PIECE = 30000;              // 每段字數（快取單筆上限 100KB）
var CACHE_MAX_PIECES = 30;
var CACHE_SKIP = { '修改紀錄': 1, '提醒紀錄': 1, '日曆事件': 1 };
var CACHE_LAZY = { '填寫紀錄': ['內容', '內容2', '內容3', '內容4'] };   // 這些欄太大，不放快取，要用時再讀
function cache_() { return MEMO_.cache || (MEMO_.cache = CacheService.getScriptCache()); }
function cacheVer_() {
  if (MEMO_.ver) return MEMO_.ver;
  var v = cache_().get('dv');
  if (!v) { v = String(Date.now()); cache_().put('dv', v, 21600); }
  return (MEMO_.ver = v);
}
/** 可安裝觸發：試算表結構有變（插入／刪除列等）。 */
function onSheetChange() { bumpCache_(); }
/** 資料有變：讓所有快取失效（若有設定 WORKER_URL 與 SYNC_KEY，一併通知 Cloudflare Worker 清除邊緣快取）。 */
function bumpCache_() {
  try { CacheService.getScriptCache().put('dv', String(Date.now()) + String(Math.random()).slice(2, 6), 21600); } catch (e) {}
  MEMO_.ver = null;
}
function cacheKey_(name) { return 'g' + cacheVer_() + ':' + name; }
function cacheGrid_(name) {
  if (!CACHE_ON_ || CACHE_SKIP[name]) return null;
  try {
    var c = cache_(), k = cacheKey_(name), n = Number(c.get(k) || 0);
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push(k + ':' + i);
    var got = c.getAll(keys), s = '';
    for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; s += got[keys[j]]; }
    var g = JSON.parse(s, function (key, v) { return v && typeof v === 'object' && '$d' in v ? new Date(v.$d) : v; });
    var lazy = CACHE_LAZY[name];
    if (lazy) g.lazy = lazy;
    return g;
  } catch (e) { return null; }
}
function cachePutGrid_(name, g) {
  if (!CACHE_ON_ || CACHE_SKIP[name] || cache_().off) return;     // off：在 Cloudflare 上不用快取，不必把整張表轉成文字
  try {
    var lazy = CACHE_LAZY[name], drop = lazy ? lazy.map(function (h) { return g[0].indexOf(h); }).filter(function (i) { return i >= 0; }) : [];
    var s = JSON.stringify(g.map(function (r, ri) {
      return r.map(function (v, ci) {
        if (ri && drop.indexOf(ci) >= 0) return null;
        return v instanceof Date ? { $d: v.getTime() } : v;
      });
    }));
    var n = Math.ceil(s.length / CACHE_PIECE);
    if (n > CACHE_MAX_PIECES) return;
    var k = cacheKey_(name), o = {};
    for (var i = 0; i < n; i++) o[k + ':' + i] = s.slice(i * CACHE_PIECE, (i + 1) * CACHE_PIECE);
    o[k] = String(n);
    cache_().putAll(o, CACHE_TTL);
  } catch (e) {}
}
function tz_() { return MEMO_.tz || (MEMO_.tz = Session.getScriptTimeZone()); }
function str_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd HH:mm');
  return String(v == null ? '' : v).trim();
}
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function now_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm:ss'); }
function props_() { return PropertiesService.getScriptProperties(); }
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------- 設定 ----------
var SETTINGS_SHEET = '設定';
var SETTING_DEFAULTS = {
  '機構名稱': '嘉義縣私立雙福寶佛門老人長期照顧中心',
  '通知方式': '日曆',            // 日曆／Email／兩者／關閉
  '提前提醒天數': '3',
  '逾期通知主管天數': '3',
  '每日提醒時間': '7',           // 每天幾點跑逾期檢查（0–23）
  '日曆ID': '',                  // 空白＝第一次同步時自動建立「例行表單提醒」日曆
  '輸出資料夾ID': '',            // 空白＝在試算表所在資料夾建立「例行表單輸出」
  '附件資料夾ID': '',
  '範本資料夾ID': '1F385Gm7grPSxvXeUl_lDIyX_Y0PvoSOk',
  '院區清單': '民雄、大林、虎尾、斗南',
  '啟用日期': '',                // 從這天開始計算待辦（空白＝第一次開啟的日期）
  '網址': '',
  '凱琳表單也提醒': '是',         // 是＝凱琳已有的表也發日曆與待辦提醒
  '表單頁顯示凱琳表單': '否',     // 是＝表單頁也列出凱琳已有的表（只提醒，不能在這裡填）
  '顯示全部打勾按鈕': '是',       // 是＝檢查表、打勾表格上顯示「全部正常」「空白的全部打 ✓」
  '全部欄位必填': '否',           // 是＝除了備註欄，其他欄位都必填
  '按鈕留白': '否',              // 是＝按鈕與選項的文字和邊緣之間留多一點空間
  '日曆通知': '是'               // 否＝關閉所有 Google 日曆提醒（已建立的事件會在下次同步時移除）
};
var SETTING_NOTES = {
  '表單頁顯示凱琳表單': '是＝表單頁也列出凱琳已有的表（只提醒，不能在這裡填）',
  '顯示全部打勾按鈕': '是＝檢查表上顯示「全部正常」，打勾表格上顯示「空白的全部打 ✓」',
  '全部欄位必填': '是＝除了備註欄，其他欄位都必填（送審時檢查）',
  '按鈕留白': '是＝按鈕、選項、分段鈕的文字兩側留空，比較不擠',
  '管理者審核需他人複核': '管理員核可後，需另一位管理員複核',
  '關閉審核': '是＝送出就定案，不需要審核；審核頁與待辦隱藏',
  '通知方式': '日曆／Email／兩者／關閉',
  '提前提醒天數': 'Email 提醒：應完成日前幾天先提醒（每日表不提醒）',
  '逾期通知主管天數': '逾期超過幾天另外通知審核主管',
  '日曆ID': '空白＝自動建立「例行表單提醒」日曆',
  '輸出資料夾ID': '空白＝在試算表所在資料夾自動建立「例行表單輸出」',
  '啟用日期': '從這天開始計算待辦，之前的期別不算逾期',
  '院區清單': '人員頁可選的院區，用「、」分隔'
};
function settings_() {
  if (MEMO_.settings) return MEMO_.settings;
  var t = table_(SETTINGS_SHEET, ['項目', '值', '說明']), out = {}, have = {};
  rows_(t).forEach(function (r) { var k = str_(r['項目']); if (k) { have[k] = 1; out[k] = str_(r['值']); } });
  var add = Object.keys(SETTING_DEFAULTS).filter(function (k) { return !have[k]; });
  if (add.length) {
    if (!have['啟用日期']) SETTING_DEFAULTS['啟用日期'] = today_();
    var vals = add.map(function (k) { out[k] = SETTING_DEFAULTS[k]; return [k, SETTING_DEFAULTS[k], SETTING_NOTES[k] || '']; });
    t.sh.getRange(t.sh.getLastRow() + 1, 1, vals.length, 3).setNumberFormat('@').setValues(vals);
    bumpCache_();
  }
  return (MEMO_.settings = out);
}
function setting_(k) { return settings_()[k] || ''; }
function saveSetting_(k, v) {
  var t = table_(SETTINGS_SHEET, ['項目', '值', '說明']);
  settings_();
  var r = rows_(t).filter(function (x) { return str_(x['項目']) === k; })[0];
  if (r) t.sh.getRange(r._row, 2).setNumberFormat('@').setValue(String(v));
  else t.sh.appendRow([k, String(v), '']);
  MEMO_.settings[k] = String(v);
}

// ---------- 修改紀錄 ----------
var LOG_SHEET = '修改紀錄';
function log_(action, target, detail) {
  try {
    var t = table_(LOG_SHEET, ['時間', '帳號', '姓名', '動作', '對象', '說明']);
    t.sh.appendRow([now_(), SESSION_ ? SESSION_.id : '(系統)', SESSION_ ? SESSION_.name : '', action, target, String(detail || '').slice(0, 2000)]);
  } catch (e) {}
}
function getLog(n) {
  need_(LV.系統管理員);
  var t = table_(LOG_SHEET, ['時間', '帳號', '姓名', '動作', '對象', '說明']);
  var last = t.sh.getLastRow();
  n = Math.min(Number(n) || 200, 1000);
  if (last < 2) return [];
  var from = Math.max(2, last - n + 1);
  return t.sh.getRange(from, 1, last - from + 1, 6).getValues().reverse().map(function (r) { return r.map(str_); });
}

/** 網頁呼叫：登入、首次登入、其他一律走 api()。 */
function publicCall_(q) {
  return q.fn === 'login' ? login.apply(null, (q.args || []).slice(0, 2))
    : q.fn === 'firstLogin' ? firstLogin.apply(null, (q.args || []).slice(0, 3))
    : api(q.tok, q.fn, q.args);
}
/**
 * 接上 Cloudflare 之後，網站只走 Cloudflare，這個 Google 網址不再接受登入和讀寫：
 * 這裡的登入錯誤次數和 Cloudflare 分開算，等於能多試密碼；寫進試算表的資料網站也看不到。
 * Cloudflare 帶金鑰轉來的（syncPost_）照常；這份程式在 Cloudflare 上跑時沒有 workerUrl，不會擋。
 */
var FROM_WORKER_ = false;
function closed_() { if (!FROM_WORKER_ && workerConf_().url) throw new Error('moved'); }

// ---------- 網頁 API：所有呼叫都經過 api()，先驗證登入身分 ----------
// 用函式回傳（不是頂層物件）：Apps Script 依檔案順序載入，頂層物件引用其他檔案的函式會找不到
function apiTable_() { return {
  boot: boot, myTodo: myTodo, listForms: listForms, openForm: openForm, openRecord: openRecord,
  newRecord: newRecord, saveRecord: saveRecord, reviewRecord: reviewRecord, deleteRecord: deleteRecord,
  listRecords: listRecords, reviewQueue: reviewQueue, reviewHistory: reviewHistory, overview: overview, exportRecord: exportRecord,
  exportMonth: exportMonth, uploadFile: uploadFile, uploadTemplate: uploadTemplate, parseTemplateSchema: parseTemplateSchema,
  listAccounts: listAccounts, listStaffPage: listStaffPage, listDuties: listDuties, saveDuty: saveDuty, renameDuty: renameDuty, saveAccount: saveAccount, issueFirstCode: issueFirstCode, resetToFirstLogin: resetToFirstLogin, changePassword: changePassword,
  getSettings: getSettings, saveSettings: saveSettings, syncCalendar: syncCalendar, installTriggers: installTriggers,
  getLog: getLog, listFormConfig: listFormConfig, saveFormConfig: saveFormConfig, connectWorker: connectWorker,
  getFieldRules: getFieldRules, saveFieldRules: saveFieldRules,
  getFormSchema: getFormSchema, saveFormSchema: saveFormSchema,
  addFormItem: addFormItem, deleteFormItem: deleteFormItem
}; }
/** 只讀資料的呼叫：可以用快取。其他呼叫（存檔、審核、設定…）讀最新資料，做完讓快取失效。 */
var READ_FNS = { boot: 1, myTodo: 1, listForms: 1, openForm: 1, openRecord: 1, newRecord: 1, listRecords: 1, reviewQueue: 1, reviewHistory: 1, overview: 1,
                 listAccounts: 1, listStaffPage: 1, listDuties: 1, getSettings: 1, getLog: 1, listFormConfig: 1 };
function api(tok, fn, args) {
  closed_();
  var table = apiTable_();
  if (!Object.prototype.hasOwnProperty.call(table, fn)) throw new Error('bad_fn');
  var read = READ_FNS[fn] === 1;
  CACHE_ON_ = read;
  SESSION_ = session_(tok);
  if (!SESSION_) throw new Error('need_login');
  try { return table[fn].apply(null, args || []); }
  finally { if (!read) bumpCache_(); }
}
/** 登入後第一次載入：身分、選單、設定摘要。withTodo＝順便帶回首頁待辦（開網頁少一趟來回）。 */
function boot(withTodo) {
  var s = SESSION_;
  var out = {
    who: { id: s.id, name: s.name, role: s.role, level: s.level, titles: s.titles },
    org: setting_('機構名稱'),
    opts: fillOpts_(),
    can:{ review: s.level >= LV.副主任 && !reviewOff_(), overview: s.level >= LV.主任, admin: s.level >= LV.系統管理員 },
    today: today_()
  };
  out.aliases = {};   // 網址用的表單代號（序號 → 代號），只含這個人看得到的表
  forms_().forEach(function (f) { if (f.sys && canSee_(f)) out.aliases[f.no] = formAlias_(f.no); });
  if (withTodo) out.todo = myTodo();
  return out;
}
