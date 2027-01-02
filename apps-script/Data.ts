/**
 * 表單、指派、填寫紀錄、待辦、審核、總覽。
 */
var FORMS_SHEET = '表單清單';
var FORM_EXTRA = ['啟用填寫', '欄位設定', '範本檔ID', '輸出格式', '範本檔名', '範本類型', '最初填寫日期', '排程間隔', '每月幾號', '每年月日', '標籤'];
var ASSIGN_SHEET = '指派';
var ASSIGN_HEAD = ['表單序號', '表單名稱', '填寫人', '審核人', '備註'];
var REC_SHEET = '填寫紀錄';
var REC_HEAD = ['紀錄ID', '表單序號', '表單名稱', '週期', '期別', '應完成日', '狀態', '填寫人帳號', '填寫人', '建立時間', '更新時間',
                '送審時間', '審核人', '審核時間', '審核意見', '輸出檔', '摘要', '審核人帳號', '複核人', '複核人帳號', '複核時間', '歷程', '內容', '內容2', '內容3', '內容4',
                '退回時內容', '退回時內容2', '退回時內容3', '退回時內容4', '院區'];
var REC_DATA = ['內容', '內容2', '內容3', '內容4'];
var REC_BASE = ['退回時內容', '退回時內容2', '退回時內容3', '退回時內容4'];   // 最近一次退回當下的全文，留到核可或下一次退回
var REC_BIG = REC_DATA.concat(REC_BASE);                  // 列表用不到，要用時再讀
var ST = { draft: '草稿', sub: '送審', back: '退回', ok: '核可', chk: '待複核', kai: '確認' };

// ---------- 資料在凱琳系統的表單 ----------
// 導入系統標 ⅴ、有「凱琳連結」、沒有自己的欄位設定的表：在凱琳做，做完回到這裡按「確認完成」。
// 按了就定案，不用審核（內容在凱琳，這裡沒有東西可以審），狀態是「確認」。
// 要不要列出來看系統設定「表單頁顯示凱琳表單」，要不要進待辦看「凱琳表單也提醒」。
var KAI_FROM = '2027-01-01';        // 應完成日在這天以前的不列待辦、不算逾期：那時候還沒有地方可以按確認
var KAI_SCHEMA: Schema = { noExport: true, sections: [{ title: '完成確認', fields: [{ k: 'done', label: '在凱琳系統做好了', type: 'checks', options: ['已完成'], req: true }] }] };

// ---------- 表單清單 ----------
function firstLine_(s: string) { return String(s || '').split('\n')[0].trim(); }
/** 去掉【】與（）裡的補充說明，用來對應內建欄位設定。 */
function baseName_(s: string) { return String(s || '').replace(/【[^】]*】/g, '').replace(/[（(][^）)]*[）)]/g, '').trim(); }
/** 標籤：這張表怎麼做。「表單清單」的標籤欄空白（或寫了別的字）時看設定：在凱琳做的是「凱琳」，其他是「填寫」；「上傳」要自己選。只用來標示和篩選，不改表單的做法。 */
var TAGS = ['凱琳', '填寫', '上傳'];
/** 標籤的顏色，存在「設定」的「標籤顏色」（凱琳：藍、填寫：灰、上傳：橘）；沒寫到或寫錯的用預設。 */
var TAG_COLOR = '標籤顏色', TAG_COLORS = ['灰', '紅', '橘', '黃', '綠', '藍', '紫', '粉'];
function tagColors_() {
  var out: Dict<string> = { '凱琳': '藍', '填寫': '灰', '上傳': '橘' };
  setting_(TAG_COLOR).split(/[、,，;；\n]+/).forEach(function (x: any) {
    var p = x.split(/[：:]/), t = str_(p[0]), c = str_(p[1]);
    if (out[t] && TAG_COLORS.indexOf(c) >= 0) out[t] = c;
  });
  return out;
}
/** 改標籤的顏色：{colors: {標籤: 顏色}}，只給要改的也可以。不放進 SETTING_EDITABLE 的原因和登入畫面一樣（Notify.ts）。 */
function saveTagColors(o: Input) {
  guard_('saveTagColors');
  var want = o && o.colors || {};
  Object.keys(want).forEach(function (t) { if (TAGS.indexOf(t) < 0 || TAG_COLORS.indexOf(want[t]) < 0) throw new Error('bad_setting'); });
  withLock_(function () {
    MEMO_.settings = null;
    var now = tagColors_(), text = function () { return TAGS.map(function (t) { return t + '：' + now[t]; }).join('、'); }, was = text(), raw = setting_(TAG_COLOR);
    Object.keys(want).forEach(function (t) { now[t] = want[t]; });
    if (text() === was) return;
    saveSetting_(TAG_COLOR, text());
    log_('設定', '', diffLine_(TAG_COLOR, was, text()), cellsUndo_('forms.manage', [{ s: SETTINGS_SHEET, k: TAG_COLOR, name: '', c: { '值': [raw, cellSum_(text())] } }]));
  });
  return { colors: tagColors_() };
}
function forms_() {
  if (MEMO_.forms) return MEMO_.forms;
  var t = table_(FORMS_SHEET, ['序號', '週期', '其他週期', '評鑑項次', '表單名稱', '負責單位', '督促協助單位', '導入系統', '備註'].concat(FORM_EXTRA));
  var out: any[] = [];
  rows_(t).forEach(function (r) {
    var no = str_(r['序號']), full = str_(r['表單名稱']);
    if (!no || !full) return;
    var name = firstLine_(full), schema = null, custom = str_(r['欄位設定']);
    if (custom) { try { schema = JSON.parse(custom); } catch (e) { schema = null; } }
    var own = !!schema;
    if (!schema) schema = FORM_DEFS[name] || FORM_DEFS[baseName_(name)] || null;
    // 導入系統 ⅴ＝凱琳已有：在凱琳做，不在本系統填寫；未標 ⅴ＝本系統要填寫。
    var imported = /ⅴ|v|✓|✔|是/i.test(str_(r['導入系統']));
    var sys = !imported, link = str_(r['凱琳連結']);
    var kai = imported && !own && /^https?:\/\//i.test(link) ? { url: link, fn: str_(r['凱琳對應功能']) } : null;
    // page＝在本系統填的頁面，管理頁看這個；schema＝打開、存檔實際用的，凱琳的表是 KAI_SCHEMA
    var page = schema;
    if (kai) schema = KAI_SCHEMA;
    var autoTag = kai || !sys && !page ? '凱琳' : '填寫', ownTag = str_(r['標籤']);
    // 評鑑項次代碼（A1、B8…）若誤放在週期或其他週期欄，搬到項次欄；週期只留真正的週期名稱。
    var itemCodes: string[] = [], cycles: string[] = [];
    [str_(r['週期']), str_(r['其他週期'])].forEach(function (v) {
      String(v || '').split(/[、,，\/\s]+/).forEach(function (t) {
        if (!t) return;
        if (/^[A-Z]\d+$/i.test(t)) itemCodes.push(t.toUpperCase()); else cycles.push(t);
      });
    });
    var items = String(r['評鑑項次'] || '').split(/[、,，\/\s]+/).concat(itemCodes).filter(function (t, i, a) { return t && a.indexOf(t) === i; });
    var sched = { start: str_(r['最初填寫日期']).slice(0, 10), interval: str_(r['排程間隔']), dom: str_(r['每月幾號']), md: str_(r['每年月日']) };
    out.push({
      row: r._row, no: no, name: name, full: full, item: items.join('、'),
      cycles: cycles.filter(function (c, i) { return cycles.indexOf(c) === i; }),
      resp: str_(r['負責單位']), sup: str_(r['督促協助單位']), note: str_(r['備註']),
      sys: sys, kai: kai, remind: true, page: page, schema: schema, ready: (sys || showSysOn_()) && !!schema && str_(r['啟用填寫']) !== '否',
      tpl: str_(r['範本檔ID']), tplName: str_(r['範本檔名']), tplType: str_(r['範本類型']), fmt: str_(r['輸出格式']) || 'PDF',
      sched: sched, schedText: scheduleSummary_(sched), autoTag: autoTag, tag: TAGS.indexOf(ownTag) < 0 ? autoTag : ownTag
    });
  });
  return (MEMO_.forms = out);
}
/** 網址用的表單代號：表單序號經伺服器金鑰雜湊後取 12 碼（不可猜、不改試算表的序號）。 */
function formAlias_(no: string) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('form|' + String(no), secret_())).slice(0, 12);
}
/** 網址用的期別代號：表單、週期、期別經金鑰雜湊後取 12 碼。第一個院區的不帶院區，原本的連結才不會失效。 */
function pAlias_(no: string, cycle: string, label: string, campus: string) {
  var tail = campus && campus !== mainCampus_() ? '|' + campus : '';
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('period|' + String(no) + '|' + String(cycle) + '|' + String(label) + tail, secret_())).slice(0, 12);
}
/** 由期別代號找回（週期、期別、院區）：只找固定週期，範圍是過去 400 天到未來 60 天。看不到的院區找不到。 */
function periodOfAlias_(f: Form, pa: string) {
  var today = today_(), from = ymd_(addDays_(parseYmd_(today), -400)), to = ymd_(addDays_(parseYmd_(today), 60));
  var hit: any = null, mine = myCampuses_();
  fixedCycles_(f).forEach(function (c) {
    if (hit) return;
    schedulePeriodsBetween_(f, c, from, to, 600).forEach(function (p) {
      mine.forEach(function (cp) { if (!hit && pAlias_(f.no, c, p.label, cp) === String(pa)) hit = { cycle: c, label: p.label, campus: cp }; });
    });
  });
  return hit;
}
/** 接受表單序號，也接受網址代號（舊連結用序號，仍然可以開）。權限仍由 canSee_ 檢查。 */
function formOf_(no: string) {
  var s = String(no), all = forms_();
  var f = all.filter(function (x) { return x.no === s; })[0] || all.filter(function (x) { return formAlias_(x.no) === s; })[0];
  if (!f) throw new Error('no_form');
  return f;
}
function fixedCycles_(f: Form) { return f.cycles.filter(isFixedCycle_); }
function isEventForm_(f: Form) { return !fixedCycles_(f).length; }

// ---------- 指派：誰填、誰審 ----------
function assignRows_() {
  if (MEMO_.assign) return MEMO_.assign;
  var m: Dict = {};
  rows_(table_(ASSIGN_SHEET, ASSIGN_HEAD)).forEach(function (r) { var no = str_(r['表單序號']); if (no) m[no] = r; });
  return (MEMO_.assign = m);
}
function peopleFrom_(s: string) {
  return String(s || '').split(/[、,，\s]+/).map(function (x) { return x.trim(); }).filter(function (x) { return x; })
    .map(function (x) { return acctOf_(nid_(x)) || staffByName_(x); }).filter(function (a) { return a && a.on && !hiddenAcct_(a); });
}
function byTitles_(text: string) {
  var want = splitTitles_(text);
  return pickable_().filter(function (a) { return a.titles.some(function (t: any) { return want.indexOf(t) >= 0; }); });
}
/** 這幾個人裡，算在這個院區的：院區的人，加上總部的人。 */
function at_(list: Acct[], campus: string) { return list.filter(function (p) { var c = campusBy_(p); return c === campus || c === HQ_; }); }
/** 這個院區負責填寫的人：「指派」工作表有寫到這個院區的人就用，否則依「負責單位」對應員工的「對應總表職稱」。 */
function assigneesFor_(f: Form, campus: string): Acct[] {
  var key = 'as_' + f.no + '|' + campus;
  if (MEMO_[key]) return MEMO_[key];
  var a = assignRows_()[f.no], list = a && str_(a['填寫人']) ? at_(peopleFrom_(a['填寫人']), campus) : [];
  return (MEMO_[key] = list.length ? list : at_(byTitles_(f.resp), campus));
}
/** 已經開始用的院區裡，負責填寫的全部的人（不分院區）。 */
function assignees_(f: Form): Acct[] {
  var key = 'as_' + f.no;
  if (MEMO_[key]) return MEMO_[key];
  return (MEMO_[key] = openCampuses_().reduce(function (all, c) { return all.concat(assigneesFor_(f, c).filter(function (p) { return all.indexOf(p) < 0; })); }, [] as Acct[]));
}
/** 全部院區的審核人：「指派」工作表優先，否則依「督促協助單位」對應；都沒有就是主任層級的人。某一個院區的看 reviewersFor_。 */
function reviewers_(f: Form): Acct[] {
  var key = 'rv_' + f.no;
  if (MEMO_[key]) return MEMO_[key];
  var a = assignRows_()[f.no], list = a && str_(a['審核人']) ? peopleFrom_(a['審核人']) : byTitles_(f.sup);
  list = list.filter(function (p) { return permits_(keysOf_(p), 'review.do'); });
  if (!list.length) list = pickable_().filter(function (p) { return p.roles.indexOf('主任') >= 0 && permits_(keysOf_(p), 'review.do'); });
  return (MEMO_[key] = list);
}
/** 這張表在這個院區實際由誰審：這個院區（和總部）的審核人，沒有就是這個院區的主任。
 *  再沒有，是不限院區、能審全部表單的人，才不會送出去沒有人知道。 */
function reviewersFor_(f: Form, campus: string): Acct[] {
  var key = 'rv_' + f.no + '|' + campus;
  if (MEMO_[key]) return MEMO_[key];
  var list = at_(reviewers_(f), campus);
  if (!list.length) list = at_(pickable_(), campus).filter(function (p) { return p.roles.indexOf('主任') >= 0 && permits_(keysOf_(p), 'review.do'); });
  if (!list.length) list = pickable_().filter(function (p) { return allCampus_(p) && permits_(keysOf_(p), 'review.all'); });
  return (MEMO_[key] = list);
}
function has_(list: { id: string }[], id: string) { return list.some(function (p) { return p.id === id; }); }
/** 這張表和我有沒有關係：在我看得到的院區裡，負責填寫或審核。 */
function related_(f: Form) { return myCampuses_().some(function (c) { return has_(assigneesFor_(f, c), SESSION_.id) || has_(reviewersFor_(f, c), SESSION_.id); }); }
function canSee_(f: Form) { return can_('forms.viewAll') || can_('review.all') || related_(f); }
/** 看不看得到這一筆：表單看得到，而且是看得到的院區；自己填過、審過的一定看得到。 */
function canSeeRec_(f: Form, r: Rec) { return canSee_(f) && (myCampus_(r) || r.by === SESSION_.id || r.reviewerId === SESSION_.id); }
/** 能不能填。campus 沒給＝有任何一個院區的可以填。 */
function canFill_(f: Form, campus?: string | null) { return (campus == null ? myCampuses_() : [campus]).some(function (c) { return canFillAs_(f, SESSION_, c); }); }
/** 是不是這張表的審核人（不看院區，院區另外由 myCampus_ 檢查）。 */
function isReviewer_(f: Form) { return can_('review.all') || has_(reviewers_(f), SESSION_.id) || myCampuses_().some(function (c) { return has_(reviewersFor_(f, c), SESSION_.id); }); }
/** 「管理者審核需他人複核」開啟時：有複核權的人（預設是管理員、系統管理員）核可的紀錄，要由另一位有複核權的人複核才定案。 */
function adminReview_() { return setting_('管理者審核需他人複核') === '是'; }
/** 「關閉審核」開啟時：送出就定案，不需要審核，審核待辦也隱藏。 */
function reviewOff_() { return setting_('關閉審核') === '是'; }
function canReview_(f: Form, rec: Rec) {
  if (reviewOff_()) return false;
  if (!isReviewer_(f)) return false;
  if (!rec) return true;
  if (!myCampus_(rec)) return false;
  if (adminReview_()) return rec.by !== SESSION_.id;          // 開啟時，填寫的人不能自己審
  return rec.by !== SESSION_.id || can_('review.self');
}
/** 待複核：任一位有複核權的人都可以複核，但不能是審核的人，也不能是填寫的人。 */
function canCheck_(rec: Rec) {
  return !!rec && rec.status === ST.chk && can_('review.check') && rec.by !== SESSION_.id && rec.reviewerId !== SESSION_.id && myCampus_(rec);
}
/** 代修別人送審中（或待複核）的紀錄。 */
/** 留言：送審、待複核、退回時，這張表的審核人、複核的人和填寫人（或接手修改的人）都可以。 */
function canComment_(f: Form, rec: Rec) {
  return [ST.sub, ST.chk, ST.back].indexOf(rec.status) >= 0 && canSee_(f) &&
    (isReviewer_(f) && myCampus_(rec) || rec.by === SESSION_.id || canCheck_(rec) || rec.status === ST.back && has_(fixersOf_(f, rec), SESSION_.id));
}
function canCoedit_(f: Form, rec: Rec) {
  return can_('records.editAny') && myCampus_(rec) || (can_('review.coedit') && (canReview_(f, rec) || canCheck_(rec)));
}
/** 已核可、待複核的紀錄只有 records.editAny 能改。 */
/** 能不能直接改這筆的內容。別人已送審的：負責填寫的人可以，其他人要有「審核時代為修改」。還沒有紀錄時，campus＝要填哪個院區。 */
function canEdit_(f: Form, r: Rec | null, campus?: string) {
  if (r) campus = campusOf_(r);
  if (!canFill_(f, campus)) return false;
  return !r || r.status !== ST.sub || !r.by || r.by === SESSION_.id || reviewOff_() || has_(assigneesFor_(f, campus!), SESSION_.id) || canCoedit_(f, r);
}
function isLocked_(status: string) { return (status === ST.ok || status === ST.chk) && !can_('records.editAny'); }
function canDelete_(rec: Rec) { return rec.status !== ST.ok && rec.status !== ST.chk && (rec.by === SESSION_.id || can_('records.deleteAny') && myCampus_(rec)); }
/** 紀錄的版本代號：存檔、送審、核可、退回都會變；留言和輸出不會。空字串＝還沒有紀錄。 */
function recRev_(r: Rec | null) {
  return r ? revOf_([r.id, r.status, r.by, r.updated, r.submitted, r.reviewerId, r.reviewed, r.checked, r.comment, r.label, dataOf_(r)]) : '';
}
function checkRecRev_(given: any, r: Rec | null) { if (given != null) checkRev_(given, recRev_(r), r ? { by: r.byName, at: r.updated, status: r.status } : null); }

// ---------- 填寫紀錄 ----------
function recTable_() { return table_(REC_SHEET, REC_HEAD); }
function recRows_(): Rec[] {
  if (MEMO_.recs) return MEMO_.recs;
  var t = recTable_(), rows = rows_(t, REC_BIG), lazy = !!t.lazy;
  var join = function (r: any, cols: any) { return lazy ? null : cols.map(function (c: any) { return String(r[c] == null ? '' : r[c]); }).join(''); };
  MEMO_.recs = rows.filter(function (r) { return str_(r['紀錄ID']); }).map(function (r) {
    var hist: any = null;
    return { row: r._row, id: str_(r['紀錄ID']), no: str_(r['表單序號']), name: str_(r['表單名稱']), cycle: str_(r['週期']),
             label: str_(r['期別']).replace(/^'/, ''), due: str_(r['應完成日']).slice(0, 10), status: str_(r['狀態']),
             by: str_(r['填寫人帳號']), byName: str_(r['填寫人']), created: str_(r['建立時間']), updated: str_(r['更新時間']),
             submitted: str_(r['送審時間']), reviewer: str_(r['審核人']), reviewerId: str_(r['審核人帳號']), reviewed: str_(r['審核時間']), comment: str_(r['審核意見']),
             checker: str_(r['複核人']), checked: str_(r['複核時間']),
             files: str_(r['輸出檔']), summary: str_(r['摘要']), campus: str_(r['院區']),
             get history() {      // 用到才解析：待辦、總覽要看全部紀錄，但用不到歷程
               if (!hist) { hist = []; try { var hp = JSON.parse(str_(r['歷程']) || '[]'); if (hp instanceof Array) hist = hp; } catch (e) {} }
               return hist;
             },
             _json: join(r, REC_DATA), _base: join(r, REC_BASE) };
  });
  return MEMO_.recs;
}
function recOf_(id: string) { return recRows_().filter(function (r) { return r.id === id; })[0] || null; }
/** 固定週期的表，這個院區這一期的那一份。 */
function recFor_(no: string, cycle: string, label: string, campus: string) {
  if (!MEMO_.recIdx || MEMO_.recIdxOf !== recRows_()) {     // 依「表單|期別」建索引，待辦計算時不用每期掃一次全部紀錄
    var idx: Dict = {};
    recRows_().forEach(function (r) { var k = r.no + '|' + r.label; (idx[k] = idx[k] || []).push(r); });
    MEMO_.recIdx = idx; MEMO_.recIdxOf = recRows_();
  }
  return (MEMO_.recIdx[no + '|' + label] || []).filter(function (r) { return (!cycle || r.cycle === cycle) && campusOf_(r) === campus; })[0] || null;
}
function recMeta_(r: Rec) {
  var o: Dict = {};
  Object.keys(r).forEach(function (k) { if (k.charAt(0) !== '_' && k !== 'row') o[k] = (r as Dict)[k]; });
  o.campus = campusOf_(r);
  return o;
}
function loadBig_(r: Rec) {
  if (r._json != null) return;   // 從快取來的紀錄沒有內容欄，用到時只讀這一列
  var t = recTable_(), v = t.sh.getRange(r.row, 1, 1, t.w).getValues()[0];
  var join = function (cols: any) { return cols.map(function (c: any) { var x = t.col[c] ? v[t.col[c] - 1] : ''; return String(x == null ? '' : x); }).join(''); };
  r._json = join(REC_DATA); r._base = join(REC_BASE);
}
function dataOf_(r: Rec) {
  loadBig_(r);
  try { return JSON.parse(r._json || '{}') || {}; } catch (e) { return {}; }
}
/** 最近一次退回當下的內容；沒被退回過，或已經核可，是 null。 */
function baseOf_(r: Rec) {
  loadBig_(r);
  try { return r._base ? JSON.parse(r._base) : null; } catch (e) { return null; }
}
function isDone_(r: { status: string } | null) { return !!r && (r.status === ST.sub || r.status === ST.chk || r.status === ST.ok || r.status === ST.kai); }

/** 寫回一列（只寫有給的欄位）。 */
function writeRec_(row: number, o: Dict<any>) {
  var t = recTable_();
  ['json', 'base'].forEach(function (k) { if (o[k]) o[k] = o[k].replace(/'/g, '\\u0027'); });      // 儲存格開頭的 ' 會被試算表吃掉，分段時可能剛好切在那裡
  ['json', 'base'].forEach(function (k) { if (o[k] && o[k].length > CHUNK * 4) throw new Error('too_big'); });   // 先檢查再寫：試算表沒有交易，寫到一半會壞
  Object.keys(o).forEach(function (k) {
    var big = k === 'json' ? REC_DATA : k === 'base' ? REC_BASE : null;
    if (big) {
      var s = o[k], parts = [s.slice(0, CHUNK), s.slice(CHUNK, CHUNK * 2), s.slice(CHUNK * 2, CHUNK * 3), s.slice(CHUNK * 3)];
      big.forEach(function (c, i) { t.sh.getRange(row, t.col[c]).setNumberFormat('@').setValue(parts[i]); });
    } else if (t.col[k]) {
      t.sh.getRange(row, t.col[k]).setNumberFormat('@').setValue(o[k] == null ? '' : String(o[k]));
    }
  });
}

/** 依欄位設定只留下表單有的欄位。附件只收雲端硬碟的連結：審核的人會去點，不能讓人塞別的網址。 */
function cleanData_(schema: Schema, data: RecData) {
  var out: Dict = {};
  data = data || {};
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (f) {
      if (!f.k || f.type === 'note') return;
      var v = data[f.k];
      if (v == null || v === '') return;
      if (f.type === 'files') {
        if (!Array.isArray(v) || v.length > 30) throw new Error('bad_request');
        out[f.k] = v.map(function (x) {
          if (!x || typeof x !== 'object') throw new Error('bad_request');
          var name = String(x.name || '').trim().slice(0, 200);
          var url = String(x.url || '').trim();
          var id = x.id != null ? String(x.id).trim().slice(0, 120) : '';
          if (!name || !/^https:\/\/(drive|docs)\.google\.com\//i.test(url)) throw new Error('bad_request');
          var item: Dict = { name: name, url: url };
          if (id) item.id = id;
          return item;
        });
        return;
      }
      out[f.k] = JSON.parse(JSON.stringify(v));
    });
  });
  return addRowIds_(schema, out);
}
function hasFixedRows_(fd: Field) { return !!(fd.rows && fd.rows.length); }
/** 可增減列的表格，每一列補上固定代號 _id：刪掉別列之後，退回的意見還是對到同一列。 */
function addRowIds_(schema: Schema, data: RecData) {
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (f) {
      if (f.type !== 'table' || hasFixedRows_(f) || !(data[f.k] instanceof Array)) return;
      var seen = Object.create(null);
      data[f.k].forEach(function (r: any) {
        if (!r || typeof r !== 'object') return;
        var id = String(r._id || '');
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(id) || seen[id]) id = 'r' + Utilities.getUuid().replace(/-/g, '').slice(0, 11);
        seen[id] = 1;
        r._id = id;
      });
    });
  });
  return data;
}
/** 表格的每一列：{id, name, row, own}。固定列的 id 是列序，可增減列的是 _id（own＝真的有 _id，舊資料沒有）。 */
function tableRows_(fd: Field, v: Value) {
  if (hasFixedRows_(fd)) return fd.rows!.map(function (n, i) { return { id: String(i), name: String(n), row: (v && v[i]) || {}, own: true }; });
  return (v instanceof Array ? v : []).map(function (r, i) {
    r = r || {};
    return { id: r._id ? String(r._id) : String(i), name: (fd.label || fd.k) + '第 ' + (i + 1) + ' 筆', row: r, own: !!r._id };
  });
}
/** 欄位是否必填：欄位本身設 req，或管理設定「全部欄位必填」＝是（備註、說明、附件不算）。 */
function isReq_(f: Field) {
  if (f.req) return true;
  if (setting_('全部欄位必填') !== '是') return false;
  return f.type !== 'note' && f.type !== 'files' && !/備[註注]/.test(f.label || '');
}
/** 格式規則能不能用：太長、一層包一層的重複（例如 (a+)+）會讓檢查卡住，回 null。和 web/src/schemas/formSchema.ts 的 safePattern 相同。 */
function safePattern_(p: any) {
  p = String(p || '');
  if (!p || p.length > 120) return null;
  if (/\\[1-9]/.test(p) || /([+*]|\{\d+,?\d*\})\s*\)[+*?{]/.test(p) || /\([^)]*\|[^)]*\)[+*]|\([^)]*[+*][^)]*\)[+*?{]/.test(p)) return null;
  try { return new RegExp(p); } catch (e) { return null; }
}
/**
 * 欄位填寫規則（與 Index.html 的 ruleMsg 相同）：min／max、int、maxLen、digits、pattern＋patternMsg、date 的 min／max 可寫 "today"。
 * 回傳錯誤文字，沒錯回傳空字串。送審時檢查；存草稿不擋。
 */
function ruleMsg_(f: Rules & { type?: string; label?: string }, v: Value): string {
  if (v == null || v === '' || f.type === 'note' || f.type === 'files') return '';
  var lab = '「' + f.label + '」';
  if (f.type === 'number') {
    var n = Number(v);
    if (!isFinite(n)) return lab + '要填數字';
    if (f.int && Math.floor(n) !== n) return lab + '只能填整數';
    if (f.min != null && n < f.min) return lab + '不能小於 ' + f.min;
    if (f.max != null && n > f.max) return lab + '不能大於 ' + f.max;
    return '';
  }
  if (f.type === 'date' && typeof v === 'string') {
    var lo = f.min === 'today' ? today_() : f.min, hi = f.max === 'today' ? today_() : f.max;
    if (lo && v < lo) return lab + '不能早於 ' + lo;
    if (hi && v > hi) return lab + '不能晚於 ' + hi;
    return '';
  }
  if (typeof v !== 'string') return '';
  if (f.maxLen && Array.from(v).length > f.maxLen) return lab + '最多 ' + f.maxLen + ' 字';
  if (f.digits && !/^\d+$/.test(v)) return lab + '只能填數字';
  if (f.pattern) {
    var re = safePattern_(f.pattern);
    if (re && !re.test(v)) return f.patternMsg || lab + '格式不對';
  }
  return '';
}
/** 表格欄位的每一格照 cols 上的規則檢查（與 Index.html 的 tableRuleMsgs 相同）。 */
function tableRuleMsgs_(fd: Field, v: Value) {
  var out: any[] = [];
  if (!v || typeof v !== 'object' || !fd.cols) return out;
  var rows = fd.rows ? fd.rows.map(function (n, i) { return [n, v[i] || {}]; })
    : (v instanceof Array ? v : []).map(function (r, i) { return ['第 ' + (i + 1) + ' 列', r || {}]; });
  rows.forEach(function (rw) {
    fd.cols!.forEach(function (c) {
      var cv = rw[1][c.k];
      if (c.req && (cv == null || cv === '' || (cv instanceof Array && !cv.length))) { out.push('「' + fd.label + '・' + rw[0] + '・' + c.label + '」必填'); return; }
      var has = ['min', 'max', 'int', 'maxLen', 'digits', 'pattern'].some(function (k) { return c[k] != null && c[k] !== false; });
      if (!has || c.type === 'select' || c.type === 'date' || c.type === 'time' || c.tap) return;
      var cf = { type: c.type === 'number' ? 'number' : 'text', label: fd.label + '・' + rw[0] + '・' + c.label,
                 min: c.min, max: c.max, int: c.int, maxLen: c.maxLen, digits: c.digits, pattern: c.pattern, patternMsg: c.patternMsg };
      var m = ruleMsg_(cf, rw[1][c.k]);
      if (m) out.push(m);
    });
  });
  return out;
}
function rules_(schema: Schema, data: RecData) {
  var out: any[] = [];
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (f) {
      if (!shown_(f, data)) return;
      if (f.type === 'table') { tableRuleMsgs_(f, data[f.k]).forEach(function (x) { out.push(x); }); return; }
      var m = ruleMsg_(f, data[f.k]);
      if (m) out.push(m);
    });
  });
  return out;
}
function missing_(schema: Schema, data: RecData) {
  var miss: string[] = [];
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (f) {
      if (!isReq_(f) || !shown_(f, data)) return;
      var v = data[f.k];
      var empty = v == null || v === '' || (v instanceof Array && !v.length) || (typeof v === 'object' && !(v instanceof Array) && !Object.keys(v).length);
      if (empty) miss.push(f.label);
    });
  });
  return miss;
}
function shown_(f: Field, data: RecData) {
  if (f.off) return false; // 已停用的欄位不檢查必填與規則
  if (!f.show) return true;
  var v = data[f.show.k], want = f.show.in || [f.show.eq];
  if (v instanceof Array) return v.some(function (x) { return want.indexOf(x) >= 0; });
  return want.indexOf(v) >= 0;
}
function summaryOf_(schema: Schema, data: RecData) {
  return (schema.summary || []).map(function (k) {
    var v = data[k];
    return v instanceof Array ? v.join('、') : str_(v);
  }).filter(function (x) { return x; }).join('／').slice(0, 200);
}

// ---------- 待辦 ----------
var LOOKBACK_DAILY = 14;            // 每日表：只往回看兩週的漏填
/** 這張表在這個院區從哪一天開始算待辦和逾期（看應完成日）；空字串＝這個院區還沒開始。 */
function startOf_(f: Form, campus: string) { var s = campusStart_(campus); return s && f.kai && KAI_FROM > s ? KAI_FROM : s; }
/** 某張表在 [from, today] 之間，一個院區每一期的狀態。bare＝不用網址代號（總覽一次算很多期）。 */
function periodStatus_(f: Form, cycle: string, from: string, today: string, max: number, campus: string, bare?: boolean) {
  return schedulePeriodsBetween_(f, cycle, from, today, max).map(function (p) {
    var r = recFor_(f.no, cycle, p.label, campus);
    return { cycle: cycle, label: p.label, pa: bare ? '' : pAlias_(f.no, cycle, p.label, campus), start: p.start, due: p.due, status: r ? r.status : '', id: r ? r.id : '', by: r ? r.byName : '' };
  });
}
/** 待辦。還沒開始的院區不列；總部的人負責的，已經開始的每個院區各列一張。 */
function myTodo() {
  guard_('myTodo');
  var today = today_(), me = SESSION_.id, out: Dict<any[]> = { overdue: [], today: [], soon: [], later: [], back: [], draft: [], events: [] };
  var open = openCampuses_(), places = myCampuses_().filter(function (c) { return open.indexOf(c) >= 0; });
  forms_().forEach(function (f) {
    var mine = (isEventForm_(f) ? myCampuses_() : places).filter(function (c) { return has_(assigneesFor_(f, c), me) && canFill_(f, c); });
    if (!mine.length || f.kai && !remindOn_(f)) return;
    if (isEventForm_(f)) { out.events.push({ no: f.no, name: f.name, item: f.item, cycle: f.cycles[0] || '', kai: !!f.kai }); return; }
    fixedCycles_(f).forEach(function (c) { mine.forEach(function (campus) {
      var from = campusStart_(campus), first = startOf_(f, campus);
      if (CYCLE_DEF[c].kind === 'day') { var lb = ymd_(addDays_(parseYmd_(today), -LOOKBACK_DAILY + 1)); if (lb > from) from = lb; }
      var daily = CYCLE_DEF[c].kind === 'day', late: any[] = [];
      periodStatus_(f, c, from, today, 60, campus).forEach(function (p) {
        if (isDone_(p) || p.status === ST.back || f.kai && p.due < first) return;   // 被退回的在下面另外列
        var card: Dict = { no: f.no, name: f.name, item: f.item, kai: !!f.kai, campus: campus, cycle: c, label: p.label, pa: p.pa, due: p.due, status: p.status, id: p.id, days: daysBetween_(today, p.due) };
        if (p.due < today && daily && !p.status) late.push(card);          // 每日表的漏填合併成一張卡
        else if (p.due < today) out.overdue.push(card);
        else if (p.due === today) out.today.push(card);
        else if (card.days <= 7) out.soon.push(card);
        else out.later.push(card);
        if (p.status === ST.draft) card.draft = true;
      });
      if (late.length === 1) out.overdue.push(late[0]);
      else if (late.length) {
        var last = late[late.length - 1];
        out.overdue.push({ no: f.no, name: f.name, item: f.item, kai: !!f.kai, campus: campus, cycle: c, label: last.label + ' 起共 ' + late.length + ' 天未填', due: last.due,
                           days: last.days, group: late.map(function (x) { return x.label; }) });
      }
    }); });
  });
  // 被退回、要由我修改的紀錄（不分週期），和自己的事件型草稿
  recRows_().forEach(function (r) {
    if (isDone_(r) || r.status !== ST.back && r.by !== me) return;
    var f = forms_().filter(function (x) { return x.no === r.no; })[0];
    if (!f) return;
    var card: Dict = { no: r.no, name: r.name, item: f.item, campus: campusOf_(r), cycle: r.cycle, label: r.label, status: r.status, id: r.id, summary: r.summary };
    if (r.status === ST.back) {
      if (!has_(fixersOf_(f, r), me)) return;
      if (isFixedCycle_(r.cycle)) { card.pa = pAlias_(f.no, r.cycle, r.label, card.campus); card.due = r.due; if (r.due) card.days = daysBetween_(today, r.due); }
      out.back.push(Object.assign(card, backInfo_(r)));
    } else if (isEventForm_(f)) out.draft.push(card);
  });
  var byDue = function (a: any, b: any) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; };
  ['overdue', 'today', 'soon', 'later'].forEach(function (k) { out[k].sort(byDue); });
  if (can_('review.do')) (out as Dict).reviews = reviewList_().length;
  return out;
}

/** 被退回的紀錄該由誰改：原本填的人。他停用了、或已經不能填這張表時，換成這張表的負責人；再沒有就是退回的人。 */
function fixersOf_(f: Form, r: Rec) {
  if (!f.ready) return [];
  var a = acctOf_(r.by), campus = campusOf_(r);
  if (a && a.on && canFillAs_(f, a, campus)) return [a];
  var list = assigneesFor_(f, campus).filter(function (p) { return p.id && canFillAs_(f, p, campus); });     // 沒有帳號的人登入不了
  if (list.length) return list;
  a = acctOf_(r.reviewerId);
  return a && a.on && canFillAs_(f, a, campus) ? [a] : [];
}
/** 這個人能不能填這張表在這個院區的紀錄。 */
function canFillAs_(f: Form, a: Session, campus: string) {
  var k = keysOf_(a);
  return f.ready && inCampus_(a, campus) && (permits_(k, 'forms.fillAll') || permits_(k, 'forms.fill') && (has_(assigneesFor_(f, campus), a.id) || has_(reviewersFor_(f, campus), a.id)));
}
/** 最近一次退回的那筆歷程。 */
function lastBack_(r: Rec) { return r.history.filter(function (h) { return /退回/.test(h.act || ''); }).pop() || null; }
/** 首頁退回卡片：誰退回、整體意見、標了幾處、第一處。 */
function backInfo_(r: Rec) {
  var h = lastBack_(r), marks = (h && h.marks) || [];
  return { reviewer: r.reviewer, comment: h ? h.msg || '' : r.comment, markCount: marks.length,
           firstMark: marks[0] ? { label: marks[0].label || '', text: marks[0].text } : null };
}
/** 我填過的紀錄（包含草稿），最近更新的在前，最多 200 筆。 */
function myRecords() {
  guard_('myRecords');
  var see: Dict = {};
  forms_().forEach(function (f) { see[f.no] = canSee_(f); });
  return recRows_().filter(function (r) { return r.by === SESSION_.id && see[r.no]; })
    .sort(function (a, b) { return a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0; }).slice(0, 200).map(recMeta_);
}

// ---------- 表單列表、開表單 ----------
/** 填寫頁的全站選項（管理 › 系統設定 › 表單填寫選項）。 */
/** 凱琳（ⅴ）表單是否也發提醒：預設是（與原本行為相同）。 */
/** 凱琳（ⅴ）表單要不要列在網站上：管理設定「表單頁顯示凱琳的表單」＝是，且該表有凱琳連結（或自己的欄位設定）。 */
function showSysOn_() { return setting_('表單頁顯示凱琳表單') === '是'; }
function remindOn_(f: Form) { return !!f.remind && (!!f.sys || setting_('凱琳表單也提醒') !== '否'); }
function fillOpts_() {
  return { remindSys: setting_('凱琳表單也提醒') !== '否', showSys: setting_('表單頁顯示凱琳表單') === '是', tickAll: setting_('顯示全部打勾按鈕') !== '否', allReq: setting_('全部欄位必填') === '是', roomy: setting_('按鈕留白') === '是', login: loginLook_(), tagColors: tagColors_() };
}
function listForms() {
  guard_('listForms');
  var opts = fillOpts_();
  return forms_().filter(function (f) { return (f.sys || opts.showSys) && canSee_(f); }).map(function (f) {
    return { no: f.no, name: f.name, item: f.item, cycles: f.cycles, resp: f.resp, sup: f.sup, ready: f.ready, sys: !!f.sys, kai: f.kai, tag: f.tag, event: isEventForm_(f),
             mine: myCampuses_().some(function (c) { return has_(assigneesFor_(f, c), SESSION_.id); }), assignees: namesIn_(f) };
  });
}
/** 負責填寫的人的姓名：一個院區的，沒有指定時是我看得到的院區合起來（不限院區的人只算已經開始的）。 */
function namesIn_(f: Form, campus?: string) {
  var mine = myCampuses_(), list = campus ? assigneesFor_(f, campus) : mine.length > 1 ? assignees_(f) : assigneesFor_(f, mine[0]);
  return list.map(function (p) { return p.name; });
}
/** campus＝正在看哪個院區的；空的時候（總部的人還沒選）列出全部。 */
function formMeta_(f: Form, campus: string) {
  return { no: f.no, alias: formAlias_(f.no), name: f.name, full: f.full, item: f.item, cycles: f.cycles, resp: f.resp, sup: f.sup, note: f.note, kai: f.kai, tag: f.tag, event: isEventForm_(f),
           fmt: f.fmt, monthExport: !!(f.schema && f.schema.monthExport),
           assignees: namesIn_(f, campus),
           reviewers: (campus || !campuses_()[0] ? reviewersFor_(f, campus) : reviewers_(f)).map(function (p) { return p.name; }) };
}
/**
 * 一張表的首頁：最近各期狀態（固定週期）或紀錄列表（事件型）。
 * campus＝看哪個院區的，沒給就是自己的院區。總部的人沒給時還沒選院區：periods、records 是空的，places 列出每個院區這一期的情形。
 */
function openForm(no: string, campus: string) {
  guard_('openForm');
  var f = formOf_(no);
  if (!canSee_(f)) throw new Error('forbidden');
  campus = askCampus_(campus);
  var ask = !campus && !!campuses_()[0];
  var out: Dict = { form: formMeta_(f, campus), campus: campus, canFill: canFill_(f, ask ? null : campus), canFolder: can_('records.folder') && seesMain_(), folder: '', periods: [], records: [] };      // folder 由 Cloudflare 補上
  if (ask) { out.places = myCampuses_().map(function (c) { return placeOf_(f, c); }); return out; }
  var today = today_(), start = startOf_(f, campus);
  fixedCycles_(f).forEach(function (c) {
    var from = ymd_(addDays_(parseYmd_(today), -400));
    out.periods = out.periods.concat(periodStatus_(f, c, start && start < from ? start : from, today, CYCLE_DEF[c].kind === 'day' ? 31 : 12, campus)
      .map(function (p: Dict) { p.late = !!start && !isDone_({ status: p.status }) && p.due < today && p.due >= start; return p; }));
  });
  out.records = recRows_().filter(function (r) { return r.no === f.no && campusOf_(r) === campus; }).slice(-200).reverse().map(recMeta_);
  return out;
}
/** 一張表在一個院區的摘要：這一期的狀態、逾期幾期，或共幾筆。start 空白＝這個院區還沒開始。 */
function placeOf_(f: Form, campus: string) {
  var start = campusStart_(campus), out = { campus: campus, start: start, cur: null, late: 0, count: 0 };
  if (isEventForm_(f)) { out.count = recRows_().filter(function (r) { return r.no === f.no && campusOf_(r) === campus; }).length; return out; }
  var sum = cycleSum_(f, campus, start || today_());
  out.cur = sum.cur[0] || null; out.late = start ? sum.late : 0;
  return out;
}
/** 固定週期的表在一個院區：每種週期這一期的狀態，和逾期幾期。每日表只往回看一個月。 */
function cycleSum_(f: Form, campus: string, start: string) {
  var today = today_(), first = startOf_(f, campus), out: { cur: any[]; late: number } = { cur: [], late: 0 };
  fixedCycles_(f).forEach(function (c) {
    var from = start;
    if (CYCLE_DEF[c].kind === 'day') { var lb = ymd_(addDays_(parseYmd_(today), -30)); if (lb > from) from = lb; }
    var ps = periodStatus_(f, c, from, today, 400, campus, true);
    if (ps[0]) out.cur.push({ cycle: c, label: ps[0].label, due: ps[0].due, status: ps[0].status });
    out.late += ps.filter(function (p) { return p.due < today && !isDone_(p) && !(f.kai && p.due < first); }).length;
  });
  return out;
}
/**
 * 開一份填寫紀錄：{id} 開舊的；{no, cycle, label} 開固定週期某一期（沒有就是空白）；{no, isNew:true} 事件型新增。
 * 後兩種再加 campus＝哪個院區的，沒給就是自己的院區；總部的人一定要給（need_campus）。
 * 回傳表單設定、資料、上一期資料（參考用）與可以做的動作。
 */
function openRecord(q: any) {
  guard_('openRecord');
  q = q || {};
  var r = q.id ? recOf_(q.id) : null;
  if (q.id && !r && !q.no) throw new Error('no_rec');              // 連結還在，但那一份已經刪掉了
  var f = formOf_(r ? r.no : q.no);
  if (!(r ? canSeeRec_(f, r) : canSee_(f))) throw new Error('forbidden');
  if (!f.schema) throw new Error('no_schema');
  if (!r && q.pa && !q.label) {
    var hit = periodOfAlias_(f, q.pa);
    if (!hit) throw new Error('no_period');
    q = { no: f.no, cycle: hit.cycle, label: hit.label, campus: hit.campus };
  }
  var campus = r ? campusOf_(r) : needCampus_(q.campus);
  var cycle = r ? r.cycle : (q.cycle || f.cycles[0] || ''), label = r ? r.label : String(q.label || '');
  if (!r && label && isFixedCycle_(cycle)) r = recFor_(f.no, cycle, label, campus);
  var due = r ? r.due : '';
  if (!r && isFixedCycle_(cycle)) {
    if (!label) label = schedulePeriodOf_(f, cycle, today_()).label;
    due = schedulePeriodByLabel_(f, cycle, label).due;
  }
  // 上一期（固定週期）或同表最近一筆（事件型）作參考
  var prev = null;
  var mine = recRows_().filter(function (x) { return x.no === f.no && campusOf_(x) === campus && (!r || x.id !== r.id) && (x.status === ST.ok || x.status === ST.sub || x.status === ST.chk); });
  if (isFixedCycle_(cycle)) mine = mine.filter(function (x) { return x.label < label; });
  if (mine.length) {
    mine.sort(function (a, b) { return a.label < b.label ? 1 : -1; });
    prev = { label: mine[0].label, data: dataOf_(mine[0]), by: mine[0].byName };
  }
  var status = r ? r.status : '';
  return {
    form: formMeta_(f, campus), schema: f.schema, staff: staffNames_(campus),
    rec: Object.assign(r ? recMeta_(r) : { id: '', no: f.no, campus: campus, cycle: cycle, label: label, due: due, status: '' }, { rev: recRev_(r) }),
    data: r ? dataOf_(r) : {}, base: r ? baseOf_(r) : null, prev: prev, me: SESSION_.name,
    can: { edit: canEdit_(f, r, campus) && !isLocked_(status), review: !!r && ((status === ST.sub && canReview_(f, r)) || canCheck_(r)),
           coedit: !!r && (status === ST.sub || status === ST.chk) && r.by !== SESSION_.id && canCoedit_(f, r),
           comment: !!r && canComment_(f, r),
           del: !!r && canDelete_(r),
           export: !!r && !f.schema.noExport && can_('records.export') }
  };
}
function periodByLabel_(cycle: string, label: string) {
  // 從標籤反推：往回找最多 3 年內符合的那一期
  var ps = periodsBetween_(cycle, ymd_(addDays_(parseYmd_(today_()), -1100)), ymd_(addDays_(parseYmd_(today_()), 370)), 1500);
  var p = ps.filter(function (x) { return x.label === label; })[0];
  if (!p) throw new Error('bad_period');
  return p;
}
/** 填表時可以選的人：這個院區的，加上總部的。 */
function staffNames_(campus: string) { return at_(pickable_(), campus).map(function (a) { return { name: a.name, title: a.title }; }); }
function newRecord(no: string, campus: string) { guard_('newRecord'); return openRecord({ no: no, campus: campus, isNew: true }); }

/** 比對代修前後的欄位變更摘要（給審核時間軸顯示）。 */
function fmtVal_(v: any) {
  if (v instanceof Array) v = v.map(function (x) { return x && typeof x === 'object' ? String(x.name || JSON.stringify(x)) : String(x); }).join('、');
  else if (v && typeof v === 'object') v = JSON.stringify(v);
  return v == null || v === '' ? '（空）' : String(v);
}
/** 一處修改寫成「項目：「原本」→「改成」」；沒有變（空的換空的也算沒變）回空字串。太長時從不同的地方開始取 60 字。 */
function diffLine_(label: string, a: any, b: any) {
  var none = function (v: any) { return v == null || v === '' || (v instanceof Array && !v.length) ? '' : v; };
  if (JSON.stringify(none(a)) === JSON.stringify(none(b))) return '';
  var x = fmtVal_(a), y = fmtVal_(b), i = 0;
  if (x === y) y += '（換過）';                       // 同檔名的另一個檔案
  if (x.length > 60 || y.length > 60) while (i < x.length && x[i] === y[i]) i++;
  var from = i > 50 ? i - 10 : 0, cut = function (s: any) { return (from ? '…' : '') + s.slice(from, from + 60) + (s.length > from + 60 ? '…' : ''); };
  return label + '：「' + cut(x) + '」→「' + cut(y) + '」';
}
/** 檢查表一項的名稱，和畫面上的相同。 */
function itemLabel_(fd: Field, it: any) {
  if (!it.g) return it.label || it.k;
  return fd.items!.filter(function (x) { return x.g === it.g; }).length > 1 ? it.g + '：' + (it.label || it.k) : it.g;
}
function diffData_(schema: Schema, oldD: RecData, newD: RecData) {
  var out: any[] = [];
  oldD = oldD || {}; newD = newD || {};
  var add = function (label: any, a: any, b: any) { var s = diffLine_(label, a, b); if (s) out.push(s); };
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (fd) {
      if (!fd.k || fd.type === 'note') return;
      var a = oldD[fd.k], b = newD[fd.k];
      if (JSON.stringify(a == null ? '' : a) === JSON.stringify(b == null ? '' : b)) return;
      if (fd.type === 'checklist' && fd.items) {
        var oa = a || {}, nb = b || {};
        fd.items.forEach(function (it) {
          var ov = oa[it.k] || {}, nv = nb[it.k] || {};
          add(itemLabel_(fd, it), [ov.v, ov.note].filter(Boolean).join('／'), [nv.v, nv.note].filter(Boolean).join('／'));
        });
      } else if (fd.type === 'table') {
        var was = tableRows_(fd, a), used: any[] = [];
        tableRows_(fd, b).forEach(function (n, i) {
          // 舊資料的列沒有 _id，照順序對
          var o = was.filter(function (x) { return x.own && x.id === n.id; })[0] || (was[i] && !was[i].own ? was[i] : null);
          if (o) used.push(o);
          (fd.cols || []).forEach(function (c) { add(n.name + '，' + (c.label || c.k), o ? o.row[c.k] : '', n.row[c.k]); });
        });
        was.forEach(function (o) { if (used.indexOf(o) < 0) out.push(o.name + '：「有這一筆」→「刪掉了」'); });
      } else {
        add(fd.label || fd.k, a, b);
      }
    });
  });
  return out.length > DIFF_MAX ? out.slice(0, DIFF_MAX).concat(['另外還有 ' + (out.length - DIFF_MAX) + ' 處']) : out;
}
var DIFF_MAX = 40;                  // 歷程上限 40000 字，太多就不逐項列
/** 內容裡的異常：檢查表選了「異常」那一格、表格打 ×；都沒有時看單選題有沒有選「有異常」「不通過」這類。規則要和前端 formSchema.ts 的 badItems 一樣。 */
function badItems_(schema: Schema, data: RecData) {
  var out: any[] = [], picks: any[] = [], cross = /^[×✕✗Xx]$/;
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (fd) {
      if (!shown_(fd, data)) return;
      if (fd.type === 'checklist') {
        var bad = fd.noteOn || (fd.options || [])[1] || '異常', v = data[fd.k] || {};
        (fd.items || []).forEach(function (it) {
          var x = v[it.k];
          if (x && x.v === bad) out.push(itemLabel_(fd, it) + (x.note ? '，' + x.note : ''));
        });
      } else if ((fd.type === 'radio' || fd.type === 'select') && BAD_PICK.test(String(data[fd.k] || ''))) {
        picks.push(fd.label + '，' + data[fd.k]);
      } else if (fd.type === 'table') {
        var cols = (fd.cols || []).filter(function (c) {
          return c.type === 'select' && (c.tap || !!(c.options || []).length && c.options!.every(function (o) { return /^[✓✔○◯×✕✗XVv△－-]$/.test(o); }));
        });
        var memo = (fd.cols || []).filter(function (c) { return /備[註注]|說明/.test(c.label); })[0];
        if (cols.length) tableRows_(fd, data[fd.k]).forEach(function (r) {
          cols.forEach(function (c) { if (cross.test(String(r.row[c.k] == null ? '' : r.row[c.k]))) out.push(r.name + '，' + c.label + (memo && r.row[memo.k] ? '：' + r.row[memo.k] : '')); });
        });
      }
    });
  });
  return out.length ? out : picks;
}
var BAD_PICK = /^(有?異常|有?不合格|有?不符合|不通過|部分通過|未改善|不確實|未確實|不良)/;
/** 整理退回時標的位置 [{k, item?, row?, col?, text}]：一定要是表單裡真的有的一格。label 先組好存起來，之後改了表單設定也看得懂。 */
function cleanMarks_(schema: Schema, marks: any, data: RecData) {
  if (marks == null) return [];
  if (!(marks instanceof Array) || marks.length > 50) throw new Error('bad_request');
  var fields: Dict = {};
  (schema.sections || []).forEach(function (s) { (s.fields || []).forEach(function (f) { if (f.k && f.type !== 'note') fields['k:' + f.k] = f; }); });
  return marks.map(function (m) {
    var fd = m && fields['k:' + m.k], text = String((m && m.text) || '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, 300);   // 控制字元存成 JSON 會變 6 倍長
    if (!fd) throw new Error('bad_request');
    if (!text) throw new Error('need_comment');
    var out: Dict = { k: fd.k }, label = fd.label || fd.k, hit: any;
    if (m.item != null) {
      hit = (fd.type === 'checklist' && fd.items || []).filter(function (it: any) { return it.k === m.item; })[0];
      if (!hit) throw new Error('bad_request');
      out.item = hit.k; label = itemLabel_(fd, hit);
    } else if (m.row != null) {
      var rows = fd.type === 'table' ? tableRows_(fd, data[fd.k]) : [], at = String(m.row);
      hit = rows.filter(function (x) { return x.id === at; })[0] || (/^\d+$/.test(at) ? rows[Number(at)] : null);   // 舊資料的列沒有 _id 時，畫面送來的是列序
      if (!hit) throw new Error('bad_request');
      out.row = hasFixedRows_(fd) ? Number(hit.id) : hit.id; label = hit.name;
    }
    if (m.col != null) out.col = String(m.col).slice(0, 60);
    out.label = String(label).slice(0, 80); out.text = text;
    return out;
  });
}
function pushHistory_(r: Pick<Rec, 'history'> | null, entry: Hist) {
  var h = (r && r.history ? r.history.slice() : []);
  h.push(entry);
  while (h.length > 1 && (h.length > 50 || JSON.stringify(h).length > 40000)) {       // 太長時先丟最舊的留言，送審和退回留到最後
    var i = h.findIndex(function (x) { return x.act === '留言'; });
    h.splice(i < 0 || i === h.length - 1 ? 0 : i, 1);
  }
  return JSON.stringify(h);
}

/** 存檔：action = 'draft'（存草稿）、'submit'（送審）或 'coedit'（審核者／管理者代修）。
 *  o.rev＝打開時拿到的 rec.rev（新的一份是空字串）；和現在的不同就丟 conflict，不會蓋掉別人的修改。 */
function saveRecord(o: Input) {
  guard_('saveRecord');
  o = o || {};
  return withLock_(function () {
    MEMO_.recs = null;
    var r = o.id ? recOf_(o.id) : null;
    if (o.id && !r) throw new Error('no_rec');                  // 已被刪除：不要默默變成新的一份
    var f = formOf_(r ? r.no : o.no);
    if (!f.schema) throw new Error('no_schema');
    if (f.kai && o.action !== 'submit') throw new Error('bad_request');      // 凱琳的表只有「確認完成」，沒有草稿
    var campus = r ? campusOf_(r) : needCampus_(o.campus);
    var isCoEdit = !!(r && o.action === 'coedit');
    if (isCoEdit) {
      if (!canCoedit_(f, r!)) throw new Error('forbidden');
      if (r!.status !== ST.sub && r!.status !== ST.chk) throw new Error('locked_rec');
    } else {
      if (!canEdit_(f, r, campus)) throw new Error('forbidden');
      if (r && isLocked_(r.status)) throw new Error('locked_rec');
    }
    var cycle = r ? r.cycle : String(o.cycle || f.cycles[0] || ''), label = r ? r.label : String(o.label || ''), due = r ? r.due : '';
    var data = cleanData_(f.schema, o.data);
    if (!r) {
      if (isFixedCycle_(cycle)) {
        if (!label) label = schedulePeriodOf_(f, cycle, today_()).label;
        due = schedulePeriodByLabel_(f, cycle, label).due;
        r = recFor_(f.no, cycle, label, campus);          // 同一個院區的別人剛好也開了同一期：寫進同一份
        if (r && !canEdit_(f, r)) throw new Error('forbidden');
        if (r && (r.status === ST.ok || r.status === ST.chk)) throw new Error('locked_rec');
      } else {
        var pk = f.schema.periodKey;
        label = (pk && data[pk]) ? String(data[pk]).slice(0, 10) : today_();
      }
    } else if (!isFixedCycle_(cycle) && f.schema.periodKey && data[f.schema.periodKey]) {
      label = String(data[f.schema.periodKey]).slice(0, 10);
    }
    checkRecRev_(o.rev, r);
    var submit = o.action === 'submit';
    if (submit) {
      var miss = missing_(f.schema, data);
      if (miss.length) throw new Error('missing:' + miss.join('、'));
      var bad = rules_(f.schema, data);
      if (bad.length) throw new Error('rule:' + bad.join('、'));
    }
    var json = JSON.stringify(data), now = now_();
    var back = !!r && r.status === ST.back, base = back ? baseOf_(r!) : null;
    var oldData = r && (isCoEdit || (r.status === ST.sub && r.by && r.by !== SESSION_.id)) ? dataOf_(r) : back && submit ? base || dataOf_(r!) : null;
    var diffs = oldData ? diffData_(f.schema, oldData, data) : [];
    var status = isCoEdit ? r!.status : (submit ? (f.kai ? ST.kai : reviewOff_() ? ST.ok : ST.sub) : (r && (r.status === ST.sub || r.status === ST.chk || back) ? r.status : (r && r.status === ST.ok ? ST.ok : ST.draft)));
    var keepBy = !!(r && r.by && r.by !== SESSION_.id && (isCoEdit || r.status === ST.sub || r.status === ST.chk || r.status === ST.ok));
    var fields: Dict = { '期別': label, '狀態': status, '填寫人帳號': keepBy ? r!.by : SESSION_.id, '填寫人': keepBy ? r!.byName : SESSION_.name, '更新時間': now, '摘要': summaryOf_(f.schema, data), json: json };
    if (submit) {
      fields['送審時間'] = now; fields['審核意見'] = '';
      fields['歷程'] = pushHistory_(r, { at: now, by: SESSION_.name, role: SESSION_.role, act: f.kai ? '確認' : keepBy ? '代修並送審' : '送審', msg: String(o.editNote || '').trim().slice(0, 300), diffs: diffs });
    } else if (isCoEdit || (keepBy && diffs.length)) {
      fields['歷程'] = pushHistory_(r, { at: now, by: SESSION_.name, role: SESSION_.role, act: '代修', msg: String(o.editNote || '').trim().slice(0, 300), diffs: diffs });
    }
    if (back && !base) fields.base = JSON.stringify(dataOf_(r!));             // 改版前退回的紀錄沒有留底
    if (submit && reviewOff_() && !f.kai) { fields.base = ''; fields['審核人'] = ''; fields['審核人帳號'] = ''; fields['審核時間'] = now; }
    var id: string, undo: Undo | null = null;
    if (r) {
      id = r.id;
      undo = recUndo_(f, r, rowNow_(recTable_(), r.row), fields, dataOf_(r), data);
      writeRec_(r.row, fields);
    } else {
      var t = recTable_();
      id = Utilities.getUuid().replace(/-/g, '');   // 128 位亂數，網址 #rec/ 不含時間或可猜的部分
      var row = newRow_(t.sh);
      fields['紀錄ID'] = id; fields['表單序號'] = f.no; fields['表單名稱'] = f.name; fields['週期'] = cycle; fields['應完成日'] = due; fields['建立時間'] = now; fields['院區'] = campus;
      writeRec_(row, fields);
      // 還原「存檔」＝刪掉這一份；直接送審的退回成草稿，內容留著
      undo = submit && !f.kai ? { type: 'rec', rec: id, what: ST.draft + '→' + status, data: { id: id, no: f.no, was: {}, now: {}, cells: { '狀態': [ST.draft, status], '送審時間': ['', now] } } }
        : { type: 'recNew', rec: id, what: '新的一份', data: { id: id, no: f.no, sum: dataSum_(data), st: status } };
      if (submit && fields['審核時間']) (undo as Undo).data.cells['審核時間'] = ['', now];
    }
    MEMO_.recs = null;
    log_(isCoEdit ? '代修' : (submit ? (f.kai ? '確認' : '送審') : '存檔'), f.name + ' ' + label, isCoEdit ? (diffs.join('；') || '無欄位變更') : ('紀錄 ' + id + ' ' + (undo ? undo.what!.replace(/^[^，]*→[^，]*(，|$)/, '') : '內容沒有變')).trim(), undo);
    if (submit && !reviewOff_() && !f.kai) try { notifyReviewers_(f, recOf_(id)); } catch (e) {}
    return openRecord({ id: id });
  });
}

/** 核可或退回一份：檢查、寫入、留紀錄。bulk＝在清單上直接核可的（一鍵審核），過程和操作紀錄會寫明。回傳新的狀態。 */
function judge_(f: Form, r: Rec, ok: boolean, comment: any, marks: any, rev: any, bulk?: boolean) {
  var checking = r.status === ST.chk;
  if (canSee_(f) && (isReviewer_(f) || can_('review.check'))) checkRecRev_(rev, r);                 // 別人剛審過：先說「已被更新」，不是「沒有權限」
  if (checking ? !(canSee_(f) && canCheck_(r)) : !canReview_(f, r)) throw new Error('forbidden');
  checkRecRev_(rev, r);
  if (!checking && r.status !== ST.sub) throw new Error('forbidden');
  if (!ok || bulk) { loadBig_(r); try { JSON.parse(r._json || '{}'); } catch (e) { throw new Error('broken_rec'); } }   // 退回會重寫內容，不能把讀不出來的蓋成空的；一鍵審核沒有人看到內容是壞的
  var data = ok ? null : addRowIds_(f.schema!, dataOf_(r));
  marks = ok ? [] : cleanMarks_(f.schema!, marks, data!);
  if (!ok && !comment && !marks.length) throw new Error('need_comment');
  // 審核意見欄給通知信、審核歷史用：沒寫整體意見就用標的位置代替
  var note = comment || (marks.length ? marks[0].label + '：' + marks[0].text + (marks.length > 1 ? '（共 ' + marks.length + ' 處）' : '') : '');
  var now = now_(), who = { '審核人': SESSION_.name, '審核人帳號': SESSION_.id, '審核時間': now };
  var proxy = !checking && ok && !has_(reviewersFor_(f, campusOf_(r)), SESSION_.id);      // 不是這張表在這個院區的審核人，靠「審核全部表單」代審
  var fields: Dict, act: string;
  if (checking) {
    // 複核：核可就定案（審核人保留）；退回則由複核的人記為退回人
    fields = ok ? { '狀態': ST.ok, '複核人': SESSION_.name, '複核人帳號': SESSION_.id, '複核時間': now }
                : Object.assign({ '狀態': ST.back, '審核意見': note }, who);
    act = ok ? '複核核可' : '複核退回';
  } else if (ok && adminReview_() && can_('review.check')) {
    fields = Object.assign({ '狀態': ST.chk, '審核意見': comment }, who);
    act = proxy ? '代審（待複核）' : '審核（待複核）';
  } else {
    fields = Object.assign({ '狀態': ok ? ST.ok : ST.back, '審核意見': note }, who);
    act = ok ? (proxy ? '代審核可' : '核可') : '退回';
  }
  var entry: Hist = { at: now, by: SESSION_.name, role: SESSION_.role, act: act, msg: comment };
  if (marks.length) entry.marks = marks;
  if (bulk) entry.bulk = 1;
  fields['歷程'] = pushHistory_(r, entry);
  if (!ok) { fields.json = JSON.stringify(data); fields.base = fields.json; }   // json 一起寫：舊資料的列剛補上 _id
  else if (fields['狀態'] === ST.ok && baseOf_(r)) fields.base = '';
  var undo = recUndo_(f, r, rowNow_(recTable_(), r.row), fields);
  writeRec_(r.row, fields);
  log_(act, f.name + ' ' + r.label, bulk ? '一鍵審核' : note, undo);
  return fields['狀態'];
}
/**
 * 審核：ok=true 核可；false 退回（要附意見）；'comment' 純留言不改變狀態。
 * 「管理者審核需他人複核」開啟時，管理員核可的紀錄先變成「待複核」，由另一位管理員按核可才定案。
 * marks＝退回時標的位置（見 cleanMarks_），有意見或有標位置就能退回。
 * rev＝打開時的 rec.rev：打開後內容被改過就丟 conflict，避免核可沒看過的內容（留言不檢查）。
 */
function reviewRecord(id: string, ok: any, comment: any, marks: any, rev: any) {
  guard_('reviewRecord');
  if (ok !== true && ok !== false && ok !== 'comment') throw new Error('bad_request');
  return withLock_(function () {
    MEMO_.recs = null;
    var r = recOf_(id);
    if (!r) throw new Error('no_rec');
    var f = formOf_(r.no);
    if (!f.schema) throw new Error('no_schema');
    comment = String(comment || '').trim().slice(0, 1000);
    if (ok === 'comment') {
      if (!comment) throw new Error('need_comment');
      if (!canComment_(f, r)) throw new Error('forbidden');
      var nowC = now_();
      writeRec_(r.row, { '歷程': pushHistory_(r, { at: nowC, by: SESSION_.name, role: SESSION_.role, act: '留言', msg: comment }) });
      MEMO_.recs = null;
      log_('留言', f.name + ' ' + r.label, comment);
      return openRecord({ id: id });
    }
    judge_(f, r, ok, comment, marks, rev);
    MEMO_.recs = null;
    if (!ok) try { notifyReturned_(f, recOf_(id)); } catch (e) {}
    return openRecord({ id: id });
  });
}
/**
 * 一鍵審核：在清單上直接核可，不用一份一份打開。o.items＝[{id, rev}]，rev 是 reviewQueue 給的，必填。
 * 每一份各自檢查（院區、自己填的、別人先改過或先審了），不能核可的跳過，不影響其他份。
 * 回傳 {done: [{id, status}], skip: [{id, code, msg}]}。
 */
var BULK_MAX = 20;                  // 一次最多幾份；前端會分批送
function approveMany(o: Input) {
  guard_('approveMany');
  var items = o && o.items;
  if (!Array.isArray(items) || !items.length || items.length > BULK_MAX) throw new Error('bad_request');
  var seen: Dict = {};
  items.forEach(function (x) { if (!x || !x.id || !x.rev || seen['k' + x.id]) throw new Error('bad_request'); seen['k' + x.id] = 1; });
  return withLock_(function () {
    MEMO_.recs = null;
    var out: { done: any[]; skip: any[] } = { done: [], skip: [] };
    items.forEach(function (x: any) {
      try {
        var r = recOf_(x.id);
        if (!r) throw new Error('no_rec');
        var f = formOf_(r.no);
        if (!f.schema) throw new Error('no_schema');
        out.done.push({ id: r.id, status: judge_(f, r, true, '', null, x.rev, true) });
      } catch (e) {
        var why = fail_(e);
        if (why.code === 'server_error') throw e;                 // 不是這一份的問題（Cloudflare 上也可能是要補讀資料）
        out.skip.push({ id: String(x.id), code: why.code, msg: why.msg });
      }
    });
    MEMO_.recs = null;
    return out;
  });
}
function deleteRecord(id: string, rev: any) {
  guard_('deleteRecord');
  return withLock_(function () {
    MEMO_.recs = null;
    var r = recOf_(id);
    if (!r) throw new Error('no_rec');
    if (!canSee_(formOf_(r.no)) || !canDelete_(r)) throw new Error('forbidden');
    checkRecRev_(rev, r);
    log_('刪除', r.name + ' ' + r.label, '紀錄 ' + id + '（' + r.status + '）', dropRec_(r));
    return true;
  });
}
/** 一張表的全部紀錄：看得到的院區的；campus＝只要這個院區的。 */
function listRecords(no: string, campus: string) {
  guard_('listRecords');
  var f = formOf_(no), only = campus ? askCampus_(campus) : '';
  if (!canSee_(f)) throw new Error('forbidden');
  return recRows_().filter(function (r) { return r.no === f.no && (only ? campusOf_(r) === only : canSeeRec_(f, r)); }).reverse().map(recMeta_);
}
/** 待我審核。bad＝內容裡的異常（清單先標出來，一鍵審核也不會先勾）；rev＝一鍵審核要帶回來的版本。 */
function reviewQueue() {
  guard_('reviewQueue');
  return reviewList_().map(function (r) {
    var f = formOf_(r.no);
    return Object.assign(recMeta_(r), { rev: recRev_(r), bad: f.schema ? badItems_(f.schema, dataOf_(r)) : [] });
  });
}
function reviewList_() {
  if (!can_('review.do') || reviewOff_()) return [];
  var byNo: Dict = {};
  forms_().forEach(function (x) { if (!byNo[x.no]) byNo[x.no] = x; });
  return recRows_().filter(function (r) {
    if (r.status === ST.chk) return canCheck_(r) && !!byNo[r.no] && canSee_(byNo[r.no]);     // 看不到的表單不列，點了也打不開
    if (r.status !== ST.sub) return false;
    var f = byNo[r.no];
    return f && canReview_(f, r);
  });
}

/** 已核准／已退回的紀錄：有「查看全部審核紀錄」的看自己審得到的院區，其他審核人只看自己審過的；最近 200 筆。 */
function reviewHistory() {
  guard_('reviewHistory');
  if (!can_('review.do')) return [];
  var rows = recRows_().filter(function (r) { return (r.status === ST.ok || r.status === ST.back) && r.reviewed; });
  var all = can_('review.historyAll');
  rows = rows.filter(function (r) { return r.reviewerId === SESSION_.id || all && myCampus_(r); });
  rows.sort(function (a, b) { return a.reviewed < b.reviewed ? 1 : a.reviewed > b.reviewed ? -1 : 0; });
  return rows.slice(0, 200).map(recMeta_);
}

/**
 * 總覽：一個院區裡，每張可填寫的表本期狀態、逾期數、負責人。campus 沒給＝自己的院區；總部的人是第一個院區。
 * 看得到全部院區的人，places 另外有每個院區的合計。
 */
function overview(campus: string) {
  guard_('overview');
  campus = askCampus_(campus) || mainCampus_();
  var out: Dict = overviewOf_(campus), mine = myCampuses_();
  if (mine.length > 1) out.places = mine.map(function (c) {
    var start = campusStart_(c), t = c === campus ? out.tot : start ? overviewOf_(c).tot : null;
    return { campus: c, start: start, tot: start ? t : null };
  });
  return out;
}
function overviewOf_(campus: string) {
  var today = today_(), start = campusStart_(campus), rows: any[] = [], tot = { forms: 0, regular: 0, done: 0, late: 0, unassigned: 0, review: 0 }, count: Dict = {};
  var recs = recRows_().filter(function (r) { return campusOf_(r) === campus; });
  recs.forEach(function (r) { count[r.no] = (count[r.no] || 0) + 1; });
  forms_().forEach(function (f) {
    if (!f.sys && !f.ready) return;
    var who = assigneesFor_(f, campus).map(function (p) { return p.name; });
    var o = { no: f.no, name: f.name, item: f.item, cycles: f.cycles, ready: f.ready, kai: !!f.kai, event: isEventForm_(f), assignees: who, cur: [] as any[], late: 0, count: 0 };
    if (f.ready) {
      tot.forms++;
      if (!who.length) tot.unassigned++;
      if (!o.event) tot.regular++;
      var sum = cycleSum_(f, campus, start || today);
      o.cur = sum.cur; o.late = start ? sum.late : 0;
      o.count = count[f.no] || 0;
      if (o.cur.length && o.cur.every(function (c) { return isDone_({ status: c.status }); })) tot.done++;
      tot.late += o.late;
    }
    rows.push(o);
  });
  tot.review = reviewOff_() ? 0 : recs.filter(function (r) { return r.status === ST.sub || r.status === ST.chk; }).length;
  return { campus: campus, rows: rows, tot: tot, today: today, start: start };
}

// ---------- 表單管理 ----------
/** 一張表的設定版本代號：基本設定、欄位設定、指派任何一項改過就會變。標籤不算：Google 端還沒一鍵更新時，兩邊算出來會不一樣。 */
function formRev_(f: Form) {
  var a = assignRows_()[f.no] || {};
  return revOf_([f.no, f.full, f.item, f.cycles, f.resp, f.sup, f.ready, f.tpl, f.fmt, f.sched, f.page, str_(a['填寫人']), str_(a['審核人'])]);
}
function listFormConfig() {
  guard_('listFormConfig');
  return forms_().map(function (f) {
    return { no: f.no, rev: formRev_(f), name: f.name, item: f.item, cycles: f.cycles, resp: f.resp, sup: f.sup, sys: f.sys, kai: !!f.kai, remind: f.remind, hasSchema: !!f.schema && !f.kai, ready: f.ready,
             tpl: f.tpl, tplName: f.tplName, tplType: f.tplType, fmt: f.fmt, noExport: !!(f.schema && f.schema.noExport), builtIn: !!(FORM_DEFS[f.name] || FORM_DEFS[baseName_(f.name)]),
             sched: f.sched, schedText: f.schedText, tag: f.tag,
             assign: (assignRows_()[f.no] ? { fill: str_(assignRows_()[f.no]['填寫人']), review: str_(assignRows_()[f.no]['審核人']) } : null),
             assignees: assignees_(f).map(function (p) { return p.name; }), reviewers: reviewers_(f).map(function (p) { return p.name; }) };
  });
}
/** 改標籤。和自動判斷的一樣就留空白，之後改了凱琳的設定會跟著變。 */
function putTag_(t: Table, f: Form, tag: string) {
  if (TAGS.indexOf(tag) < 0) throw new Error('bad_tag');
  if (tag !== f.tag) t.sh.getRange(f.row, t.col['標籤']).setNumberFormat('@').setValue(tag === f.autoTag ? '' : tag);
}
/** 只改一張表的標籤：{no, tag}，回傳改完的 {no, tag}。 */
function saveFormTag(o: Input) {
  guard_('saveFormTag');
  o = o || {};
  return withLock_(function () {
    var f = formOf_(o.no), t = table_(FORMS_SHEET, FORM_EXTRA), seen: any = watch_(t, f.row);
    putTag_(t, f, o.tag);
    seen = seen();
    if (seen.items.length) log_('標籤', f.name, f.tag + '→' + o.tag, cellsUndo_('forms.manage', seen.items));
    MEMO_ = {};
    return { no: f.no, tag: formOf_(f.no).tag };
  });
}
/** 存一張表的設定：名稱、項次（組別）、週期、負責／督促單位、啟用填寫、範本檔ID、輸出格式、指定填寫人／審核人、標籤。 */
function saveFormConfig(o: Input) {
  guard_('saveFormConfig');
  o = o || {};
  return withLock_(function () {
    var head = ['序號', '週期', '其他週期', '評鑑項次', '表單名稱', '負責單位', '督促協助單位', '導入系統', '備註'].concat(FORM_EXTRA);
    var f = formOf_(o.no), t = table_(FORMS_SHEET, head);
    checkRev_(o.rev, formRev_(f));
    var seen: any = watch_(t, f.row), seenAs: any = null;
    if (o.name != null) {
      var nm0 = String(o.name).trim();
      if (!nm0) throw new Error('no_name');
      t.sh.getRange(f.row, t.col['表單名稱']).setNumberFormat('@').setValue(nm0);
    }
    if (o.item != null) {
      var its = String(o.item).trim().toUpperCase().split(/[、,，\/\s]+/).filter(Boolean);
      if (its.some(function (x) { return !/^[A-Z]\d+$/.test(x); })) throw new Error('bad_item');
      t.sh.getRange(f.row, t.col['評鑑項次']).setNumberFormat('@').setValue(its.join('、'));
    }
    if (o.cycle != null) {
      t.sh.getRange(f.row, t.col['週期']).setNumberFormat('@').setValue(String(o.cycle).trim());
      if (t.col['其他週期']) t.sh.getRange(f.row, t.col['其他週期']).setNumberFormat('@').setValue('');
    }
    if (o.resp != null) t.sh.getRange(f.row, t.col['負責單位']).setNumberFormat('@').setValue(String(o.resp).trim());
    if (o.sup != null) t.sh.getRange(f.row, t.col['督促協助單位']).setNumberFormat('@').setValue(String(o.sup).trim());
    if (o.ready != null) t.sh.getRange(f.row, t.col['啟用填寫']).setValue(o.ready ? '' : '否');
    if (o.tpl != null) {
      var id = String(o.tpl).replace(/^.*\/d\/([\w-]+).*$/, '$1').replace(/^.*[?&]id=([\w-]+).*$/, '$1').trim(), nm = '', ty = '';
      if (id) {
        var df = tplAllowed_(id);
        nm = df.getName(); ty = typeOfMime_(df.getMimeType());
      }
      setTpl_(t, f.row, id, nm, ty);
    }
    if (o.fmt != null) t.sh.getRange(f.row, t.col['輸出格式']).setValue(/^(PDF|Word|兩者)$/.test(o.fmt) ? o.fmt : 'PDF');
    if (o.sched != null) {
      var sc = normalizeSchedInput_(o.sched);
      t.sh.getRange(f.row, t.col['最初填寫日期']).setNumberFormat('@').setValue(sc.start);
      t.sh.getRange(f.row, t.col['排程間隔']).setNumberFormat('@').setValue(sc.interval);
      t.sh.getRange(f.row, t.col['每月幾號']).setNumberFormat('@').setValue(sc.dom);
      t.sh.getRange(f.row, t.col['每年月日']).setNumberFormat('@').setValue(sc.md);
    }
    if (o.tag != null) putTag_(t, f, o.tag);
    if (o.fill != null || o.review != null) {
      var at = table_(ASSIGN_SHEET, ASSIGN_HEAD), cur = assignRows_()[f.no];
      var row = cur ? cur._row : newRow_(at.sh);
      seenAs = watch_(at, row);
      at.sh.getRange(row, 1, 1, 4).setNumberFormat('@').setValues([[f.no, o.name ? String(o.name).trim() : f.name, String(o.fill || '').trim(), String(o.review || '').trim()]]);
    }
    seen = seen(); seenAs = seenAs ? seenAs() : { items: [], lines: [] };
    log_('表單設定', o.name ? String(o.name).trim() : f.name, seen.lines.concat(seenAs.lines).join('；') || '沒有改到東西', cellsUndo_('forms.manage', seen.items.concat(seenAs.items)));
    MEMO_ = {};
    return listFormConfig();
  });
}

/**
 * 改審核人，一次一張或很多張（表單設定的「改審核人」）。
 * o.forms＝[{no, rev}]，rev 是 listFormConfig 給的；有一張被別人改過就全部不存（conflict）。
 * o.duties＝[職務]：寫進督促協助單位，指定的審核人清掉，以後換人當這個職務就跟著換。
 * o.rows＝[員工列號]：寫進「指派」，督促協助單位不動。兩個給一個。
 */
function saveReviewers(o: Input) {
  guard_('saveReviewers');
  o = o || {};
  var uniq = function (l: any) { return l.filter(function (x: any, i: number) { return l.indexOf(x) === i; }); };
  var byDuty = o.duties != null, who = byDuty ? o.duties : o.rows, nos = Array.isArray(o.forms) ? o.forms.map(function (x: any) { return x && x.rev ? String(x.no) : ''; }) : [];
  if (!nos.length || nos.indexOf('') >= 0 || uniq(nos).length < nos.length || !Array.isArray(who) || !who.length || byDuty && o.rows != null) throw new Error('bad_request');
  if (!byDuty && !who.every(function (n) { return Number(n) > 1; })) throw new Error('bad_request');
  who = uniq(who.map((byDuty ? cleanTitle_ : Number) as (x: any) => any));
  return withLock_(function () {
    MEMO_ = {};                                                   // 等鎖的時候別人可能改過
    var all = allDuties_().map(function (d) { return d.title; });
    if (byDuty && who.some(function (t: any) { return all.indexOf(t) < 0; })) throw new Error('no_duty');
    var people = byDuty ? byTitles_(who.join('、')) : pickable_().filter(function (a) { return who.indexOf(a.row) >= 0; });
    if (!byDuty && people.length < who.length) throw new Error('no_account');
    var can = people.filter(function (a) { return permits_(keysOf_(a), 'review.do'); });
    if (!can.length || !byDuty && can.length < people.length) throw new Error('no_reviewer');
    var list = o.forms.map(function (x: any) { var f = formOf_(x.no); checkRev_(x.rev, formRev_(f)); return f; });
    var names = function (l: any) { return l.map(function (a: any) { return a.name; }).join('、'); }, was = names(reviewers_(list[0]));
    var t = table_(FORMS_SHEET, []), at = table_(ASSIGN_SHEET, ASSIGN_HEAD), rows = assignRows_(), items: any[] = [], done: any[] = [];
    var sup = byDuty ? who.join('、') : null, review = byDuty ? '' : people.map(function (a) { return a.id || a.name; }).join('、');
    list.forEach(function (f: any) {
      var a = rows[f.no], n = items.length, w;
      if (byDuty && f.sup !== sup) {
        w = watch_(t, f.row);
        t.sh.getRange(f.row, t.col['督促協助單位']).setNumberFormat('@').setValue(sup);
        items = items.concat(w().items);
      }
      if ((a ? str_(a['審核人']) : '') !== review) {
        var row = a ? a._row : newRow_(at.sh);
        w = watch_(at, row);
        if (a) at.sh.getRange(row, at.col['審核人']).setNumberFormat('@').setValue(review);
        else at.sh.getRange(row, 1, 1, 4).setNumberFormat('@').setValues([[f.no, f.name, '', review]]);
        items = items.concat(w().items);
      }
      if (items.length > n) done.push(f);
    });
    MEMO_ = {};
    if (done.length) {
      var to = '改成 ' + (byDuty ? sup + '（' + names(can) + '）' : names(can));
      if (done.length > 1) log_('審核人', done.length + ' 張表單', to + '：' + done.map(function (f) { return f.name; }).join('、'), cellsUndo_('forms.manage', items));
      else log_('審核人', done[0].name, to + (list.length === 1 && was ? '，原本是 ' + was : ''), cellsUndo_('forms.manage', items));
    }
    return listFormConfig();
  });
}

/** 系統管理員新增一個項次（一張表單）：序號自動編號，預設可在本系統填寫、尚未建立填寫頁。 */
function addFormItem(o: Input) {
  guard_('addFormItem');
  o = o || {};
  var name = String(o.name || '').trim(), item = String(o.item || '').trim().toUpperCase();
  var cycle = String(o.cycle || '').trim(), resp = String(o.resp || '').trim(), sup = String(o.sup || '').trim();
  if (!name) throw new Error('no_name');
  if (item && !/^[A-Z]\d+$/.test(item)) throw new Error('bad_item');
  return withLock_(function () {
    var head = ['序號', '週期', '其他週期', '評鑑項次', '表單名稱', '負責單位', '督促協助單位', '導入系統', '備註'].concat(FORM_EXTRA);
    var t = table_(FORMS_SHEET, head), rows = rows_(t);
    var dup = rows.some(function (r) { return firstLine_(str_(r['表單名稱'])) === firstLine_(name) && str_(r['評鑑項次']).toUpperCase() === item; });
    if (dup) throw new Error('dup_item');
    var max = 0;
    rows.forEach(function (r) { var n = parseInt(str_(r['序號']), 10); if (n > max) max = n; });
    var no = String(max + 1), vals = { '序號': no, '週期': cycle, '評鑑項次': item, '表單名稱': name, '負責單位': resp, '督促協助單位': sup, '導入系統': '', '備註': '' } as Dict;
    var width = Math.max.apply(null, Object.keys(t.col).map(function (k) { return t.col[k]; }).concat([head.length]));
    var line = []; for (var i = 0; i < width; i++) line.push('');
    Object.keys(vals).forEach(function (h) { if (t.col[h]) line[t.col[h] - 1] = vals[h]; });
    var newR = newRow_(t.sh);
    widen_(t.sh, line.length);
    t.sh.getRange(newR, 1, 1, line.length).setNumberFormat('@').setValues([line]);
    var fill = String(o.fill || '').trim(), review = String(o.review || '').trim();
    if (fill || review) {
      var at = table_(ASSIGN_SHEET, ASSIGN_HEAD);
      var arow = newRow_(at.sh);
      at.sh.getRange(arow, 1, 1, 4).setNumberFormat('@').setValues([[no, name, fill, review]]);
    }
    log_('新增表單項次', name, JSON.stringify({ no: no, item: item, cycle: cycle }), { type: 'formAdd', data: { no: no } });
    MEMO_ = {};
    return listFormConfig();
  });
}
/** 系統管理員刪除一個項次。已有填寫紀錄的表單不能刪（改用「停用」）；指派的人也一起移除。 */
function deleteFormItem(o: Input) {
  guard_('deleteFormItem');
  o = o || {};
  var f = formOf_(o.no);
  if (recRows_().some(function (r) { return r.no === f.no; })) throw new Error('has_records');
  return withLock_(function () {
    dropForm_(f);
    return listFormConfig();
  });
}

/** 填寫限制可以設定的欄位類型，與可用的規則。 */
var RULE_KEYS_ = ['req', 'min', 'max', 'int', 'maxLen', 'digits', 'pattern', 'patternMsg'];
function ruleFieldsOf_(schema: Schema) {
  var out: any[] = [];
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (fd) {
      if (fd.type === 'note' || fd.type === 'files') return;
      var r: Dict = {};
      RULE_KEYS_.forEach(function (k) { if (fd[k] != null) r[k] = fd[k]; });
      out.push({ k: fd.k, label: fd.label, type: fd.type || 'text', section: s.title || '', unit: fd.unit || '', rules: r });
    });
  });
  return out;
}
/** 管理者看到的填寫限制：每個可設定的欄位與目前的規則。 */
function getFieldRules(no: string) {
  guard_('getFieldRules');
  var f = formOf_(no);
  if (!f.schema || f.kai) throw new Error('no_schema');
  return { no: f.no, rev: formRev_(f), name: f.name, fields: ruleFieldsOf_(f.schema) };
}
/** 把一個欄位的規則整理成安全的值；不合規的丟錯，不寫進試算表。 */
function cleanRule_(fd: Field, r: any) {
  var out: Dict = {}, bad = function (m: string) { throw new Error('rule_bad:' + fd.label + '：' + m); };
  r = r || {};
  if (r.req) out.req = true;
  var num = function (v: any) { return v === '' || v == null ? null : Number(v); };
  if (fd.type === 'number') {
    if (num(r.min) != null) { if (!isFinite(num(r.min)!)) bad('最小值要是數字'); out.min = num(r.min); }
    if (num(r.max) != null) { if (!isFinite(num(r.max)!)) bad('最大值要是數字'); out.max = num(r.max); }
    if (out.min != null && out.max != null && out.min > out.max) bad('最小值不能大於最大值');
    if (r.int) out.int = true;
  } else if (fd.type === 'text' || fd.type === 'textarea' || !fd.type) {
    if (num(r.maxLen) != null) { if (!(num(r.maxLen)! >= 1)) bad('字數上限至少 1'); out.maxLen = Math.floor(num(r.maxLen)!); }
    if (fd.type !== 'textarea' && r.digits) out.digits = true;
    if (r.pattern) {
      try { new RegExp(String(r.pattern)); } catch (e) { bad('格式的正規表示式寫錯了'); }
      if (!safePattern_(r.pattern)) bad('格式的正規表示式過於複雜');
      out.pattern = String(r.pattern);
      if (r.patternMsg) out.patternMsg = String(r.patternMsg).slice(0, 60);
    }
  } else if (fd.type === 'date') {
    ['min', 'max'].forEach(function (k) {
      var v = String(r[k] || '').trim();
      if (!v) return;
      if (v !== 'today' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) bad('日期要是 YYYY-MM-DD 或「today」');
      out[k] = v;
    });
    if (out.min && out.max && out.min !== 'today' && out.max !== 'today' && out.min > out.max) bad('最早日期不能晚於最晚日期');
  }
  return out;
}
/** 存一張表的填寫限制：把規則寫進「欄位設定」（完整的欄位設定 JSON），其他欄位不動。 */
function saveFieldRules(o: Input) {
  guard_('saveFieldRules');
  o = o || {};
  return withLock_(function () {
    var f = formOf_(o.no);
    if (!f.schema || f.kai) throw new Error('no_schema');
    checkRev_(o.rev, formRev_(f));
    var schema = JSON.parse(JSON.stringify(f.schema)), rules = o.rules || {}, touched = 0;
    schema.sections.forEach(function (s: any) {
      (s.fields || []).forEach(function (fd: Field) {
        if (!Object.prototype.hasOwnProperty.call(rules, fd.k)) return;
        if (fd.type === 'note' || fd.type === 'files') return;
        RULE_KEYS_.forEach(function (k) { delete fd[k]; });
        var clean = cleanRule_(fd, rules[fd.k]);
        Object.keys(clean).forEach(function (k) { fd[k] = clean[k]; });
        touched++;
      });
    });
    var t = table_(FORMS_SHEET, FORM_EXTRA), seen = watch_(t, f.row);
    t.sh.getRange(f.row, t.col['欄位設定']).setNumberFormat('@').setValue(JSON.stringify(schema));
    log_('填寫限制', f.name, touched + ' 個欄位', cellsUndo_('forms.manage', seen().items));
    MEMO_ = {};
    return getFieldRules(o.no);
  });
}

/** 驗證表單欄位設定（schema）結構；回傳欄位總數，不合法直接丟 bad_schema。 */
function validateSchema_(s: any) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.sections) || !s.sections.length) {
    throw new Error('bad_schema');
  }
  var seen: Dict = {}, totalFields = 0;
  var okTypes: Dict<number> = { text: 1, textarea: 1, number: 1, date: 1, time: 1, radio: 1, checks: 1, select: 1, staff: 1, files: 1, note: 1, checklist: 1, table: 1 };
  s.sections.forEach(function (sec: Section) {
    if (!sec || typeof sec !== 'object' || !String(sec.title || '').trim() || !Array.isArray(sec.fields)) {
      throw new Error('bad_schema');
    }
    sec.fields.forEach(function (fd: Field) {
      if (!fd || typeof fd !== 'object') throw new Error('bad_schema');
      var k = String(fd.k || '').trim();
      if (!k || seen[k]) throw new Error('bad_schema');
      seen[k] = 1;
      var tp = fd.type || 'text';
      if (!okTypes[tp]) throw new Error('bad_schema');
      if (tp !== 'note' && !String(fd.label || '').trim()) throw new Error('bad_schema');
      if (fd.pattern && !safePattern_(fd.pattern)) throw new Error('bad_schema');
      if (tp === 'radio' || tp === 'checks' || tp === 'select') {
        if (!Array.isArray(fd.options) || !fd.options.length) throw new Error('bad_schema');
      }
      if (tp === 'checklist') {
        if (!Array.isArray(fd.options) || !fd.options.length || !Array.isArray(fd.items)) throw new Error('bad_schema');
        var itemSeen: Dict = {};
        fd.items.forEach(function (it: any) {
          var ik = it && String(it.k || '').trim();
          if (!ik || itemSeen[ik] || !String(it.label || '').trim()) throw new Error('bad_schema');
          itemSeen[ik] = 1;
        });
      }
      if (tp === 'table') {
        if (!Array.isArray(fd.cols) || !fd.cols.length) throw new Error('bad_schema');
        var colSeen: Dict = {};
        fd.cols.forEach(function (c: any) {
          var ck = c && String(c.k || '').trim();
          if (!ck || colSeen[ck] || !String(c.label || '').trim()) throw new Error('bad_schema');
          colSeen[ck] = 1;
          if (c.pattern && !safePattern_(c.pattern)) throw new Error('bad_schema');
        });
      }
      totalFields++;
    });
  });
  return totalFields;
}

/** 讀取一張表的完整欄位設定（視覺化表單欄位建構器用）：含既有設定或空白範本、是否有歷史紀錄、內建表單範本清單。 */
function getFormSchema(no: string) {
  guard_('getFormSchema');
  var f = formOf_(no);
  var hasRecords = recRows_().some(function (r) { return r.no === f.no; });
  var t = table_(FORMS_SHEET, FORM_EXTRA);
  var rawCustom = str_(t.sh.getRange(f.row, t.col['欄位設定']).getValues()[0][0]);
  var defaultSchema = {
    sections: [{
      title: '基本資料',
      fields: [
        { k: 'date', label: '日期', type: 'date', auto: 'today', req: true },
        { k: 'who', label: '填寫人', type: 'staff', auto: 'me', req: true }
      ]
    }]
  };
  var builtInPresets = Object.keys(FORM_DEFS).sort().map(function (name) {
    return { name: name, schema: FORM_DEFS[name] };
  });
  return {
    no: f.no,
    rev: formRev_(f),
    name: f.name,
    hasRecords: hasRecords,
    hasCustom: !!rawCustom,
    ready: f.ready,
    schema: f.page ? JSON.parse(JSON.stringify(f.page)) : defaultSchema,
    builtInPresets: builtInPresets
  };
}

/** 儲存一張表的完整欄位設定 JSON 到表單清單「欄位設定」；enableReady 為 true 時同步開放填寫。 */
function saveFormSchema(o: Input) {
  guard_('saveFormSchema');
  o = o || {};
  return withLock_(function () {
    var f = formOf_(o.no);
    checkRev_(o.rev, formRev_(f));
    var totalFields = validateSchema_(o.schema);
    var json = JSON.stringify(o.schema);
    if (json.length > CHUNK) throw new Error('bad_schema');
    var t = table_(FORMS_SHEET, FORM_EXTRA), seen = watch_(t, f.row);
    t.sh.getRange(f.row, t.col['欄位設定']).setNumberFormat('@').setValue(json);
    if (o.enableReady === true) {
      t.sh.getRange(f.row, t.col['啟用填寫']).setValue('');
    }
    log_('欄位設定', f.name, o.schema.sections.length + ' 區段／' + totalFields + ' 欄位' + (o.enableReady === true ? '（開放填寫）' : ''), cellsUndo_('forms.manage', seen().items));
    MEMO_ = {};
    return getFormSchema(o.no);
  });
}

// ---------- 範本自動解析成表單欄位設定（Word／Excel／PDF／圖片） ----------
var TPL_SYS_TAGS_: Dict<1> = { 機構名稱: 1, 表單名稱: 1, 期別: 1, 填寫人: 1, 填寫日期: 1, 審核人: 1, 審核日期: 1, 審核意見: 1 };
var TPL_SKIP_LABELS_ = /^(核章|簽章|簽名|主管核章|主任核章|院長|主任|副主任|單位主管|承辦人|製表|頁次|編號|表單編號|填寫人簽章|家屬／同意人簽章|單位主管審核|主任／院長複核|填寫週期|標記|檢查項目|查核項目|檢核項目)$/;
var TPL_OPT_WORDS_ = /^(符合|不符合|正常|異常|是|否|有|無|完成|未完成|已完成|合格|不合格|已完備|需補強|不適用|良|劣|良好|待改善|改善中|✓|✔|×|✕|○|△)$/;
var TPL_TAP_CELL_RE_ = /^[✓✔√vV]\s*[\/／]\s*[×✕✗xX]$/;
var TPL_BOX_CELL_RE_ = /^[□☐○◯◎口]$|^\[\s*\]$/;
var TPL_TYPE_BADGE_RE_ = /\s*(?:date\s*[×x]\s*2|time\s*[×x]\s*2|radio\s*\d+選\d+|seg\s*\d+選\d+|tap\s*[✓✔√vV]\s*[\/／]\s*[×✕✗xX]|checks\s*複選|select\s*下拉|staff\s*單選|staff\s*多選|number\s*整數|number\s*小數|show\s*條件題|textarea|checklist|pattern|digits|number|select|checks|radio|staff|files|date|time|text|note)\s*$/i;

function tplCleanLabel_(s: string) {
  var t = String(s || '').replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^\d+[、.．)\）]\s*/, '').replace(/[：:\s]+$/g, '');
  t = t.replace(TPL_TYPE_BADGE_RE_, '').replace(/\s*\*\s*$/, '').replace(/[（(][^）)]*(選填|必填|單選|複選|下拉)[^）)]*[）)]/g, '').trim();
  return t;
}
function tplExtractHint_(rawLabel: string, sample: string) {
  var all = String(rawLabel || '') + ' ' + String(sample || '');
  var h = { req: /\*/.test(String(rawLabel || '')) || /並必填/.test(String(sample || '')), badge: '' };
  if (/date\s*[×x]\s*2/i.test(all) || /自\s*[_＿\/]+\s*至\s*[_＿\/]+/.test(all)) h.badge = 'date2';
  else if (/time\s*[×x]\s*2/i.test(all) || /開始\s*[_＿:]+\s*結束\s*[_＿:]+/.test(all)) h.badge = 'time2';
  else if (/show\s*條件題|僅於上方勾選/.test(all)) h.badge = 'show';
  else if (/staff\s*多選/i.test(all)) h.badge = 'staff_multi';
  else if (/staff\s*單選|對應系統在職員工|請選擇同仁/i.test(all)) h.badge = 'staff';
  else if (/checks\s*複選/i.test(all)) h.badge = 'checks';
  else if (/radio/i.test(all)) h.badge = 'radio';
  else if (/select\s*下拉|下拉選單/i.test(all)) h.badge = 'select';
  else if (/textarea|多行文字/i.test(all)) h.badge = 'textarea';
  else if (/number\s*整數|整數限制/i.test(all)) h.badge = 'number_int';
  else if (/number\s*小數|數值範圍/i.test(all)) h.badge = 'number';
  else if (/digits|僅限填寫數字|只能填數字/i.test(all)) h.badge = 'digits';
  else if (/pattern|格式驗證/i.test(all)) h.badge = 'pattern';
  else if (/\bdate\b/i.test(String(rawLabel || '')) || /YYYY-MM-DD/.test(all)) h.badge = 'date';
  else if (/\btime\b/i.test(String(rawLabel || '')) || /HH:MM|24\s*小時制/.test(all)) h.badge = 'time';
  else if (/tap\s*[✓✔]/i.test(all) || /^\s*[✓✔]\s*[\/／]\s*[×✕]\s*$/.test(String(sample || ''))) h.badge = 'tap';
  else if (/seg\s*\d+選\d+/i.test(all)) h.badge = 'seg';
  return h;
}
function tplBoxOpts_(text: string) {
  var s = String(text || '').replace(/\n+/g, ' ').trim();
  if (!/[□☐■☑○◯◎]/.test(s)) return null;
  var parts = s.split(/[□☐■☑○◯◎]/).map(function (x) {
    return x.replace(/[（(][^）)]*請說明[^）)]*[）)]/g, '').replace(/[（(]選此項[^）)]*[）)]/g, '')
      .replace(/[：:、,，;；()\s]+$/g, '').trim();
  }).filter(function (x) { return x && x.length <= 22 && !/^其他同仁$/.test(x); });
  var uniq = parts.filter(function (x, i) { return parts.indexOf(x) === i; });
  return uniq.length >= 2 && uniq.length <= 16 ? uniq : null;
}
function tplSelectOpts_(text: string) {
  var s = String(text || '').replace(/\n+/g, ' ').trim();
  var m = s.match(/選項[：:]\s*([^\n]+)/);
  if (!m) return null;
  var parts = m[1].split(/[／\/、,，]+/).map(function (x) { return x.trim(); }).filter(function (x) { return x && x.length <= 20; });
  var uniq = parts.filter(function (x, i) { return parts.indexOf(x) === i; });
  return uniq.length >= 2 ? uniq : null;
}
function tplIsBlankVal_(s: string) {
  var raw = String(s || '').trim();
  if (!raw) return true;
  if (/^\{\{[^}]+\}\}$/.test(raw)) return true;
  if (TPL_TAP_CELL_RE_.test(raw)) return true;
  if (TPL_BOX_CELL_RE_.test(raw)) return true;
  if (/^(上午|早班|白天)\s*[／\/]\s*(下午|晚班|夜間)/.test(raw)) return true;
  if (/^(格式|選項|整數限制|數值範圍|一般單行文字|多行文字輸入區|選填多行文字|僅限填寫數字|▼|※|自\s*_|開始\s*_)/.test(raw)) return true;
  if (/YYYY-MM-DD|HH:MM|格式驗證|整數限制|數值範圍|選項[：:]|請選擇|預設今日|最多\s*\d+\s*字|對應系統|僅於上方勾選|僅限填寫數字|多行文字/.test(raw)) return true;
  var t = raw.replace(/[\s_＿\-－─—.．/／年日月時分點°℃%％()（）【】\[\]09:：至自開始結束人小時制24]+/g, '');
  return !t;
}
function tplMakeKey_(label: string, used: Dict, hintKey?: string) {
  var base = hintKey || '';
  if (!base) {
    var l = String(label || '');
    if (/起始日期|開始日期|起日/.test(l)) base = 'startDate';
    else if (/結束日期|迄日/.test(l)) base = 'endDate';
    else if (/日期/.test(l)) base = 'date';
    else if (/開始時間/.test(l)) base = 'startTime';
    else if (/結束時間/.test(l)) base = 'endTime';
    else if (/時間|時段/.test(l)) base = 'time';
    else if (/填寫人|檢查人|巡檢人|記錄人|紀錄人|執行人|負責人/.test(l)) base = 'who';
    else if (/工作人員|參與人員/.test(l)) base = 'staff';
    else if (/住民|姓名/.test(l)) base = 'name';
    else if (/電話|手機/.test(l)) base = 'phone';
    else if (/身分證/.test(l)) base = 'idNo';
    else if (/體溫|溫度|室溫/.test(l)) base = 'temp';
    else if (/人數/.test(l)) base = 'count';
    else if (/編號|床號|房號/.test(l)) base = 'code';
    else if (/設備|類別/.test(l)) base = 'equip';
    else if (/地點|場所|樓層|區域/.test(l)) base = 'place';
    else if (/總評|結果/.test(l)) base = 'result';
    else if (/意識/.test(l)) base = 'consciousness';
    else if (/滿意度/.test(l)) base = 'satisfaction';
    else if (/理由|導因/.test(l)) base = 'reason';
    else if (/改善|處理|處置|異常原因/.test(l)) base = 'fix';
    else if (/摘要/.test(l)) base = 'summary';
    else if (/附件|佐證/.test(l)) base = 'files';
    else if (/備註|說明/.test(l)) base = 'note';
    else if (/項目|檢查/.test(l)) base = 'items';
    else base = 'f';
  }
  base = String(base).replace(/[^a-zA-Z0-9_\u4e00-\u9fff]/g, '') || 'f';
  var k = base, i = 1;
  while (used[k]) { k = base + '_' + (++i); }
  used[k] = 1;
  return k;
}
function tplApplyRules_(fd: Field, sample: string) {
  var s = String(sample || '');
  var ml = s.match(/最多\s*(\d+)\s*字/);
  if (ml) fd.maxLen = Number(ml[1]);
  if (fd.type === 'number') {
    var rg = s.match(/(-?\d+(?:\.\d+)?)\s*[～~—-]\s*(-?\d+(?:\.\d+)?)/);
    if (rg) { fd.min = Number(rg[1]); fd.max = Number(rg[2]); }
    if (/整數/.test(s)) fd.int = true;
    if (/℃|°C/.test(s) && !fd.unit) fd.unit = '°C';
    else if (/人\b|人數/.test(s) && !fd.unit) fd.unit = '人';
  }
  if (fd.type === 'text') {
    if (/僅限填寫數字|只能填數字/.test(s)) fd.digits = true;
    if (/手機.*09.*10|09_+/.test(s) || /聯絡電話|手機/.test(fd.label)) {
      if (/手機|09/.test(s)) { fd.pattern = '^09\\d{8}$'; fd.patternMsg = '手機請填 09 開頭 10 碼'; }
    }
    if (/1\s*碼英文.*9\s*碼數字/.test(s) || /身分證/.test(fd.label)) {
      fd.pattern = '^[A-Z][12]\\d{8}$'; fd.patternMsg = '身分證字號格式不對（1 個英文字母加 9 碼數字）';
    }
  }
  return fd;
}
function tplInferFields_(rawLabel: string, sample: string, used: Dict, prevField: Field | null) {
  var h = tplExtractHint_(rawLabel, sample);
  var lab = tplCleanLabel_(rawLabel);
  if (!lab || lab.length > 30 || TPL_SKIP_LABELS_.test(lab)) return [];
  // 雙日期／雙時間欄位自動拆為起、迄兩欄
  if (h.badge === 'date2') {
    var f1: Field = { k: tplMakeKey_(lab + '起始日期', used, 'startDate'), label: lab + '（起）', type: 'date' };
    var f2: Field = { k: tplMakeKey_(lab + '結束日期', used, 'endDate'), label: lab + '（迄）', type: 'date' };
    if (h.req) { f1.req = true; f2.req = true; }
    return [f1, f2];
  }
  if (h.badge === 'time2') {
    var t1: Field = { k: tplMakeKey_(lab + '開始時間', used, 'startTime'), label: lab + '（開始）', type: 'time' };
    var t2: Field = { k: tplMakeKey_(lab + '結束時間', used, 'endTime'), label: lab + '（結束）', type: 'time' };
    if (h.req) { t1.req = true; t2.req = true; }
    return [t1, t2];
  }
  var fd: Field = { k: tplMakeKey_(lab, used), label: lab, type: 'text' };
  if (h.req) fd.req = true;
  if (h.badge === 'staff_multi') { fd.type = 'staff'; fd.multi = true; return [fd]; }
  if (h.badge === 'staff') {
    fd.type = 'staff';
    if (/填寫人|檢查人|負責人/.test(lab)) fd.auto = 'me';
    return [fd];
  }
  var selOpts = tplSelectOpts_(sample);
  if (selOpts || h.badge === 'select') {
    fd.type = 'select';
    fd.options = selOpts || ['選項一', '選項二'];
    return [fd];
  }
  var boxOpts = tplBoxOpts_(sample);
  if (boxOpts) {
    var isChecks = h.badge === 'checks' || /複選|多選|可多選|理由|導因/.test(lab) || (/[□☐]/.test(String(sample || '')) && !/[○◯]/.test(String(sample || '')) && boxOpts.length >= 3);
    fd.type = isChecks ? 'checks' : 'radio';
    fd.options = boxOpts;
    return [fd];
  }
  if (h.badge === 'show') {
    fd.type = 'textarea';
    var sm = String(sample || '').match(/勾選[「『"]([^」』"]+)[」』"]/);
    if (sm && prevField && prevField.k) fd.show = { k: prevField.k, eq: sm[1] };
    return [tplApplyRules_(fd, sample)];
  }
  if (h.badge === 'date' || /日期/.test(lab) || /年\s*[_＿]*\s*月\s*[_＿]*\s*日/.test(String(sample || ''))) {
    fd.type = 'date';
    if (/^(填寫|檢查|巡檢|紀錄|記錄)?日期$/.test(lab) || /預設今日/.test(String(sample || ''))) fd.auto = 'today';
  } else if (h.badge === 'time' || /時間|時段/.test(lab)) {
    fd.type = 'time';
  } else if (/填寫人|檢查人|巡檢人|記錄人|紀錄人|護理師|社工|照顧服務員|負責人/.test(lab)) {
    fd.type = 'staff';
    if (/^(填寫|檢查|巡檢|紀錄|記錄|負責)人/.test(lab)) fd.auto = 'me';
  } else if (h.badge === 'textarea' || /備註|說明|情形|原因|處理|處置|改善|摘要|內容|經過|評估|建議|會議紀錄|討論事項|措施/.test(lab)) {
    fd.type = 'textarea';
  } else if (h.badge === 'number_int' || h.badge === 'number' || /溫度|體溫|室溫|濕度|人數|數量|次數|金額|份數|脈搏|血壓|血糖|體重|身高|劑量/.test(lab)) {
    fd.type = 'number';
    if (h.badge === 'number_int') fd.int = true;
    if (/溫度|體溫|室溫/.test(lab)) fd.unit = '°C';
    else if (/濕度/.test(lab)) fd.unit = '%';
    else if (/人數/.test(lab)) { fd.unit = '人'; fd.int = true; fd.min = 0; }
    else if (/次數/.test(lab)) { fd.unit = '次'; fd.int = true; fd.min = 0; }
  } else if (h.badge === 'digits') {
    fd.type = 'text'; fd.digits = true;
  }
  return [tplApplyRules_(fd, sample)];
}
function tplParsePlaceholders_(blocks: Block[], used: Dict) {
  var allText: any[] = [];
  blocks.forEach(function (b) {
    if (b.t === 'p') allText.push(b.text || '');
    else if (b.t === 'table') (b.rows || []).forEach(function (r: any) { allText.push(r.join(' ')); });
  });
  var tags: string[] = [], seenTag: Dict = {};
  var re = /\{\{([^}]+)\}\}/g;
  allText.forEach(function (line) {
    var m;
    while ((m = re.exec(line)) !== null) {
      var raw = m[1].trim();
      if (!raw || TPL_SYS_TAGS_[raw] || seenTag[raw]) continue;
      seenTag[raw] = 1;
      tags.push(raw);
    }
  });
  if (!tags.length) return null;
  var basic: any[] = [], clMap: Dict = {}, tbMap: Dict = {};
  tags.forEach(function (raw) {
    var box = /:框$/.test(raw);
    var clean = raw.replace(/:框$/, '');
    var parts = clean.split('.');
    if (parts.length === 1) {
      if (used[clean]) return;
      used[clean] = 1;
      var fd: Field = { k: clean, label: clean, type: box ? 'radio' : 'text' };
      if (box) fd.options = ['是', '否'];
      else if (/date|日期/i.test(clean)) { fd.type = 'date'; fd.auto = 'today'; }
      else if (/time|時間/i.test(clean)) fd.type = 'time';
      else if (/who|填寫人|檢查人/i.test(clean)) { fd.type = 'staff'; fd.auto = 'me'; }
      basic.push(fd);
    } else if (parts.length === 2 || (parts.length === 3 && parts[2] === '說明')) {
      var gk = parts[0], sk = parts[1];
      if (parts.length === 3 || /^i\d+$|^f\d+$/i.test(sk)) {
        clMap[gk] = clMap[gk] || { k: gk, items: {}, order: [] };
        if (!clMap[gk].items[sk]) { clMap[gk].items[sk] = { k: sk, label: sk }; clMap[gk].order.push(sk); }
      } else {
        tbMap[gk] = tbMap[gk] || { k: gk, cols: {}, order: [] };
        if (!tbMap[gk].cols[sk]) { tbMap[gk].cols[sk] = { k: sk, label: sk, type: 'text' }; tbMap[gk].order.push(sk); }
      }
    }
  });
  var fields = basic.slice();
  Object.keys(clMap).forEach(function (gk) {
    if (used[gk]) return;
    used[gk] = 1;
    var c = clMap[gk];
    fields.push({ k: gk, label: '檢查項目', type: 'checklist', options: ['符合', '不符合', '不適用'], noteOn: '不符合', req: true,
      items: c.order.map(function (sk: any) { return c.items[sk]; }) });
  });
  Object.keys(tbMap).forEach(function (gk) {
    if (used[gk]) return;
    used[gk] = 1;
    var tb = tbMap[gk];
    fields.push({ k: gk, label: '明細表格', type: 'table', cols: tb.order.map(function (sk: any) { return tb.cols[sk]; }) });
  });
  return fields.length ? { sections: [{ title: '基本資料', fields: fields }] } : null;
}
function tplIsSignTable_(cleanRows: string[][]) {
  var flat = cleanRows.map(function (r) { return r.join(' '); }).join(' ');
  return cleanRows.length <= 3 && /填寫人簽章|單位主管審核|主任／院長複核|核章/.test(flat) && !/檢查項目|住民姓名/.test(flat);
}
function tplParseTable_(rows: string[][], used: Dict, secTitle: string) {
  var cleanRows = (rows || []).map(function (r) {
    return (r || []).map(function (c) { return String(c == null ? '' : c).replace(/\s+/g, ' ').trim(); });
  }).filter(function (r) { return r.some(function (c) { return c; }); });
  if (!cleanRows.length || tplIsSignTable_(cleanRows)) return null;
  var head = cleanRows[0], colsN = head.length;
  // 1) 檢查表：表頭含「項目／內容／檢查」且有結果選項欄（符合／不符合／正常／異常…）或資料列含 ○／□ 選項
  var itemCol = -1, optCols: any[] = [], noteCol = -1, groupCol = -1;
  head.forEach(function (h, i) {
    if (itemCol < 0 && /項目|內容|查核|檢查|檢核|事項/.test(h)) itemCol = i;
    else if (groupCol < 0 && /類別|分組|項目別|區域|設備|分類/.test(h)) groupCol = i;
    else if (TPL_OPT_WORDS_.test(h)) optCols.push({ i: i, name: h });
    else if (noteCol < 0 && /備註|說明|異常|處理|原因/.test(h)) noteCol = i;
  });
  if (itemCol >= 0 && cleanRows.length >= 2 && !head.some(function (h, i) { return i !== itemCol && !!tplBoxOpts_(h); })) {
    var clOpts = optCols.map(function (x) { return x.name; });
    if (clOpts.length < 2) {
      for (var r1 = 1; r1 < Math.min(cleanRows.length, 6); r1++) {
        for (var c1 = 0; c1 < cleanRows[r1].length; c1++) {
          if (c1 === itemCol || c1 === groupCol) continue;
          var bo = tplBoxOpts_(cleanRows[r1][c1]);
          if (bo) { clOpts = bo; break; }
        }
        if (clOpts.length >= 2) break;
      }
    }
    if (clOpts.length >= 2) {
      var items = [], curG = '';
      for (var ri = 1; ri < cleanRows.length; ri++) {
        var row = cleanRows[ri];
        var nonEmpty = row.filter(function (x) { return x; });
        if (!nonEmpty.length) continue;
        if (groupCol < 0 && nonEmpty.length === 1 && row[0] === nonEmpty[0] && cleanRows.length > 3) {
          var t0 = nonEmpty[0], nextLab = (cleanRows[ri + 1] && cleanRows[ri + 1][itemCol]) || '';
          var isGrp = /^群組|^【.+】$/.test(t0) || /^[一二三四五六七八九十]+[、.．]/.test(t0) || (t0.length <= 4 && nextLab.length > t0.length + 1);
          if (isGrp && !TPL_SKIP_LABELS_.test(t0)) { curG = t0.replace(/^【|】$/g, ''); continue; }
        }
        if (groupCol >= 0 && row[groupCol]) curG = row[groupCol];
        var label = String(row[itemCol] || '').replace(/^\d+[、.．]\s*/, '').trim();
        var cleanItLab = tplCleanLabel_(label);
        if (!cleanItLab || TPL_SKIP_LABELS_.test(cleanItLab)) continue;
        var it: Dict = { k: 'i' + (items.length + 1), label: label };
        if (curG) it.g = curG;
        items.push(it);
      }
      if (items.length) {
        var noteOn = clOpts.filter(function (o) { return /不符|異常|否|無|未|劣|待|需|×|✕/.test(o); })[0] || clOpts[1] || '';
        var clFd: Dict = { k: tplMakeKey_('檢查項目', used, 'items'), label: secTitle || '檢查項目', type: 'checklist', options: clOpts, req: true, items: items };
        if (noteOn) clFd.noteOn = noteOn;
        return { kind: 'section', title: secTitle || '檢查項目', fields: [clFd] };
      }
    }
  }
  // 2) 鍵值對表單格（常見 2 欄或 4 欄／6 欄「標籤｜空白或提示或選項」，第一列第 2 格須為值格而非欄位表頭）
  var kvPairs: any[] = [], kvHits = 0, totalPairs = 0;
  var headValLike = colsN >= 2 && (tplIsBlankVal_(head[1]) || !!tplBoxOpts_(head[1]) || !!tplSelectOpts_(head[1]));
  if ((colsN === 2 || colsN === 4 || colsN === 6) && headValLike) {
    cleanRows.forEach(function (row) {
      for (var ci = 0; ci + 1 < row.length; ci += 2) {
        var kCell = row[ci], vCell = row[ci + 1];
        if (!kCell) continue;
        totalPairs++;
        if (kCell.length <= 36 && (tplIsBlankVal_(vCell) || !!tplBoxOpts_(vCell) || !!tplSelectOpts_(vCell))) {
          kvHits++;
          kvPairs.push([kCell, vCell]);
        }
      }
    });
  }
  if (kvPairs.length >= 1 && kvHits >= totalPairs * 0.55) {
    var kvFields: any[] = [];
    kvPairs.forEach(function (p) {
      var prev = kvFields.length ? kvFields[kvFields.length - 1] : null;
      var fds = tplInferFields_(p[0], p[1], used, prev);
      fds.forEach(function (fd) { kvFields.push(fd); });
    });
    if (kvFields.length) return { kind: secTitle ? 'section' : 'fields', title: secTitle || '基本資料', fields: kvFields };
  }
  // 3) 一般明細／矩陣表格（表頭為 2–12 欄）
  if (colsN >= 2 && colsN <= 12) {
    var validHeads = head.filter(function (h) { return h && h.length <= 24; });
    if (validHeads.length >= 2) {
      var fixedRows = [];
      for (var r2 = 1; r2 < cleanRows.length; r2++) {
        var rw = cleanRows[r2];
        if (rw[0] && rw[0].length <= 22 && rw.slice(1).every(tplIsBlankVal_)) fixedRows.push(rw[0]);
      }
      var isFixed = fixedRows.length >= 2 && fixedRows.length === cleanRows.length - 1;
      var isNumMatrix = /人數|數值|統計/.test(String(secTitle || '') + ' ' + head[0]);
      var colUsed: Dict = {}, cols: any[] = [];
      head.forEach(function (rawH, idx) {
        if (isFixed && idx === 0) return; // 固定列的第一欄是列標題（rows），不重複成輸入欄
        var lb = tplCleanLabel_(rawH);
        if (!lb || lb.length > 26) return;
        var sampleCell = '';
        for (var sr = 1; sr < cleanRows.length; sr++) {
          if (cleanRows[sr] && cleanRows[sr][idx]) { sampleCell = cleanRows[sr][idx]; break; }
        }
        var ch = tplExtractHint_(rawH, sampleCell);
        var ck = tplMakeKey_(lb, colUsed, 'c' + (idx + 1));
        var col: Dict = { k: ck, label: lb, type: 'text' };
        if (ch.badge === 'tap' || TPL_TAP_CELL_RE_.test(sampleCell) || TPL_BOX_CELL_RE_.test(sampleCell) || /符合|正常|完成|打勾|確認|檢核/.test(lb)) {
          col.type = 'select'; col.options = ['✓', '×'];
        } else if (ch.badge === 'seg' || /^(上午|早班|白天)\s*[／\/]\s*(下午|晚班|夜間)/.test(sampleCell)) {
          col.type = 'select'; col.options = sampleCell.split(/[／\/]/).map(function (x) { return x.trim(); }).filter(Boolean);
          if (col.options.length < 2) col.options = ['上午', '下午'];
        } else if (ch.badge === 'select') {
          col.type = 'select'; col.options = ['項目一', '項目二'];
        } else if (ch.badge === 'date' || /日期/.test(lb)) {
          col.type = 'date';
        } else if (ch.badge === 'time' || /時間/.test(lb)) {
          col.type = 'time';
        } else if (isNumMatrix || /溫度|體溫|室溫|濕度|人數|數量|次數|金額|份數/.test(lb)) {
          col.type = 'number'; col.int = true; col.min = 0;
        }
        cols.push(col);
      });
      if (cols.length >= 1) {
        var tbFd: Dict = { k: tplMakeKey_(secTitle || '明細', used, 'tbl'), label: secTitle || '明細表格', type: 'table', cols: cols };
        if (isFixed) tbFd.rows = fixedRows;
        return { kind: 'section', title: secTitle || '表單明細', fields: [tbFd] };
      }
    }
  }
  return null;
}
function tplSecHeading_(txt: string) {
  var m = String(txt || '').trim().match(/^[一二三四五六七八九十]+[、.．]\s*([^（(\n]+)/);
  if (!m) return '';
  var t = m[1].replace(TPL_TYPE_BADGE_RE_, '').replace(/\s*(text|date|time|number|staff|radio|checks|show|textarea|note|checklist|table|files)[\s\/a-z()×+,-]*$/i, '').trim();
  return t && t.length <= 24 ? t : '';
}
/** 預處理：Google Drive PDF 轉檔常把章節標題列（一、…）、【填寫說明】、【附件】包進表格列，先拆回獨立段落再交給表格解析器。 */
function tplNormalizeBlocks_(blocks: any[]) {
  var out: any[] = [];
  (blocks || []).forEach(function (b) {
    if (!b || b.t !== 'table') { if (b) out.push(b); return; }
    var buf: any[] = [];
    var flush = function () { if (buf.length) { out.push({ t: 'table', rows: buf }); buf = []; } };
    (b.rows || []).forEach(function (r: any) {
      var cells = (r || []).map(function (c: any) { return String(c == null ? '' : c).replace(/\s+/g, ' ').trim(); });
      var nonEmpty = cells.filter(function (x: any) { return x; });
      if (!nonEmpty.length) return;
      var first = nonEmpty[0];
      var isBanner = nonEmpty.length <= 2 && !!tplSecHeading_(first) && (nonEmpty.length === 1 || /^[a-z0-9\s\/()×+✓✔√×✕,.\-–—簽核]+$/i.test(nonEmpty[1]));
      var isSpecialNote = nonEmpty.length === 1 && (/^【[^】]*說明[^】]*】/.test(first) || /^【[^】]*(附件|照片|掃描)[^】]*】/.test(first) || /對應系統\s*files\s*欄位/.test(first));
      if (isBanner || isSpecialNote) {
        flush();
        out.push({ t: 'p', text: first });
      } else {
        buf.push(r);
      }
    });
    flush();
  });
  return out;
}
/** 從文件區塊（段落與表格）自動推測表單 schema；同時支援 Word／Excel 結構化表格與 PDF OCR 段落。 */
function parseTemplateBlocks_(blocks: any[], formName: string) {
  if (!Array.isArray(blocks) || !blocks.length) return null;
  blocks = tplNormalizeBlocks_(blocks);
  var fromTags = tplParsePlaceholders_(blocks, {});
  if (fromTags) {
    try { validateSchema_(fromTags); return fromTags; } catch (e) {}
  }
  var used: Dict = {}, sections: any[] = [], curSec: any = null, nextTblTitle = '';
  var ensureSec = function (title?: string) {
    if (!curSec || (title && curSec.title !== title)) {
      curSec = { title: title || '基本資料', fields: [] };
      sections.push(curSec);
    }
    return curSec;
  };
  var pendingLabel = '', pendingSample: any[] = [];
  var flushPending = function () {
    if (!pendingLabel) return;
    var sec = ensureSec();
    var prev = sec.fields.length ? sec.fields[sec.fields.length - 1] : null;
    var fds = tplInferFields_(pendingLabel, pendingSample.join(' '), used, prev);
    fds.forEach(function (fd) { sec.fields.push(fd); });
    pendingLabel = ''; pendingSample = [];
  };
  var hasTables = blocks.some(function (b) { return b.t === 'table'; });
  var ocrClItems: any[] = [], ocrClOpts: any = null, ocrClGroup = '', ocrSecTitle = '';
  var flushOcrCl = function () {
    if (!ocrClItems.length) return;
    var sec = ensureSec(ocrSecTitle || '檢查項目');
    var opts = ocrClOpts || ['正常', '異常'];
    var noteOn = opts.filter(function (o: any) { return /不符|異常|否|無|未|劣|待|需|×|✕/.test(o); })[0] || opts[1] || '';
    var fd: Dict = { k: tplMakeKey_('檢查項目', used, 'items'), label: sec.title || '檢查項目', type: 'checklist', options: opts, req: true, items: ocrClItems };
    if (noteOn) fd.noteOn = noteOn;
    sec.fields.push(fd);
    ocrClItems = []; ocrClOpts = null; ocrClGroup = '';
  };

  blocks.forEach(function (b) {
    if (b.t === 'table') {
      flushPending(); flushOcrCl();
      var wantTitle = nextTblTitle || (curSec && !curSec.fields.length ? curSec.title : '');
      nextTblTitle = '';
      var res = tplParseTable_(b.rows, used, wantTitle);
      if (!res) return;
      if (res.kind === 'fields') {
        var s0 = ensureSec();
        res.fields.forEach(function (fd) { s0.fields.push(fd); });
      } else if (res.kind === 'section') {
        var s1 = ensureSec(res.title);
        res.fields.forEach(function (fd) { s1.fields.push(fd); });
      }
      return;
    }
    var txt = String(b.text || '').trim();
    if (!txt || txt === formName || /^表單編號|共\s*\d+\s*頁|機構|長照|中心|社團法人/.test(txt) && txt.length < 45 && !/^【/.test(txt)) return;
    // 1) 章節標題（一、基本資料…）
    var sh = tplSecHeading_(txt);
    if (sh) {
      flushPending(); flushOcrCl();
      curSec = { title: sh, fields: [] };
      sections.push(curSec);
      ocrSecTitle = sh;
      return;
    }
    // 2) 唯讀說明區塊 【填寫說明…】
    if (/^【[^】]*說明[^】]*】/.test(txt)) {
      flushPending(); flushOcrCl();
      ensureSec().fields.push({ k: tplMakeKey_('說明', used, 'note'), label: '填寫說明', type: 'note', text: txt.replace(/^【[^】]+】/, '').trim() || txt });
      return;
    }
    // 3) 佐證附件區塊 【附件／照片…】
    if (/^【[^】]*(附件|照片|掃描)[^】]*】/.test(txt) || /對應系統\s*files\s*欄位/.test(txt)) {
      flushPending(); flushOcrCl();
      ensureSec().fields.push({ k: tplMakeKey_('佐證附件', used, 'files'), label: '佐證附件', type: 'files' });
      return;
    }
    // 4) 檢查表 OCR 段落（無 TABLE 結構時）
    if (!hasTables && /檢核|檢查/.test(ocrSecTitle)) {
      if (/^群組\s*[A-Z0-9]?[：:]/.test(txt)) { ocrClGroup = txt; return; }
      var cm = txt.match(/^\d+[、.．]\s*(.+?)\s+([○◯□☐].+)$/);
      if (cm) {
        var bo = tplBoxOpts_(cm[2]);
        if (bo && !ocrClOpts) ocrClOpts = bo;
        var it: Dict = { k: 'i' + (ocrClItems.length + 1), label: cm[1].trim() };
        if (ocrClGroup) it.g = ocrClGroup;
        ocrClItems.push(it);
        return;
      }
    }
    // 5) 段落「標籤：空白／選項」
    if (/[：:]/.test(txt) && !/^(格式|選項|整數限制|數值範圍|格式驗證|※)/.test(txt)) {
      var segs = txt.split(/\s{2,}|　{2,}|\t+/).map(function (x) { return x.trim(); }).filter(Boolean);
      var matchedSeg = false;
      segs.forEach(function (seg) {
        var m = seg.match(/^([^：:]{1,22})[：:](.*)$/);
        if (!m) return;
        var lb = m[1].trim(), val = m[2].trim();
        if (!tplIsBlankVal_(val) && !tplBoxOpts_(val)) return;
        flushPending();
        var sec = ensureSec();
        var prev = sec.fields.length ? sec.fields[sec.fields.length - 1] : null;
        tplInferFields_(lb, val, used, prev).forEach(function (fd) { sec.fields.push(fd); });
        matchedSeg = true;
      });
      if (matchedSeg) return;
    }
    // 6) PDF OCR 展平的欄位（例：「住民姓名 * text」或「意識狀態評估 *」後接選項／提示列）
    if (!hasTables) {
      if (TPL_TYPE_BADGE_RE_.test(txt) || /\*\s*$/.test(txt)) {
        flushPending();
        pendingLabel = txt; pendingSample = [];
        return;
      }
      if (pendingLabel && (tplIsBlankVal_(txt) || !!tplBoxOpts_(txt) || !!tplSelectOpts_(txt))) {
        pendingSample.push(txt);
        return;
      }
    }
    if (txt.length <= 18 && !/[：:]/.test(txt) && !TPL_TYPE_BADGE_RE_.test(txt)) {
      nextTblTitle = txt;
    }
  });
  flushPending(); flushOcrCl();

  sections = sections.filter(function (s) { return s.fields && s.fields.length > 0; });
  if (!sections.length) return null;
  var schema = { sections: sections };
  try {
    validateSchema_(schema);
    if (JSON.stringify(schema).length > CHUNK) return null;
    return schema;
  } catch (e) {
    return null;
  }
}
function copyPdfToTempDoc_(fileId: string) {
  if (typeof UrlFetchApp === 'undefined' || typeof ScriptApp === 'undefined') return '';
  var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '/copy?supportsAllDrives=true&ocrLanguage=zh-Hant&fields=id', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    payload: JSON.stringify({ name: '_tmp_parse_' + fileId, mimeType: MimeType.GOOGLE_DOCS }),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) return '';
  try { return JSON.parse(res.getContentText()).id || ''; } catch (e) { return ''; }
}
function readTemplateBlocks_(fileId: string, mime: string) {
  var blocks: any[] = [];
  if (mime === 'application/pdf' || /^image\//.test(String(mime || ''))) {
    var tmpId = copyPdfToTempDoc_(fileId);
    if (!tmpId) return blocks;
    try { blocks = readTemplateBlocks_(tmpId, MimeType.GOOGLE_DOCS); }
    finally { try { DriveApp.getFileById(tmpId).setTrashed(true); } catch (e) {} }
    return blocks;
  }
  if (mime === MimeType.GOOGLE_DOCS && typeof DocumentApp !== 'undefined' && DocumentApp.openById) {
    var body = DocumentApp.openById(fileId).getBody();
    var n = body.getNumChildren();
    for (var i = 0; i < n; i++) {
      var ch = body.getChild(i), tp = ch.getType();
      if (tp === DocumentApp.ElementType.PARAGRAPH || tp === DocumentApp.ElementType.LIST_ITEM) {
        var t = ch.asText().getText().trim();
        if (t) blocks.push({ t: 'p', text: t });
      } else if (tp === DocumentApp.ElementType.TABLE) {
        var tb = ch.asTable(), rows = [];
        for (var r = 0; r < tb.getNumRows(); r++) {
          var tr = tb.getRow(r), row = [];
          for (var c = 0; c < tr.getNumCells(); c++) row.push(tr.getCell(c).getText().trim());
          rows.push(row);
        }
        blocks.push({ t: 'table', rows: rows });
      }
    }
  } else if (mime === MimeType.GOOGLE_SHEETS) {
    var vals = null;
    try {
      if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.openById) {
        var sh = SpreadsheetApp.openById(fileId).getSheets()[0];
        if (sh && sh.getLastRow() > 0) vals = sh.getDataRange().getDisplayValues();
      }
    } catch (e) { vals = null; }
    // appsscript.json 使用 spreadsheets.currentonly 時，改走已授權的 Drive CSV 匯出讀取 Excel 轉檔內容
    if (!vals && typeof UrlFetchApp !== 'undefined' && typeof ScriptApp !== 'undefined') {
      try {
        var er = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '/export?mimeType=text/csv', {
          headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
        });
        if (er.getResponseCode() < 300 && typeof Utilities !== 'undefined' && Utilities.parseCsv) {
          vals = Utilities.parseCsv(er.getContentText('UTF-8'));
        }
      } catch (e2) { vals = null; }
    }
    if (vals && vals.length) {
      var curTbl: any[] = [];
      var flush = function () { if (curTbl.length) { blocks.push({ t: 'table', rows: curTbl }); curTbl = []; } };
      vals.forEach(function (r) {
        var nonEmpty = r.filter(function (x) { return String(x || '').trim(); });
        if (!nonEmpty.length) { flush(); return; }
        if (nonEmpty.length === 1 && !curTbl.length) blocks.push({ t: 'p', text: String(nonEmpty[0]).trim() });
        else curTbl.push(r.map(function (x) { return String(x || '').trim(); }));
      });
      flush();
    }
  }
  return blocks;
}
function parseTemplateSchema_(fileId: string, mime: string, formName: string) {
  if (!fileId) return null;
  if (mime !== MimeType.GOOGLE_DOCS && mime !== MimeType.GOOGLE_SHEETS && mime !== 'application/pdf' && !/^image\//.test(String(mime || ''))) return null;
  var blocks = readTemplateBlocks_(fileId, mime);
  return parseTemplateBlocks_(blocks, formName);
}
/** 從已上傳的 Word／Excel／PDF 範本解析出建議欄位設定（供建構器預覽確認，不直接覆寫原設定）。 */
function parseTemplateSchema(no: string) {
  guard_('parseTemplateSchema');
  var f = formOf_(no);
  if (!f.tpl) throw new Error('no_tpl');
  var df = tplAllowed_(f.tpl);
  var mime = df.getMimeType() || (f.tplType === '試算表' ? MimeType.GOOGLE_SHEETS : f.tplType === 'PDF' ? 'application/pdf' : f.tplType === '圖片' ? 'image/png' : MimeType.GOOGLE_DOCS);
  var schema = parseTemplateSchema_(f.tpl, mime, f.name);
  if (!schema) throw new Error('no_parse');
  return { no: f.no, name: f.name, schema: schema, count: validateSchema_(schema) };
}

/** 範本類型：文件（Google 文件，可自動填入）、試算表、PDF、圖片、其他。 */
function typeOfMime_(m: string) {
  m = String(m || '');
  if (m === MimeType.GOOGLE_DOCS) return '文件';
  if (m === MimeType.GOOGLE_SHEETS) return '試算表';
  if (m === 'application/pdf') return 'PDF';
  if (/^image\//.test(m)) return '圖片';
  return '其他';
}
function setTpl_(t: Table, row: number, id: string, name: string, type: string) {
  t.sh.getRange(row, t.col['範本檔ID']).setNumberFormat('@').setValue(id || '');
  t.sh.getRange(row, t.col['範本檔名']).setNumberFormat('@').setValue(name || '');
  t.sh.getRange(row, t.col['範本類型']).setNumberFormat('@').setValue(type || '');
}
var TPL_TYPES: Dict = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': MimeType.GOOGLE_DOCS,
  'application/msword': MimeType.GOOGLE_DOCS,
  'application/vnd.oasis.opendocument.text': MimeType.GOOGLE_DOCS,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': MimeType.GOOGLE_SHEETS,
  'application/vnd.ms-excel': MimeType.GOOGLE_SHEETS,
  'application/pdf': '',
  'image/png': '', 'image/jpeg': ''
};
/** 表單設定：上傳範本檔（Word 會轉成 Google 文件，匯出時可自動填入；Excel 轉試算表；PDF、圖片原樣保存）。尚未建立填寫頁時會自動解析範本欄位並建立填寫格式。 */
function uploadTemplate(o: Input) {
  guard_('uploadTemplate');
  o = o || {};
  var f = formOf_(o.no);
  var type = String(o.type || ''), name = String(o.name || '範本').replace(/[\\\/:*?"<>|]/g, ' ').slice(0, 120);
  if (!type) type = /\.docx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : /\.doc$/i.test(name) ? 'application/msword' : /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : /\.xls$/i.test(name) ? 'application/vnd.ms-excel' : /\.pdf$/i.test(name) ? 'application/pdf' : '';
  if (!(type in TPL_TYPES)) throw new Error('bad_tpl_type');
  var bytes = Utilities.base64Decode(String(o.b64 || ''));
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error('too_big');
  var folder = settingFolder_('範本資料夾ID', '例行表單範本');
  var title = (f.item ? f.item + '_' : '') + f.name, target = TPL_TYPES[type], id: any, mime: any;
  if (target) {
    var b = 'tpl' + Utilities.getUuid().replace(/-/g, '');
    var meta = { name: title, mimeType: target, parents: [folder.getId()] };
    var head = Utilities.newBlob('--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
      '\r\n--' + b + '\r\nContent-Type: ' + type + '\r\n\r\n').getBytes();
    var tail = Utilities.newBlob('\r\n--' + b + '--').getBytes();
    var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,mimeType', {
      method: 'post', contentType: 'multipart/related; boundary=' + b, payload: head.concat(bytes).concat(tail),
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
    });
    if (res.getResponseCode() >= 300) throw new Error('convert_failed');
    var j = JSON.parse(res.getContentText());
    id = j.id; mime = j.mimeType;
  } else {
    var file = folder.createFile(Utilities.newBlob(bytes, type, title + name.replace(/^.*(\.[^.]+)$/, '$1')));
    id = file.getId(); mime = type;
  }
  var parsed: any = null, parsedCount = 0;
  if (!f.schema && (mime === MimeType.GOOGLE_DOCS || mime === MimeType.GOOGLE_SHEETS || mime === 'application/pdf' || /^image\//.test(mime))) {
    try {
      parsed = parseTemplateSchema_(id, mime, f.name);
      if (parsed) parsedCount = validateSchema_(parsed);
    } catch (e) { parsed = null; }
  }
  return withLock_(function () {
    MEMO_ = {};
    f = formOf_(f.no);                                             // 轉檔要好幾秒：中間有人刪了別的表單，列號會變
    var t = table_(FORMS_SHEET, FORM_EXTRA), seen = watch_(t, f.row);
    setTpl_(t, f.row, id, name, typeOfMime_(mime));
    var wrote = !f.schema && parsed && parsedCount > 0;
    if (wrote) {
      t.sh.getRange(f.row, t.col['欄位設定']).setNumberFormat('@').setValue(JSON.stringify(parsed));
      t.sh.getRange(f.row, t.col['啟用填寫']).setValue('');
    }
    if (typeof CAPTURE_ !== 'undefined' && CAPTURE_) CAPTURE_.grid[FORMS_SHEET] = 1;
    log_('上傳範本', f.name, name + (wrote ? '（自動對應 ' + parsedCount + ' 欄位）' : ''), cellsUndo_('forms.manage', seen().items));
    MEMO_ = {};
    return listFormConfig();
  });
}
