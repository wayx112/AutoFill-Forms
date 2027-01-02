/**
 * 職位權限：每個系統職位能看什麼、做什麼。
 *
 * PERMS_ 是全部權限與預設值；系統管理員在「管理 › 職位權限」頁改過的部分存在「設定」工作表的
 * 「職位權限」一格（JSON，只存和預設不同的項目），所以會跟著既有的同步機制走，不用新增工作表。
 *   - 系統管理員固定擁有全部權限，不能改（避免把自己鎖在外面）。
 *   - 一個人可以有多個職位，權限取聯集。不做個人例外。
 *   - 職務（護理長、志工隊長…）也可以有權限：在「職務負責人」打開「也加到職位權限」，那一格就多一個「職務：名稱」。
 *     職務預設什麼都沒有，只會在職位之外多給；{} ＝已經列在職位權限頁，還沒有勾。
 *   - 這裡管「能做什麼」，「看得到哪些院區」在 Campus.ts，兩邊都要有才行。
 *   - 每次呼叫都重新讀設定判斷；網頁拿到的 perms 只用來決定顯示什麼，不是安全界線。
 */
var PERM_SETTING = '職位權限';
var TOP_ROLE = '系統管理員';
/** lv＝預設從哪個職位等級開始擁有（等級見 Auth.ts 的 LV）；needs＝必須先有的權限（要排在它前面）；locked＝只有系統管理員。 */
var PERMS_: Perm[] = [
  { key: 'forms.fill', group: '表單與紀錄', label: '填寫自己負責的表單', lv: 1 },
  { key: 'records.export', group: '表單與紀錄', label: '輸出 PDF／Word', lv: 1 },
  { key: 'forms.viewAll', group: '表單與紀錄', label: '查看全部表單與紀錄', lv: 3 },
  { key: 'forms.fillAll', group: '表單與紀錄', label: '填寫全部表單（代填）', lv: 3, needs: 'forms.viewAll' },
  { key: 'records.editAny', group: '表單與紀錄', label: '修改待複核、已核可的紀錄', lv: 5, needs: 'forms.viewAll' },
  { key: 'records.deleteAny', group: '表單與紀錄', label: '刪除別人未核可的紀錄', lv: 5, needs: 'forms.viewAll' },
  { key: 'records.old', group: '表單與紀錄', label: '查看以前的紀錄', lv: 3 },
  { key: 'records.folder', group: '表單與紀錄', label: '打開表單的雲端資料夾', lv: 2 },

  { key: 'review.do', group: '審核', label: '審核自己督促的表單', lv: 2 },
  { key: 'review.coedit', group: '審核', label: '審核時代為修改', lv: 2, needs: 'review.do' },
  { key: 'review.all', group: '審核', label: '審核全部表單', lv: 3, needs: 'review.do' },
  { key: 'review.historyAll', group: '審核', label: '查看全部審核紀錄', lv: 3, needs: 'review.do' },
  { key: 'review.campuses', group: '審核', label: '看和審核其他院區的資料', lv: 4, needs: 'review.do' },   // 沒有的人，看、填、審都只限自己院區；院區是「總部」的人不用這一項（Campus.ts）
  { key: 'review.self', group: '審核', label: '審核自己填寫的紀錄', lv: 4, needs: 'review.do' },
  { key: 'review.check', group: '審核', label: '複核', lv: 4, needs: 'review.do' },
  { key: 'review.bulk', group: '審核', label: '一鍵審核（一次核可多份）', lv: 2, needs: 'review.do' },

  { key: 'overview.view', group: '總覽', label: '查看總覽', lv: 3 },

  { key: 'staff.view', group: '管理', label: '查看人員', lv: 5 },
  { key: 'staff.edit', group: '管理', label: '新增、修改人員', lv: 5, needs: 'staff.view' },
  { key: 'staff.password', group: '管理', label: '重設別人的密碼', lv: 5, needs: 'staff.edit' },
  { key: 'duties.manage', group: '管理', label: '管理職務負責人', lv: 5 },
  { key: 'forms.manage', group: '管理', label: '管理表單設定', lv: 5 },
  { key: 'forms.delete', group: '管理', label: '刪除表單項次', lv: 5, needs: 'forms.manage' },
  { key: 'logs.view', group: '管理', label: '查看操作紀錄', lv: 5 },
  { key: 'settings.manage', group: '管理', label: '管理系統設定', lv: 5 },
  { key: 'perms.manage', group: '管理', label: '管理職位權限與資料庫連線', lv: 5, locked: true }
];

function isRole_(x: string) { return Object.prototype.hasOwnProperty.call(LV, x); }
/** 「主任、管理員」→ ['管理員', '主任']（等級高的在前，去掉不認得的）。 */
function parseRoles_(s: string) {
  return String(s || '').split(/[、,，\/\n]+/).map(function (x) { return x.trim(); })
    .filter(function (x, i, a) { return isRole_(x) && a.indexOf(x) === i; })
    .sort(function (a, b) { return LV[b] - LV[a]; });
}

/** 職務在權限表裡的代號。前面加字，才不會和同名的系統職位（主任、副主任）混在一起。 */
var DUTY_ = '職務：';
function dutyKey_(t: string) { return DUTY_ + t; }
/** 一個人的權限從哪裡來：系統職位，加上負責的職務。 */
function keysOf_(a: Who) { return a.roles.concat((a.titles || []).map(dutyKey_)); }
/** 這個職位預設有沒有這項權限；職務預設都沒有。 */
function byDefault_(role: string, p: Perm) { return role === TOP_ROLE || !p.locked && isRole_(role) && LV[role] >= p.lv; }

/** 設定裡和預設不同的項目：{職位: {權限: true/false}}。格式壞掉時當作沒有改過。 */
function permOverrides_() {
  var o = null;
  try { o = JSON.parse(setting_(PERM_SETTING) || '{}'); } catch (e) {}
  return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
}
/** 目前生效的權限表：{職位或「職務：名稱」: {權限: true/false}}。 */
function grants_() {
  if (MEMO_.grants) return MEMO_.grants;
  var over = permOverrides_(), out: Dict = {};
  Object.keys(LV).concat(Object.keys(over).filter(function (k) { return k.indexOf(DUTY_) === 0; })).forEach(function (role) {
    var g: Dict = {}, mine = over[role] || {};
    PERMS_.forEach(function (p) {
      g[p.key] = role !== TOP_ROLE && !p.locked && typeof mine[p.key] === 'boolean' ? mine[p.key] : byDefault_(role, p);
      if (p.needs && !g[p.needs]) g[p.key] = false;
    });
    out[role] = g;
  });
  return (MEMO_.grants = out);
}
/** keys＝職位和職務的代號（keysOf_）。 */
function permits_(keys: string[], key: string) {
  var g = grants_();
  return (keys || []).some(function (k) { var r = own_(g, k); return !!r && r[key] === true; });
}
/** 登入者有沒有這個權限。 */
function can_(key: string) { return !!SESSION_ && permits_(keysOf_(SESSION_), key); }
function need_(key: string) { if (!can_(key)) throw new Error('forbidden'); }
function myPerms_() {
  var o: Dict = {};
  PERMS_.forEach(function (p) { o[p.key] = can_(p.key); });
  return o;
}

function isTop_() { return SESSION_.roles.indexOf(TOP_ROLE) >= 0; }
/** 這些職位、職務裡有沒有自己沒有的權限。 */
function hasMore_(keys: string[]) { return PERMS_.some(function (p) { return permits_(keys, p.key) && !can_(p.key); }); }
/** 系統管理員可以動任何帳號；其他人只能動自己，和職位比自己低、權限也不超過自己的帳號（不然重設對方密碼就能用對方的權限）。 */
function needRank_(a: Acct) {
  if (isTop_() || a.id && a.id === SESSION_.id) return;
  if (a.level >= SESSION_.level || hasMore_(keysOf_(a)) || allCampus_(a) && !allCampus_(SESSION_)) throw new Error('forbidden');
}
/** 系統管理員以外的人，新給的職位要比自己低，也不能帶有自己沒有的權限（避免幫自己升級）。原本就有的職位不算。 */
function checkNewRoles_(next: string[], had: string[]) {
  if (isTop_()) return;
  next.forEach(function (r) {
    if (had.indexOf(r) < 0 && (LV[r] >= SESSION_.level || hasMore_([r]))) throw new Error('role_too_high');
  });
}
/** 系統管理員以外的人，不能動帶有自己沒有的權限的職務：換人、改名、移除都不行（不然把自己加進去就升級了）。 */
function checkDuty_(titles: string[]) { if (!isTop_() && hasMore_(titles.map(dutyKey_))) throw new Error('duty_perm'); }
/** 直接改幾個職務的權限：o＝{代號: {權限: true} 或 null（從職位權限頁拿掉）}。回傳還原用的 {代號: [原本的, 改成的代號]}，沒有變是 null。 */
function putDutyPerms_(o: Input) {
  var over = permOverrides_(), was: any = null;
  Object.keys(o).forEach(function (k) {
    var now = own_(over, k);
    if (JSON.stringify(now) === JSON.stringify(o[k])) return;
    (was = was || {})[k] = [now, revOf_(o[k])];
    if (o[k]) over[k] = o[k]; else delete over[k];
  });
  if (was) { saveSetting_(PERM_SETTING, JSON.stringify(over)); MEMO_.grants = null; }
  return was;
}
/** 職務要不要列在職位權限頁。on 沒給＝不變；拿掉的話，勾好的權限也一起沒了。 */
function listDutyPerm_(title: string, on: any) {
  var k = dutyKey_(title), o: Dict = {};
  if (on == null || !!on === !!own_(permOverrides_(), k)) return null;
  need_('perms.manage');
  o[k] = on ? {} : null;
  return putDutyPerms_(o);
}

// ---------- 版本檢查 ----------
/** 內容的版本代號：內容一樣代號就一樣。 */
function revOf_(x: any) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(x), Utilities.Charset.UTF_8)).slice(0, 12);
}
function conflict_(detail?: any) {
  var e: Error & { detail?: any } = new Error('conflict');
  e.detail = detail || null;
  throw e;
}
/** 前端送來的 rev 和現在的不同＝打開之後有人改過。舊版前端不送 rev，不檢查。 */
function checkRev_(given: any, now: any, detail?: any) { if (given != null && String(given) !== now) conflict_(detail); }

// ---------- 職位權限頁 ----------
function permsRev_() { return revOf_(permOverrides_()); }
function getPerms() {
  guard_('getPerms');
  var g = grants_(), grant: Dict = {}, defaults: Dict = {}, count: Dict = {};
  staff_().forEach(function (a) { if (a.on && a.id) keysOf_(a).forEach(function (r) { count[r] = (count[r] || 0) + 1; }); });
  var roles = Object.keys(LV).concat(Object.keys(g).filter(function (k) { return !isRole_(k); })
    .sort(function (a, b) { return dutyRank_(a.slice(DUTY_.length)) - dutyRank_(b.slice(DUTY_.length)); }));
  roles.forEach(function (r) {
    grant[r] = PERMS_.filter(function (p) { return g[r][p.key]; }).map(function (p) { return p.key; });
    defaults[r] = PERMS_.filter(function (p) { return byDefault_(r, p); }).map(function (p) { return p.key; });
  });
  return {
    rev: permsRev_(),
    roles: roles.map(function (r) {
      var o: Dict = { name: r, level: LV[r] || 0, people: count[r] || 0, locked: r === TOP_ROLE };
      if (!isRole_(r)) o.duty = r.slice(DUTY_.length);
      return o;
    }),
    items: PERMS_.map(function (p) { return { key: p.key, group: p.group, label: p.label, needs: p.needs || '', locked: !!p.locked }; }),
    grant: grant, defaults: defaults
  };
}
/** 儲存：o.grant＝{職位或「職務：名稱」: [權限代號…]}，每個送完整清單；沒送的不變。o.rev 必填。 */
function savePerms(o: Input) {
  guard_('savePerms');
  o = o || {};
  return withLock_(function () {
    MEMO_.settings = null; MEMO_.grants = null;
    if (!o.rev) throw new Error('bad_request');
    checkRev_(o.rev, permsRev_());
    var grant = o.grant;
    if (!grant || typeof grant !== 'object' || Array.isArray(grant)) throw new Error('bad_request');
    var before = grants_(), over = permOverrides_(), log: any[] = [], label: Dict = {}, known: Dict = {}, was: Dict = {};
    PERMS_.forEach(function (p) { label[p.key] = p.label; known[p.key] = p; });
    Object.keys(grant).forEach(function (role) {
      if (!own_(before, role)) throw new Error('bad_role');
      if (role === TOP_ROLE) throw new Error('perm_locked');
      var list = grant[role];
      if (!Array.isArray(list)) throw new Error('bad_request');
      list.forEach(function (k) {
        var p = Object.prototype.hasOwnProperty.call(known, k) ? known[k] : null;
        if (!p) throw new Error('bad_perm');
        if (p.locked) throw new Error('perm_locked');
        if (p.needs && list.indexOf(p.needs) < 0) throw new Error('perm_needs:' + role + '的「' + p.label + '」要先開啟「' + label[p.needs] + '」');
      });
      var diff: Dict = {}, on: string[] = [], off: string[] = [];
      PERMS_.forEach(function (p) {
        if (p.locked) return;
        var want = list.indexOf(p.key) >= 0;
        if (want !== byDefault_(role, p)) diff[p.key] = want;
        if (want !== before[role][p.key]) { (want ? on : off).push(p.label); (was[role] = was[role] || {})[p.key] = !want; }
      });
      if (Object.keys(diff).length || !isRole_(role)) over[role] = diff; else delete over[role];
      if (on.length) log.push(role + ' 開啟：' + on.join('、'));
      if (off.length) log.push(role + ' 關閉：' + off.join('、'));
    });
    saveSetting_(PERM_SETTING, JSON.stringify(over));
    MEMO_ = {};
    if (log.length) log_('職位權限', '', log.join('；'), { type: 'perms', data: { roles: was } });
    return getPerms();
  });
}
