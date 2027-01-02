/**
 * 網頁 API 的唯一入口。契約（參數、回傳、錯誤碼）見專案根目錄的 API.md。
 *
 * 請求：POST，body 是 JSON 字串（Content-Type text/plain）
 *   {fn:'login', params:{id, pw}}
 *   {fn:<名稱>, tok:<登入憑證>, params:{…}}      具名參數
 *   {fn:<名稱>, tok:<登入憑證>, args:[…]}        舊版位置參數，新前端上線前保留
 * 回傳：{res} 或 {err, code, msg, detail}
 *
 * Apps Script 的 doPost 和 Cloudflare Worker（worker/src/index.ts）共用這裡的登記表、權限檢查與錯誤碼。
 */

/** 不用登入就能呼叫。 */
function publicTable_(): Dict<ApiSpec> { return {
  login: { run: login, p: ['id', 'pw'] },
  firstLogin: { run: firstLogin, p: ['id', 'code', 'pw'] }
}; }

/**
 * 登入後的 API。新增 API 一律在這裡登記：
 *   run   執行的函式
 *   p     具名參數對應到函式的第幾個參數；沒寫＝整個 params 物件當第一個參數
 *   read  1＝只讀，可以用快取；其他呼叫讀最新資料，做完讓快取失效
 *   perm  需要的權限（陣列＝有其中一個就可以）；null＝登入即可，或函式內依「哪張表、哪筆紀錄」判斷
 * 用函式回傳（不是頂層物件）：Apps Script 依檔案順序載入，頂層物件引用其他檔案的函式會找不到。
 */
function apiTable_(): Dict<ApiSpec> { return {
  // 首頁、個人
  boot: { run: boot, p: ['withTodo'], read: 1, perm: null },
  myTodo: { run: myTodo, p: [], read: 1, perm: null },
  changePassword: { run: changePassword, p: ['oldPw', 'newPw'], perm: null },
  logout: { run: logout, p: [], perm: null },
  // 表單中心、填寫頁
  listForms: { run: listForms, p: [], read: 1, perm: null },
  openForm: { run: openForm, p: ['no', 'campus'], read: 1, perm: null },
  myRecords: { run: myRecords, p: [], read: 1, perm: null },
  listRecords: { run: listRecords, p: ['no', 'campus'], read: 1, perm: null },
  // 網站啟用前的舊檔案：這裡只看權限，檔案清單由 Cloudflare 補（worker/src/old.ts）
  oldForms: { run: oldForms, p: [], read: 1, perm: 'records.old' },
  oldFiles: { run: oldFiles, p: ['no'], read: 1, perm: 'records.old' },
  openRecord: { run: openRecord, read: 1, perm: null },
  newRecord: { run: newRecord, p: ['no', 'campus'], read: 1, perm: null },
  saveRecord: { run: saveRecord, perm: null },
  deleteRecord: { run: deleteRecord, p: ['id', 'rev'], perm: null },
  recordChanges: { run: recordChanges, p: ['id'], read: 1, perm: null },
  uploadFile: { run: uploadFile, perm: null },
  exportRecord: { run: exportRecord, p: ['id', 'fmt'], perm: 'records.export' },
  exportMonth: { run: exportMonth, p: ['no', 'ym', 'fmt', 'campus'], perm: 'records.export' },
  // 審核（沒有審核權的人，清單回空陣列）
  reviewQueue: { run: reviewQueue, p: [], read: 1, perm: null },
  reviewHistory: { run: reviewHistory, p: [], read: 1, perm: null },
  reviewRecord: { run: reviewRecord, p: ['id', 'ok', 'comment', 'marks', 'rev'], perm: null },
  approveMany: { run: approveMany, perm: 'review.bulk' },
  // 總覽
  overview: { run: overview, p: ['campus'], read: 1, perm: 'overview.view' },
  // 管理 › 人員
  listAccounts: { run: listAccounts, p: [], read: 1, perm: 'staff.view' },
  listStaffPage: { run: listStaffPage, p: [], read: 1, perm: 'staff.view' },
  saveAccount: { run: saveAccount, perm: 'staff.edit' },
  deleteAccount: { run: deleteAccount, perm: 'staff.edit' },
  issueFirstCode: { run: issueFirstCode, p: ['ref'], perm: 'staff.edit' },
  resetToFirstLogin: { run: resetToFirstLogin, p: ['ref'], perm: 'staff.password' },
  // 管理 › 職務負責人
  listDuties: { run: listDuties, p: [], read: 1, perm: ['duties.manage', 'forms.manage'] },
  saveDuty: { run: saveDuty, perm: 'duties.manage' },
  renameDuty: { run: renameDuty, perm: 'duties.manage' },
  addDuty: { run: addDuty, perm: 'duties.manage' },
  deleteDuty: { run: deleteDuty, perm: 'duties.manage' },
  // 管理 › 表單
  listFormConfig: { run: listFormConfig, p: [], read: 1, perm: 'forms.manage' },
  saveFormConfig: { run: saveFormConfig, perm: 'forms.manage' },
  saveFormTag: { run: saveFormTag, perm: 'forms.manage' },
  saveTagColors: { run: saveTagColors, perm: 'forms.manage' },
  saveReviewers: { run: saveReviewers, perm: 'forms.manage' },
  addFormItem: { run: addFormItem, perm: 'forms.manage' },
  deleteFormItem: { run: deleteFormItem, perm: 'forms.delete' },
  getFieldRules: { run: getFieldRules, p: ['no'], read: 1, perm: 'forms.manage' },
  saveFieldRules: { run: saveFieldRules, perm: 'forms.manage' },
  getFormSchema: { run: getFormSchema, p: ['no'], read: 1, perm: 'forms.manage' },
  saveFormSchema: { run: saveFormSchema, perm: 'forms.manage' },
  uploadTemplate: { run: uploadTemplate, perm: 'forms.manage' },
  parseTemplateSchema: { run: parseTemplateSchema, p: ['no'], perm: 'forms.manage' },
  // 管理 › 操作紀錄、系統設定
  getLog: { run: getLog, p: ['n'], read: 1, perm: 'logs.view' },
  // 還原某一次修改：需要的權限和原本做那件事一樣，在 undoPlan_ 裡檢查
  undoInfo: { run: undoInfo, p: ['id'], read: 1, perm: null },
  undoChange: { run: undoChange, perm: null },
  getSettings: { run: getSettings, p: [], read: 1, perm: 'settings.manage' },
  saveSettings: { run: saveSettings, perm: 'settings.manage' },
  // 每個院區自己的名稱和啟用日期（Campus.ts）
  getCampuses: { run: getCampuses, p: [], read: 1, perm: 'settings.manage' },
  saveCampus: { run: saveCampus, perm: 'settings.manage' },
  saveLoginLook: { run: saveLoginLook, p: ['look'], perm: 'settings.manage' },
  syncCalendar: { run: syncCalendar, p: [], perm: 'settings.manage' },
  installTriggers: { run: installTriggers, p: [], perm: 'settings.manage' },
  // 管理 › 職位權限（只有系統管理員）。connectWorker 會把整份資料和登入密鑰送到指定網址，所以歸在這裡
  getPerms: { run: getPerms, p: [], read: 1, perm: 'perms.manage' },
  savePerms: { run: savePerms, perm: 'perms.manage' },
  connectWorker: { run: connectWorker, perm: 'perms.manage' }
}; }

function own_<T>(o: Dict<T>, k: string) { return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null; }
function isPublic_(fn: string) { return !!own_(publicTable_(), fn); }

/** 把請求的 params（具名）或 args（舊版位置）整理成函式的參數陣列。 */
function argsOf_(fn: string, q: any) {
  var spec = own_(publicTable_(), fn) || own_(apiTable_(), fn);
  if (!spec) throw new Error('bad_fn');
  var a = q.params != null ? q.params : q.args;
  if (a == null) return [];
  if (typeof a !== 'object') throw new Error('bad_request');
  if (Array.isArray(a)) return spec.p ? a.slice(0, spec.p.length) : a.slice(0, 1);
  return spec.p ? spec.p.map(function (k: string) { return a[k]; }) : [a];
}
function callPublic_(fn: string, args: any[]) { return publicTable_()[fn].run.apply(null, args); }

/** 驗證登入身分與這支 API 需要的權限，通過後設定 SESSION_。 */
function authorize_(tok: string, fn: string) {
  var spec = own_(apiTable_(), fn);
  if (!spec) throw new Error('bad_fn');
  SESSION_ = session_(tok)!;
  if (!SESSION_) throw new Error('need_login');
  gate_(spec);
  return SESSION_;
}
function gate_(spec: ApiSpec) {
  if (spec.perm && !([] as string[]).concat(spec.perm).some(can_)) throw new Error('forbidden');
}
/** 上面登記的每個函式，第一行都要呼叫這個，自己檢查登入和權限。 */
function guard_(fn: string) {
  if (!SESSION_) throw new Error('need_login');
  gate_(apiTable_()[fn]);
}
function api(tok: string, fn: string, args: any[]) {
  var spec = own_(apiTable_(), fn);
  closed_();
  if (!spec) throw new Error('bad_fn');
  CACHE_ON_ = spec.read === 1;
  authorize_(tok, fn);
  try { return spec.run.apply(null, args || []); }
  finally { if (!spec.read) bumpCache_(); }
}

/** 網頁呼叫：登入、首次登入、其他一律走 api()。 */
function publicCall_(q: any) {
  closed_();
  var fn = String(q.fn || ''), args = argsOf_(fn, q);
  return isPublic_(fn) ? callPublic_(fn, args) : api(q.tok, fn, args);
}
/**
 * 接上 Cloudflare 之後，網站只走 Cloudflare，這個 Google 網址不再接受登入和讀寫：
 * 這裡的登入錯誤次數和 Cloudflare 分開算，等於能多試密碼；寫進試算表的資料網站也看不到。
 * Cloudflare 帶金鑰轉來的（syncPost_）照常；這份程式在 Cloudflare 上跑時沒有 workerUrl，不會擋。
 */
var FROM_WORKER_ = false;
function closed_() { if (!FROM_WORKER_ && workerConf_().url) throw new Error('moved'); }

function doPost(e: GoogleAppsScript.Events.DoPost) {
  var out, internal = false;
  try {
    var q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!q || typeof q !== 'object') throw new Error('bad_request');
    if (q.key) { internal = keyOk_(q.key); out = syncPost_(q); }
    else out = { res: publicCall_(q) };
  } catch (err) { out = fail_(err, internal); }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- 錯誤碼 ----------
/** 代碼 → 給使用者看的文字。結尾是「：」的，後面接錯誤本身帶的說明。 */
var ERRORS_ = {
  bad_request: '送出的資料格式不正確，請重新整理再試一次。',
  bad_fn: '沒有這個功能，請重新整理取得最新版本。',
  need_login: '登入已過期，請重新登入。',
  forbidden: '沒有權限做這件事。',
  conflict: '你打開之後，內容已經被別人改過。請重新載入再修改。',
  busy: '現在有很多人同時存檔，請稍後再試一次。',
  server_error: '伺服器發生錯誤，請再試一次；還是不行請聯絡系統管理員。',
  bad_login: '帳號或密碼不正確。',
  locked: '錯誤次數太多，請 10 分鐘後再試。',
  no_role: '這個帳號還沒有職位，不能登入。',
  google_off: '還沒有開放用 Google 帳號登入。',
  google_failed: 'Google 登入沒有完成，請再試一次。',
  google_denied: '這個 Google 帳號不能登入，請找系統管理員。',
  google_new: '第一次用這個 Google 帳號登入，請輸入 4 位數代碼。',
  code_id: '請把帳號也填上，和代碼一起確認。',
  wrong_code: '帳號或代碼不正確。',
  expired_code: '代碼過期或錯太多次，要重新產生。',
  bad_pw: '密碼至少 6 個字。',
  no_form: '找不到這張表單。',
  no_schema: '這張表單還沒有建立填寫頁。',
  no_rec: '找不到這筆紀錄，可能已被刪除。',
  need_campus: '請先選是哪個院區的。沒有看到選院區的畫面，請重新整理。',
  no_campus: '找不到這個院區，請重新整理。',
  campus_only: '你只看得到自己的院區，不能把人改到總部或別的院區。',
  no_period: '找不到這一期，可能已經變更週期設定。',
  bad_period: '期別不正確。',
  locked_rec: '這份已核可或正在複核，不能再修改。',
  missing: '還有必填欄位沒填：',
  rule: '有內容不符規定：',
  need_comment: '請寫意見。',
  no_month: '這張表沒有月彙整。',
  undo_old: '這次修改的內容沒有留下來（只保留 180 天），不能還原。',
  undo_same: '現在的內容已經和這次修改之前一樣，不用還原。',
  undo_gone: '這次改的項目已經不在了，不能還原。',
  undo_rec_gone: '這份紀錄已經刪除了。請先從操作紀錄還原「刪除」那一筆。',
  undo_newer: '這份之後又有人改過或審核過。請先還原比較新的那一筆。',
  undo_period: '這一期已經有新的一份紀錄，不能再救回舊的。',
  undo_taken: '這個序號的表單已經在清單裡，不用還原。',
  undo_here: '名單上已經有這個人了，不用還原。',
  undo_missing: '還原後必填欄位會變成空白，請先還原「送審」那一筆：',
  broken_rec: '這份紀錄的內容讀不出來，先不要退回，請通知系統管理員。',
  too_big: '檔案或內容太大（檔案上限 10 MB）。',
  bad_type: '只能上傳照片（JPG、PNG、GIF、WebP、HEIC）或 PDF。',
  no_account: '找不到這個人員，請重新整理。',
  off_duty: '這個人員不在職。',
  self_reset: '不能重設自己的密碼，請找另一位系統管理員。',
  self_delete: '不能刪除自己。',
  gone_id: '這個帳號是已刪除的人用過的，他填過的紀錄還在，請換一個帳號。',
  last_admin: '至少要保留一位在職、有帳號的系統管理員。',
  role_too_high: '只能給比自己低的職位，也不能給自己沒有的權限。',
  bad_role: '系統職位不正確。',
  bad_id: '帳號請用 2–40 個英文字母、數字或 . _ -。',
  dup_id: '這個帳號已經有人用了。',
  need_id: '請先填帳號。',
  bad_name: '請填姓名。',
  bad_email: 'Email 格式不正確。',
  bad_title: '職務名稱不能空白，也不能有空格、頓號、逗號、斜線、括號或問號，最多 30 個字。',
  dup_title: '已經有這個職務了。',
  no_duty: '找不到這個職務，可能已經改名或移除，請重新整理。',
  duty_perm: '這個職務有你沒有的權限，請找系統管理員改。',
  duty_used: '還有表單的負責單位或督促單位是這個職務，不能移除。請先到「表單設定」改掉。',
  no_reviewer: '選的人沒有審核權。請改選別人，或先到「職位權限」開「審核」。',
  no_name: '請填表單名稱。',
  bad_item: '項次代碼格式不對，請填像 A7 這樣的代碼，或留白。',
  bad_tag: '標籤只能選「凱琳」「填寫」「上傳」。',
  dup_item: '已有同名同項次的表單。',
  has_records: '這張表單已有填寫紀錄，不能刪除，請改用「停用」。',
  bad_schema: '表單欄位設定不正確，請檢查區段與欄位代號。',
  rule_bad: '填寫限制不正確：',
  no_tpl: '這張表單還沒有上傳範本。',
  no_parse: '無法從範本解析出欄位。',
  bad_tpl_type: '範本只能是 Word、Excel、PDF 或圖片。',
  no_file: '找不到這個雲端硬碟檔案，或沒有權限開啟。',
  tpl_out: '範本檔不在「範本資料夾」裡。請把檔案移進那個資料夾，或到表單設定重新上傳範本。',
  convert_failed: '範本轉檔失敗，請再試一次。',
  bad_setting: '設定值格式不正確。',
  bad_perm: '沒有這個權限項目，請重新整理。',
  perm_locked: '系統管理員的權限固定，不能修改或分給別的職位。',
  perm_needs: '權限設定不完整：',
  bad_key: '同步金鑰不正確。',
  sync_failed: '同步到 Cloudflare 失敗，請確認網址和金鑰。',
  moved: '這個網址已經停用，請從機構網站進入。',
  gas_only: '這個功能要在 Google 端執行，請稍後再試。',
  gas_not_set: '還沒有設定 Google 端網址，請聯絡系統管理員。',
  gas_bad_reply: 'Google 端沒有正常回應，請稍後再試。'
};
/** 例外 → 回傳內容。err 保留舊格式（例如 'missing:日期、時間'），新前端用 code 判斷、用 msg 顯示。 */
function fail_(e: any, internal?: boolean) {
  var raw = String((e && e.message) || e).replace(/^Error:\s*/, '');
  var m = raw.match(/^([a-z_]+)(?::([\s\S]*))?$/), text = m && own_(ERRORS_, m[1]);
  var code = text ? m![1] : 'server_error';
  if (!text) text = ERRORS_.server_error;
  else if (/：$/.test(text)) text += m![2] || '';
  return { err: code === 'server_error' && !internal ? 'server_error' : raw, code: code, msg: text, detail: (e && e.detail) || null };
}

// ---------- 開站 ----------
/** 登入後第一次載入：身分、權限、設定摘要。withTodo＝順便帶回首頁待辦（開網頁少一趟來回）。 */
function boot(withTodo: any) {
  guard_('boot');
  var s = SESSION_, perms = myPerms_();
  var admin = PERMS_.some(function (p) { return p.group === '管理' && perms[p.key]; });
  var mine = myCampuses_(), hq = isHq_(s);
  if (!seesMain_()) perms['records.old'] = perms['records.folder'] = false;               // 舊檔案和核可存檔的資料夾是第一個院區的
  var out: Dict = {
    who: { id: s.id, name: s.name, role: s.role, roles: s.roles, level: s.level, titles: s.titles, campus: hq ? HQ_ : campusBy_(s) },
    org: hq ? setting_('機構名稱') : campusOrg_(campusBy_(s)),
    // 看得到不只一個院區的人才有：畫面上要能選院區。hq＝總部的人，填表前要先選
    campuses: mine.length > 1 ? mine : null, hq: hq,
    opts: fillOpts_(),
    perms: perms,
    // 主選單要不要顯示；細項看 perms
    can: { review: perms['review.do'] && !reviewOff_(), overview: perms['overview.view'], admin: admin },
    today: today_(),
    features: { flow: true, perms: true, myRecords: true, undo: true }      // 固定都有。只給還沒重新整理的舊畫面看，現在的前端只看 old（worker 補上）
  };
  out.aliases = {};   // 網址用的表單代號（序號 → 代號），只含這個人看得到的表
  forms_().forEach(function (f) { if ((f.sys || f.ready) && canSee_(f)) out.aliases[f.no] = formAlias_(f.no); });
  if (withTodo) out.todo = myTodo();
  return out;
}
