/**
 * 提醒：
 *  1. Google 日曆（預設）：每張固定週期的表在「例行表單提醒」日曆建一個重複事件，排在每期的應完成日早上，
 *     一直重複下去；負責人以 Email 被加為參與者，靠各自日曆的提醒通知。
 *  2. Email（備用，設定「通知方式」為 Email 或 兩者）：每天早上寄一封彙整信給有待辦的人；
 *     應完成日前 N 天先提醒；逾期超過 M 天另外通知審核主管；送審、退回時也會寄信。
 *  3. 每天早上的排程（dailyJob）會做逾期檢查並重新同步日曆參與者。
 */
var CAL_SHEET = '日曆事件';
var CAL_HEAD = ['表單序號', '表單名稱', '週期', '事件ID', '參與者', '更新時間', '規則'];
var NOTE_SHEET = '提醒紀錄';
var NOTE_HEAD = ['時間', '方式', '對象', '內容'];

function useCal_() { return /日曆|兩者/.test(setting_('通知方式')) && setting_('日曆通知') !== '否'; }
function useMail_() { return /Email|兩者/i.test(setting_('通知方式')); }
function appUrl_() {
  var u = setting_('網址');
  if (!u) { try { u = ScriptApp.getService().getUrl() || ''; if (u) saveSetting_('網址', u); } catch (e) {} }
  return u;
}
function noteLog_(how: string, to: string, what: string) {
  try { table_(NOTE_SHEET, NOTE_HEAD).sh.appendRow([now_(), safeCell_(how, 60), safeCell_(to, 200), safeCell_(what, 500)]); } catch (e) {}
}

// ---------- 日曆 ----------
var CAL_DESC = '本日曆由例行表單系統自動產生與同步，請勿手動修改事件。';
function calendarId_() {
  var id = setting_('日曆ID');
  if (id) return id;
  var cal = CalendarApp.createCalendar('例行表單提醒', { timeZone: 'Asia/Taipei', color: CalendarApp.Color.PINK });
  saveSetting_('日曆ID', cal.getId());
  return cal.getId();
}
/** 自動設定日曆說明、清空日曆層級預設提醒、補上系統管理員的唯讀共用（不移除既有共用；失敗不中斷同步）。 */
function configureCalendar_(calId: string) {
  var out: Dict<string[]> = { shared: [], shareNoEmail: [], shareErrors: [] };
  if (!calId) return out;
  try {
    if (Calendar && Calendar.Calendars && Calendar.Calendars.patch) {
      Calendar.Calendars.patch({ description: CAL_DESC }, calId);
    } else if (CalendarApp && CalendarApp.getCalendarById) {
      var c0 = CalendarApp.getCalendarById(calId);
      if (c0) c0.setDescription(CAL_DESC);
    }
  } catch (e) {
    out.shareErrors.push('設定說明失敗');
    noteLog_('日曆設定', '說明', e.message || String(e));
  }
  try {
    if (Calendar && Calendar.CalendarList && Calendar.CalendarList.patch) {
      Calendar.CalendarList.patch({ defaultReminders: [] }, calId);
    }
  } catch (e) {
    out.shareErrors.push('清空預設提醒失敗');
    noteLog_('日曆設定', '預設提醒', e.message || String(e));
  }
  var seen: Dict = {};
  staff_().forEach(function (a) {
    if (!a.on || a.level < LV.系統管理員) return;
    if (!a.email) { out.shareNoEmail.push(a.name); return; }
    var em = a.email.toLowerCase();
    if (seen[em]) return;
    seen[em] = 1;
    try {
      if (Calendar && Calendar.Acl && Calendar.Acl.insert) {
        Calendar.Acl.insert({ role: 'reader', scope: { type: 'user', value: a.email } }, calId);
      } else if (CalendarApp && CalendarApp.getCalendarById) {
        var c1 = CalendarApp.getCalendarById(calId);
        if (c1 && (c1 as any).addViewer) (c1 as any).addViewer(a.email);
      }
      out.shared.push(a.name);
    } catch (e) {
      out.shareErrors.push(a.name);
      noteLog_('日曆設定', a.name, e.message || String(e));
    }
  });
  return out;
}
function eventBody_(f: Form, cycle: string, emails: string[]) {
  var rr = scheduleRruleOf_(f, cycle, today_()), daily = CYCLE_DEF[cycle].kind === 'day' && !hasCustomSchedule_(f, cycle);
  var t0 = daily ? '08:00:00' : '08:30:00', t1 = daily ? '08:15:00' : '09:00:00';
  var who = assignees_(f).map(function (p) { return p.name; }).join('、') || '（未指派）';
  return {
    summary: '填寫：' + f.name + '（' + cycle + '）',
    description: [
      (f.item ? '評鑑項次 ' + f.item + '｜' : '') + '負責：' + who,
      daily ? '每天填寫一次。' : '這一天是本期的應完成日，請在今天以前完成並送審。',
      '填寫網址：' + appUrl_()
    ].join('\n'),
    start: { dateTime: rr!.first + 'T' + t0, timeZone: 'Asia/Taipei' },
    end: { dateTime: rr!.first + 'T' + t1, timeZone: 'Asia/Taipei' },
    recurrence: [rr!.rule],
    attendees: emails.map(function (e) { return { email: e }; }),
    guestsCanModify: false, guestsCanInviteOthers: false,
    reminders: { useDefault: false, overrides: daily ? [{ method: 'popup', minutes: 0 }] : [{ method: 'popup', minutes: 3 * 24 * 60 }, { method: 'popup', minutes: 60 }] }
  };
}
/** 同步日曆：建立／更新／刪除每張表的重複事件。回傳 {created, updated, removed, noEmail:[姓名]} */
function syncCalendar_() {
  var t = table_(CAL_SHEET, CAL_HEAD), have: Dict = {}, res: Dict = { created: 0, updated: 0, removed: 0, noEmail: {}, calendar: '' };
  rows_(t).forEach(function (r) { have[str_(r['表單序號']) + '|' + str_(r['週期'])] = r; });
  var want: Dict<{ f: Form; c: string }> = {};
  if (useCal_()) {
    forms_().forEach(function (f) {
      if (!remindOn_(f)) return;
      fixedCycles_(f).forEach(function (c) { want[f.no + '|' + c] = { f: f, c: c }; });
    });
  }
  var calId = Object.keys(want).length || Object.keys(have).length ? calendarId_() : '';
  res.calendar = calId;
  var cfg = configureCalendar_(calId);
  res.shared = cfg.shared;
  res.shareNoEmail = cfg.shareNoEmail;
  res.shareErrors = cfg.shareErrors;
  Object.keys(want).forEach(function (k) {
    var f = want[k].f, c = want[k].c;
    var ppl = assignees_(f);
    ppl.forEach(function (p) { if (!p.email) res.noEmail[p.name] = 1; });
    var emails = ppl.map(function (p) { return p.email; }).filter(function (e) { return e; });
    var sig = emails.slice().sort().join(',');
    var rr = scheduleRruleOf_(f, c, today_()), ruleSig = rr ? (rr.first + '|' + rr.rule) : '';
    var cur = have[k];
    if (cur && str_(cur['事件ID'])) {
      if (str_(cur['參與者']) === sig && str_(cur['規則']) === ruleSig) return;
      try {
        var body = eventBody_(f, c, emails);
        Calendar!.Events.patch({ attendees: body.attendees, description: body.description, start: body.start, end: body.end, recurrence: body.recurrence },
          calId, str_(cur['事件ID']), { sendUpdates: 'all' });
        t.sh.getRange(cur._row, 5, 1, 3).setNumberFormat('@').setValues([[sig, now_(), ruleSig]]);
        res.updated++;
        return;
      } catch (e) { /* 事件被刪掉了：重建 */ }
    }
    var ev = Calendar!.Events.insert(eventBody_(f, c, emails), calId, { sendUpdates: 'all' });
    var row = cur ? cur._row : newRow_(t.sh);
    t.sh.getRange(row, 1, 1, 7).setNumberFormat('@').setValues([[f.no, f.name, c, ev.id, sig, now_(), ruleSig]]);
    res.created++;
  });
  // 不再需要的事件
  var drop = Object.keys(have).filter(function (k) { return !want[k]; }).map(function (k) { return have[k]; });
  drop.sort(function (a, b) { return b._row - a._row; }).forEach(function (r) {
    try { if (str_(r['事件ID'])) Calendar!.Events.remove(calId, str_(r['事件ID']), { sendUpdates: 'all' }); } catch (e) {}
    t.sh.deleteRow(r._row);
    res.removed++;
  });
  // 所有在職人員沒有 Email 的都列出（不只目前有提醒的表）
  pickable_().forEach(function (p) { if (!p.email) res.noEmail[p.name] = 1; });
  res.noEmail = Object.keys(res.noEmail);
  noteLog_('日曆同步', '', JSON.stringify({ created: res.created, updated: res.updated, removed: res.removed }));
  return res;
}
/** 網頁：系統管理員按「同步日曆」。 */
function syncCalendar() {
  guard_('syncCalendar');
  var r = withLock_(syncCalendar_);
  log_('同步日曆', '', JSON.stringify(r));
  return r;
}

// ---------- Email ----------
/** campus＝這封信是哪個院區的，信頭用那個院區的名稱。 */
function mail_(to: string, subject: string, lines: string[], campus?: string) {
  if (!to) return;
  var url = appUrl_(), safeUrl = /^https:\/\//i.test(url) ? escH_(url) : '';
  var html = '<div style="font-family:\'Noto Sans TC\',\'Microsoft JhengHei\',sans-serif;font-size:15px;line-height:1.6;color:#333">' +
    '<div style="border-top:4px solid #e07b7f;padding-top:8px;color:#c25a5f;font-weight:700">' + escH_(campusOrg_(campus || '')) + '｜' + APP_TITLE + '</div>' +
    lines.map(function (l) { return '<p style="margin:8px 0">' + l + '</p>'; }).join('') +
    (safeUrl ? '<p><a href="' + safeUrl + '" style="display:inline-block;background:#e07b7f;color:#333;padding:8px 16px;border-radius:6px;text-decoration:none;font-weight:700">開啟例行表單系統</a></p>' : '') +
    '</div>';
  MailApp.sendEmail({ to: to, subject: '【例行表單】' + subject, htmlBody: html, name: APP_TITLE });
  noteLog_('Email', to, subject);
}
function escH_(s: any) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Dict<string>)[c]; }); }
function notifyReviewers_(f: Form, r: Rec) {
  if (!useMail_() || !r) return;
  var campus = campusOf_(r), at = campusTag_(campus);
  reviewersFor_(f, campus).forEach(function (p) {
    if (p.email && p.id !== SESSION_.id) mail_(p.email, f.name + ' ' + r.label + at + ' 待審核', [escH_(r.byName) + ' 已送審「' + escH_(f.name) + '」' + escH_(r.label + at) + '，請登入審核。'], campus);
  });
}
function notifyReturned_(f: Form, r: Rec) {
  if (!useMail_() || !r) return;
  var h = lastBack_(r), marks = (h && h.marks) || [], campus = campusOf_(r), at = campusTag_(campus);
  fixersOf_(f, r).forEach(function (p) {
    if (p.email && p.id !== r.reviewerId) mail_(p.email, f.name + ' ' + r.label + at + ' 被退回', ['「' + escH_(f.name) + '」' + escH_(r.label + at) + ' 被 ' + escH_(r.reviewer) + ' 退回。']
    .concat(h && h.msg || !marks.length ? ['意見：' + escH_(h ? h.msg : r.comment)] : [])
    .concat(marks.map(function (m, i) { return (i + 1) + '. ' + escH_(m.label) + '：' + escH_(m.text); })), campus);
  });
}

// ---------- 每日排程 ----------
/** 每天早上：逾期檢查、Email 提醒、日曆參與者同步。由 installTriggers 安裝的時間觸發執行。 */
/** 每晚把「已核准／已退回」的紀錄整份寫到「審核歷史」工作表（全部，依審核時間新到舊）。 */
var REVIEW_SHEET = '審核歷史';
var REVIEW_HEAD = ['審核時間', '表單序號', '表單名稱', '期別', '結果', '填寫人', '審核人', '審核意見', '紀錄ID', '院區'];
function syncReviewSheet_() {
  var recs = recRows_().filter(function (r) { return (r.status === ST.ok || r.status === ST.back) && r.reviewed; });
  recs.sort(function (a, b) { return a.reviewed < b.reviewed ? 1 : a.reviewed > b.reviewed ? -1 : 0; });
  var vals = recs.map(function (r) { return [String(r.reviewed), r.no, r.name, r.label, r.status, r.byName, r.reviewer, r.comment, r.id, campusOf_(r)]; });
  var sh = ss_().getSheetByName(REVIEW_SHEET) || ss_().insertSheet(REVIEW_SHEET);
  sh.clear();
  sh.getRange(1, 1, 1, REVIEW_HEAD.length).setValues([REVIEW_HEAD]).setFontWeight('bold');
  sh.setFrozenRows(1);
  tall_(sh, vals.length + 1);
  if (vals.length) sh.getRange(2, 1, vals.length, REVIEW_HEAD.length).setNumberFormat('@').setValues(vals);
  return vals.length;
}

function dailyJob() {
  MEMO_ = {};
  SESSION_ = null!;
  var skip = withLock_(function () {
    var d = today_(), p = props_();
    // 一天只做一次，也不比排定的時間早；本人在編輯器執行時除外
    if (!isOwner_() && (p.getProperty('dailyJob') === d || Number(now_().slice(11, 13)) < Number(p.getProperty('dailyHour') || 0))) return true;
    p.setProperty('dailyJob', d);
    return false;
  });
  if (skip) return;
  try { syncReviewSheet_(); } catch (e) { log_('審核歷史同步失敗', '', String(e)); }
  var today = today_(), before = Number(setting_('提前提醒天數')) || 3, boss = Number(setting_('逾期通知主管天數')) || 3;
  var perPerson: Dict<{ who: Acct; list: Due[] }> = {}, perBoss: Dict<{ who: Acct; list: Due[] }> = {}, lateCount = 0;
  // 每個院區各自算，還沒開始的院區不提醒
  openCampuses_().forEach(function (campus) { forms_().forEach(function (f) {
    if (!remindOn_(f)) return;
    fixedCycles_(f).forEach(function (c) {
      var daily = CYCLE_DEF[c].kind === 'day', from = campusStart_(campus);
      if (daily) { var lb = ymd_(addDays_(parseYmd_(today), -7)); if (lb > from) from = lb; }
      // 含下一期：才能提前提醒
      var ahead = ymd_(addDays_(parseYmd_(today), before));
      schedulePeriodsBetween_(f, c, from, ahead, 400).forEach(function (p) {
        if (f.kai && p.due < KAI_FROM) return;
        var r = recFor_(f.no, c, p.label, campus);
        if (isDone_(r)) return;
        var d = daysBetween_(today, p.due), kind = '';
        if (d < 0) { kind = 'late'; lateCount++; }
        else if (!daily && (d === before || d === 0)) kind = d === 0 ? 'today' : 'soon';
        if (!kind) return;
        var item: Due = { f: f, p: p, d: d, kind: kind, st: r ? r.status : '', campus: campus };
        (r && r.status === ST.back ? fixersOf_(f, r) : assigneesFor_(f, campus)).forEach(function (a) { (perPerson[a.id || a.name] = perPerson[a.id || a.name] || { who: a, list: [] }).list.push(item); });
        if (kind === 'late' && -d >= boss) reviewersFor_(f, campus).forEach(function (b) { (perBoss[b.id || b.name] = perBoss[b.id || b.name] || { who: b, list: [] }).list.push(item); });
      });
    });
  }); });
  if (useMail_()) {
    var line = function (x: Due) {
      var tag = x.kind === 'late' ? '<b style="color:#b3261e">逾期 ' + (-x.d) + ' 天</b>' : x.kind === 'today' ? '<b>今天到期</b>' : x.d + ' 天後到期';
      return '・' + escH_(x.f.name) + '　' + escH_(x.p.label + campusTag_(x.campus)) + '　' + tag + (x.st === ST.back ? '（已退回）' : x.st === ST.draft ? '（草稿未送審）' : '');
    };
    Object.keys(perPerson).forEach(function (k) {
      var o = perPerson[k];
      if (!o.who.email) return;
      var late = o.list.filter(function (x) { return x.kind === 'late'; }).length;
      mail_(o.who.email, (late ? late + ' 份逾期、' : '') + '共 ' + o.list.length + ' 份表單待填', ['您好，' + escH_(o.who.name) + '：以下表單尚未完成：'].concat(o.list.map(line)));
    });
    Object.keys(perBoss).forEach(function (k) {
      var o = perBoss[k];
      if (!o.who.email) return;
      mail_(o.who.email, '同仁有 ' + o.list.length + ' 份表單逾期超過 ' + boss + ' 天', ['以下表單逾期超過 ' + boss + ' 天尚未送審：'].concat(o.list.map(function (x) {
        return line(x) + '　負責：' + escH_(assigneesFor_(x.f, x.campus).map(function (p) { return p.name; }).join('、') || '未指派');
      })));
    });
  }
  try { syncCalendar_(); } catch (e) { noteLog_('日曆同步失敗', '', e.message); }
  noteLog_('每日檢查', '', '逾期 ' + lateCount + ' 期');
}

/** 安裝（或重裝）每日排程。 */
function installTriggers() {
  guard_('installTriggers');
  return installTriggers_();
}
function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'dailyJob') ScriptApp.deleteTrigger(t); });
  var h = Math.min(23, Math.max(0, Number(setting_('每日提醒時間')) || 7));
  props_().setProperty('dailyHour', String(h));
  ScriptApp.newTrigger('dailyJob').timeBased().everyDays(1).atHour(h).inTimezone('Asia/Taipei').create();
  // 試算表結構變動（插入／刪除列、改工作表）onEdit 抓不到，另裝 onChange 讓網站快取失效
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'onSheetChange') ScriptApp.deleteTrigger(t); });
  try { ScriptApp.newTrigger('onSheetChange').forSpreadsheet(ss_()).onChange().create(); } catch (e) {}
  pwColumnText_();
  log_('安裝排程', 'dailyJob', '每天 ' + h + ' 點');
  return { hour: h };
}

// ---------- 設定頁 ----------
function getSettings() {
  guard_('getSettings');
  if (CAPTURE_) CAPTURE_.grid[SETTINGS_SHEET] = 1;               // 順便讓網站的設定和 Google 端一致（上次存檔的回應可能沒送到）
  var trig = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'dailyJob'; }).length > 0;
  var quota = -1;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) {}
  var url = appUrl_(), values = Object.assign({}, settings_());
  delete values[PERM_SETTING];                                      // 在「職位權限」頁改
  return { rev: settingsRev_(), values: values, notes: SETTING_NOTES, url: url, trigger: trig, quota: quota, worker: workerConf_().url,
           calendar: setting_('日曆ID') ? 'https://calendar.google.com/calendar/u/0/r?cid=' + encodeURIComponent(setting_('日曆ID')) : '' };
}
/** 只看系統設定頁能改的項目（日曆ID、網址由系統自己寫，不算）。 */
function settingsRev_() {
  var s = settings_();
  return revOf_(SETTING_EDITABLE.map(function (k) { return s[k] || ''; }));
}
var SETTING_EDITABLE = ['機構名稱', '通知方式', '提前提醒天數', '逾期通知主管天數', '每日提醒時間', '輸出資料夾ID', '附件資料夾ID', '範本資料夾ID', '啟用日期', '院區清單', '日曆通知', '凱琳表單也提醒', '表單頁顯示凱琳表單', '顯示全部打勾按鈕', '全部欄位必填', '按鈕留白', '管理者審核需他人複核', '關閉審核'];
function saveSettings(o: Input) {
  guard_('saveSettings');
  o = Object.assign({}, o);
  var rev = o.rev;
  delete o.rev;
  var items: any[] = [], lines: string[] = [];
  withLock_(function () {
    MEMO_.settings = null;
    checkRev_(rev, settingsRev_());
    var was = Object.assign({}, settings_());
    // 資料夾決定輸出放到哪、哪些檔案能當範本，所以要系統管理員才能改。先檢查完再開始存，不會存到一半
    SETTING_EDITABLE.forEach(function (k) {
      if (!/資料夾ID$/.test(k) || o[k] == null) return;
      var v = String(o[k]).trim();
      if (v && !/^[\w-]{10,100}$/.test(v)) throw new Error('bad_setting');
      if (v !== (was[k] || '')) need_('perms.manage');
    });
    SETTING_EDITABLE.forEach(function (k) {
      if (o[k] == null) return;
      var v = String(o[k]).trim().slice(0, 200);
      if (k === '通知方式' && !/^(日曆|Email|兩者|關閉)$/.test(v)) throw new Error('bad_setting');
      if (/^(日曆通知|凱琳表單也提醒|表單頁顯示凱琳表單|顯示全部打勾按鈕|全部欄位必填|按鈕留白|管理者審核需他人複核|關閉審核)$/.test(k) && !/^(是|否)$/.test(v)) throw new Error('bad_setting');
      if (/天數|時間/.test(k) && !/^\d{1,2}$/.test(v)) throw new Error('bad_setting');
      if (k === '啟用日期' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('bad_setting');
      saveSetting_(k, v);
      if ((was[k] || '') === v) return;
      items.push({ s: SETTINGS_SHEET, k: k, name: '', c: { '值': [was[k] || '', cellSum_(v)] } });
      lines.push(diffLine_(k, was[k], v));
    });
  });
  log_('設定', '', lines.join('；') || '沒有改到東西', cellsUndo_('settings.manage', items));
  if (o['每日提醒時間'] != null) installTriggers_();
  return getSettings();
}

// 登入畫面的樣子，第一個是預設。不放進 SETTING_EDITABLE：saveSettings 在 Google 端執行，這個在 Worker 直接存，
// 換一下就好，不用帶 rev。登入前就要知道，所以 Worker 的 GET / 也會給（worker/src/index.ts）。
var LOGIN_LOOK = '登入畫面';
var LOGIN_LOOKS = ['滿版蓮花', '簡潔'];
function loginLook_() { var v = setting_(LOGIN_LOOK); return LOGIN_LOOKS.indexOf(v) < 0 ? LOGIN_LOOKS[0] : v; }
function saveLoginLook(look: string) {
  guard_('saveLoginLook');
  if (LOGIN_LOOKS.indexOf(look) < 0) throw new Error('bad_setting');
  withLock_(function () {
    MEMO_.settings = null;
    var was = loginLook_();
    if (was === look) return;
    saveSetting_(LOGIN_LOOK, look);
    log_('設定', '', diffLine_(LOGIN_LOOK, was, look), cellsUndo_('settings.manage', [{ s: SETTINGS_SHEET, k: LOGIN_LOOK, name: '', c: { '值': [was, cellSum_(look)] } }]));
  });
  return { look: loginLook_() };
}

/**
 * 第一次設定：在 Apps Script 編輯器選這個函式按「執行」，完成授權。
 * 會建立／補齊各工作表與欄位（員工表的帳號、密碼等欄），並安裝每日排程。
 */
function setup() {
  if (!isOwner_()) throw new Error('need_login');
  MEMO_ = {};
  SESSION_ = null!;
  settings_();
  staffTable_();
  forms_();
  table_(ASSIGN_SHEET, ASSIGN_HEAD);
  recTable_();
  table_(LOG_SHEET, LOG_HEAD);
  hashPlain_();
  installTriggers_();
  Logger.log('完成：工作表已建立，每日排程已安裝。');
}
