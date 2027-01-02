/**
 * 院區：民雄、大林、虎尾、斗南各自分開，總部看得到全部。
 *
 *   - 一個人的院區寫在「員工」的「院區」欄，空白算第一個院區。寫「總部」的人不屬於任何一個院區：
 *     四個院區的資料都看得到，填表時要先選是哪個院區的；負責的職務，每個院區都算他一份。
 *   - 一份紀錄的院區寫在「填寫紀錄」的「院區」欄，開新的一份時決定，之後不變。固定週期的表，每個院區每一期各一份。
 *   - 看得到哪些「院區」看這裡，看得到哪些「表單」、能做什麼看職位權限（Perms.ts），兩邊都要有才行。
 *   - 每個院區的機構名稱和啟用日期各自一格，存在「設定」，項目名稱後面加（院區）。沒有啟用日期＝還沒開始：
 *     可以先填，但不列待辦、不算逾期、不提醒。第一個院區沒有自己的，就用原本不分院區的那一格。
 */
var HQ_ = '總部';
var CAMPUS_KEYS: Dict<string> = { org: '機構名稱', start: '啟用日期' };

/** 可以填表的院區：「院區清單」加上員工表裡已經出現的。一個都沒有時是 ['']，等於不分院區。 */
function campuses_() {
  if (MEMO_.campuses) return MEMO_.campuses;
  var out = splitTitles_(setting_('院區清單'));
  staff_().forEach(function (a) { if (a.campus && out.indexOf(a.campus) < 0) out.push(a.campus); });
  out = out.filter(function (c) { return c !== HQ_; });
  return (MEMO_.campuses = out.length ? out : ['']);
}
function mainCampus_() { return campuses_()[0]; }
/** 人員頁可以選的院區。 */
function campusList_() { return campuses_().filter(String).concat([HQ_]); }
/** 這個人的院區：四個院區之一，或「總部」。 */
function campusBy_(a: Pick<Acct, 'campus'>) { return a.campus || mainCampus_(); }
function isHq_(a: Pick<Acct, 'campus'>) { return campusBy_(a) === HQ_; }

/** 這個人不限院區：總部的人，和職位權限有「看和審核其他院區的資料」的人。 */
function allCampus_(a: Who & Pick<Acct, 'campus'>) { return isHq_(a) || permits_(keysOf_(a), 'review.campuses'); }
function inCampus_(a: Who & Pick<Acct, 'campus'>, campus: string) { return campusBy_(a) === campus || allCampus_(a); }
/** 登入的人看得到的院區。 */
function myCampuses_() {
  if (!MEMO_.mine || MEMO_.mineOf !== SESSION_) { MEMO_.mine = allCampus_(SESSION_) ? campuses_() : [campusBy_(SESSION_)]; MEMO_.mineOf = SESSION_; }
  return MEMO_.mine;
}
/** 這一筆紀錄的院區。這一欄空白（改版前的）時，算填寫的人現在的院區。 */
function campusOf_(r: Pick<Rec, 'campus' | 'by' | 'byName'>) {
  if (r.campus) return r.campus;
  var a = acctOf_(r.by) || gone_('id', r.by) || staffByName_(r.byName) || gone_('name', r.byName), c = a ? campusBy_(a) : '';
  return c && c !== HQ_ ? c : mainCampus_();
}
function myCampus_(r: Pick<Rec, 'campus' | 'by' | 'byName'>) { return myCampuses_().indexOf(campusOf_(r)) >= 0; }
/** 看得到第一個院區。以前的紀錄（網站啟用前的檔案）都是第一個院區的。 */
function seesMain_() { return myCampuses_().indexOf(mainCampus_()) >= 0; }
/** 要看或要填哪個院區。沒有說的時候是自己的院區；總部的人沒有自己的院區，回空字串。看不到的院區不行。 */
function askCampus_(given: any) {
  var c = String(given == null ? '' : given), mine = myCampuses_();
  if (c) { if (mine.indexOf(c) < 0) throw new Error('forbidden'); return c; }
  return mine.length === 1 ? mine[0] : isHq_(SESSION_) ? '' : campusBy_(SESSION_);
}
/** 要填的時候一定要知道是哪個院區。 */
function needCampus_(given: any) {
  var c = askCampus_(given);
  if (!c && campuses_()[0]) throw new Error('need_campus');
  return c;
}

// ---------- 每個院區自己的設定 ----------
function campusKey_(k: string, campus: string) { return CAMPUS_KEYS[k] + '（' + campus + '）'; }
/** 紙本和信件上的名稱；沒有另外填就用共用的。 */
function campusOrg_(campus: string) { return setting_(campusKey_('org', campus)) || setting_('機構名稱'); }
/** 從哪一天開始算待辦；空字串＝這個院區還沒開始。 */
function campusStart_(campus: string) { return setting_(campusKey_('start', campus)) || (campus === mainCampus_() ? setting_('啟用日期') || today_() : ''); }
/** 已經開始用的院區。 */
function openCampuses_() { return campuses_().filter(campusStart_); }
/** 信件上要不要寫是哪個院區：只有一個院區在用時不寫。 */
function campusTag_(campus: string) { return openCampuses_().length > 1 && campus ? '（' + campus + '）' : ''; }
/** 檔名用：第一個院區維持原本的名稱，其他的加上院區，才分得出來。 */
function campusSuffix_(campus: string) { return campus && campus !== mainCampus_() ? campus : ''; }

function campusRev_() { return revOf_(campuses_().map(function (c) { return [c, setting_(campusKey_('org', c)), setting_(campusKey_('start', c))]; })); }
/** 系統設定頁的「院區」：每個院區的名稱、啟用日期和人數。 */
function getCampuses() {
  guard_('getCampuses');
  var list = pickable_();
  var count = function (c: string) { return list.filter(function (a) { return campusBy_(a) === c; }).length; };
  return { rev: campusRev_(), org: setting_('機構名稱'), hq: count(HQ_), list: campuses_().map(function (c) {
    return { name: c, org: setting_(campusKey_('org', c)), start: campusStart_(c), people: count(c) };
  }) };
}
/** 存一個院區的設定：o＝{campus, org, start, rev}，沒給的不變。直接存在 Cloudflare，不用經過 Google 端。 */
function saveCampus(o: Input) {
  guard_('saveCampus');
  o = o || {};
  return withLock_(function () {
    MEMO_ = {};
    var c = String(o.campus || ''), items: any[] = [], lines: string[] = [];
    if (!c || campuses_().indexOf(c) < 0) throw new Error('no_campus');
    checkRev_(o.rev, campusRev_());
    ['org', 'start'].forEach(function (k) {
      if (o[k] == null) return;
      var v = String(o[k]).trim().slice(0, 60), key = campusKey_(k, c), was = setting_(key);
      if (k === 'start' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('bad_setting');
      if (v === was) return;
      saveSetting_(key, v);
      items.push({ s: SETTINGS_SHEET, k: key, name: '', c: { '值': [was, cellSum_(v)] } });
      lines.push(diffLine_(key, was, v));
    });
    if (items.length) log_('設定', '', lines.join('；'), cellsUndo_('settings.manage', items));
    MEMO_ = {};
    return getCampuses();
  });
}
