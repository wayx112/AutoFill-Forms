/**
 * 表單、指派、填寫紀錄、待辦、審核、總覽。
 */
var FORMS_SHEET = '表單清單';
var FORM_EXTRA = ['啟用填寫', '欄位設定', '範本檔ID', '輸出格式', '範本檔名', '範本類型', '最初填寫日期', '排程間隔', '每月幾號', '每年月日'];
var ASSIGN_SHEET = '指派';
var ASSIGN_HEAD = ['表單序號', '表單名稱', '填寫人', '審核人', '備註'];
var REC_SHEET = '填寫紀錄';
var REC_HEAD = ['紀錄ID', '表單序號', '表單名稱', '週期', '期別', '應完成日', '狀態', '填寫人帳號', '填寫人', '建立時間', '更新時間',
                '送審時間', '審核人', '審核時間', '審核意見', '輸出檔', '摘要', '審核人帳號', '複核人', '複核人帳號', '複核時間', '歷程', '內容', '內容2', '內容3', '內容4'];
var REC_BIG = ['內容', '內容2', '內容3', '內容4'];        // 表單全文，列表用不到
var ST = { draft: '草稿', sub: '送審', back: '退回', ok: '核可', chk: '待複核' };

// ---------- 表單清單 ----------
function firstLine_(s) { return String(s || '').split('\n')[0].trim(); }
/** 去掉【】與（）裡的補充說明，用來對應內建欄位設定。 */
function baseName_(s) { return String(s || '').replace(/【[^】]*】/g, '').replace(/[（(][^）)]*[）)]/g, '').trim(); }
function forms_() {
  if (MEMO_.forms) return MEMO_.forms;
  var t = table_(FORMS_SHEET, ['序號', '週期', '其他週期', '評鑑項次', '表單名稱', '負責單位', '督促協助單位', '導入系統', '備註'].concat(FORM_EXTRA));
  var out = [];
  rows_(t).forEach(function (r) {
    var no = str_(r['序號']), full = str_(r['表單名稱']);
    if (!no || !full) return;
    var name = firstLine_(full), schema = null, custom = str_(r['欄位設定']);
    if (custom) { try { schema = JSON.parse(custom); } catch (e) { schema = null; } }
    if (!schema) schema = FORM_DEFS[name] || FORM_DEFS[baseName_(name)] || null;
    // 導入系統 ⅴ＝凱琳已有：只提醒、不在本系統填寫；未標 ⅴ＝本系統要填寫。
    var imported = /ⅴ|v|✓|✔|是/i.test(str_(r['導入系統']));
    var sys = !imported;
    // 評鑑項次代碼（A1、B8…）若誤放在週期或其他週期欄，搬到項次欄；週期只留真正的週期名稱。
    var itemCodes = [], cycles = [];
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
      sys: sys, remind: true, schema: schema, ready: (sys || showSysOn_()) && !!schema && str_(r['啟用填寫']) !== '否',
      tpl: str_(r['範本檔ID']), tplName: str_(r['範本檔名']), tplType: str_(r['範本類型']), fmt: str_(r['輸出格式']) || 'PDF',
      sched: sched, schedText: scheduleSummary_(sched)
    });
  });
  return (MEMO_.forms = out);
}
/** 網址用的表單代號：表單序號經伺服器金鑰雜湊後取 12 碼（不可猜、不改試算表的序號）。 */
function formAlias_(no) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('form|' + String(no), secret_())).slice(0, 12);
}
/** 網址用的期別代號：表單、週期、期別經金鑰雜湊後取 12 碼。 */
function pAlias_(no, cycle, label) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('period|' + String(no) + '|' + String(cycle) + '|' + String(label), secret_())).slice(0, 12);
}
/** 由期別代號找回（週期、期別）：只找固定週期，範圍是過去 400 天到未來 60 天。 */
function periodOfAlias_(f, pa) {
  var today = today_(), from = ymd_(addDays_(parseYmd_(today), -400)), to = ymd_(addDays_(parseYmd_(today), 60));
  var hit = null;
  fixedCycles_(f).forEach(function (c) {
    if (hit) return;
    schedulePeriodsBetween_(f, c, from, to, 600).forEach(function (p) {
      if (!hit && pAlias_(f.no, c, p.label) === String(pa)) hit = { cycle: c, label: p.label };
    });
  });
  return hit;
}
/** 接受表單序號，也接受網址代號（舊連結用序號，仍然可以開）。權限仍由 canSee_ 檢查。 */
function formOf_(no) {
  var s = String(no), all = forms_();
  var f = all.filter(function (x) { return x.no === s; })[0] || all.filter(function (x) { return formAlias_(x.no) === s; })[0];
  if (!f) throw new Error('no_form');
  return f;
}
function fixedCycles_(f) { return f.cycles.filter(isFixedCycle_); }
function isEventForm_(f) { return !fixedCycles_(f).length; }

// ---------- 指派：誰填、誰審 ----------
function assignRows_() {
  if (MEMO_.assign) return MEMO_.assign;
  var m = {};
  rows_(table_(ASSIGN_SHEET, ASSIGN_HEAD)).forEach(function (r) { var no = str_(r['表單序號']); if (no) m[no] = r; });
  return (MEMO_.assign = m);
}
function peopleFrom_(s) {
  return String(s || '').split(/[、,，\s]+/).map(function (x) { return x.trim(); }).filter(function (x) { return x; })
    .map(function (x) { return acctOf_(nid_(x)) || staffByName_(x); }).filter(function (a) { return a && a.on && !hiddenAcct_(a); });
}
function byTitles_(text) {
  var want = splitTitles_(text);
  return pickable_().filter(function (a) { return a.titles.some(function (t) { return want.indexOf(t) >= 0; }); });
}
/** 負責填寫的人：「指派」工作表優先，否則依「負責單位」對應員工的「對應總表職稱」。 */
function assignees_(f) {
  var key = 'as_' + f.no;
  if (MEMO_[key]) return MEMO_[key];
  var a = assignRows_()[f.no], list = a && str_(a['填寫人']) ? peopleFrom_(a['填寫人']) : byTitles_(f.resp);
  return (MEMO_[key] = list);
}
/** 審核人：「指派」工作表優先，否則依「督促協助單位」對應；都沒有就是主任層級的人。 */
function reviewers_(f) {
  var key = 'rv_' + f.no;
  if (MEMO_[key]) return MEMO_[key];
  var a = assignRows_()[f.no], list = a && str_(a['審核人']) ? peopleFrom_(a['審核人']) : byTitles_(f.sup);
  list = list.filter(function (p) { return p.level >= LV.副主任; });
  if (!list.length) list = pickable_().filter(function (p) { return p.level === LV.主任; });
  return (MEMO_[key] = list);
}
function has_(list, id) { return list.some(function (p) { return p.id === id; }); }
function canSee_(f) { return SESSION_.level >= LV.主任 || has_(assignees_(f), SESSION_.id) || has_(reviewers_(f), SESSION_.id); }
function canFill_(f) { return f.ready && (SESSION_.level >= LV.主任 || has_(assignees_(f), SESSION_.id) || has_(reviewers_(f), SESSION_.id)); }
/** 「管理者審核需他人複核」開啟時：管理員（含系統管理員）核可的紀錄，要由另一位管理員複核才定案。 */
function adminReview_() { return setting_('管理者審核需他人複核') === '是'; }
/** 「關閉審核」開啟時：送出就定案，不需要審核，審核待辦也隱藏。 */
function reviewOff_() { return setting_('關閉審核') === '是'; }
function canReview_(f, rec) {
  if (reviewOff_()) return false;
  if (!(SESSION_.level >= LV.主任 || has_(reviewers_(f), SESSION_.id))) return false;
  if (!rec) return true;
  if (adminReview_()) return rec.by !== SESSION_.id;          // 開啟時，填寫的人不能自己審
  return rec.by !== SESSION_.id || SESSION_.level >= LV.管理員;
}
/** 待複核：任一位管理員都可以複核，但不能是審核的人，也不能是填寫的人。 */
function canCheck_(rec) {
  return !!rec && rec.status === ST.chk && SESSION_.level >= LV.管理員 && rec.by !== SESSION_.id && rec.reviewerId !== SESSION_.id;
}

// ---------- 填寫紀錄 ----------
function recTable_() { return table_(REC_SHEET, REC_HEAD); }
function recRows_() {
  if (MEMO_.recs) return MEMO_.recs;
  var t = recTable_(), rows = rows_(t, REC_BIG), lazy = !!t.lazy;
  MEMO_.recs = rows.filter(function (r) { return str_(r['紀錄ID']); }).map(function (r) {
    var hist = [];
    try { var hp = JSON.parse(str_(r['歷程']) || '[]'); if (hp instanceof Array) hist = hp; } catch (e) {}
    return { row: r._row, id: str_(r['紀錄ID']), no: str_(r['表單序號']), name: str_(r['表單名稱']), cycle: str_(r['週期']),
             label: str_(r['期別']).replace(/^'/, ''), due: str_(r['應完成日']).slice(0, 10), status: str_(r['狀態']),
             by: str_(r['填寫人帳號']), byName: str_(r['填寫人']), created: str_(r['建立時間']), updated: str_(r['更新時間']),
             submitted: str_(r['送審時間']), reviewer: str_(r['審核人']), reviewerId: str_(r['審核人帳號']), reviewed: str_(r['審核時間']), comment: str_(r['審核意見']),
             checker: str_(r['複核人']), checked: str_(r['複核時間']),
             files: str_(r['輸出檔']), summary: str_(r['摘要']), history: hist,
             _json: lazy ? null : [r['內容'], r['內容2'], r['內容3'], r['內容4']].map(function (x) { return String(x == null ? '' : x); }).join('') };
  });
  return MEMO_.recs;
}
function recOf_(id) { return recRows_().filter(function (r) { return r.id === id; })[0] || null; }
function recFor_(no, cycle, label) {
  if (!MEMO_.recIdx || MEMO_.recIdxOf !== recRows_()) {     // 依「表單|期別」建索引，待辦計算時不用每期掃一次全部紀錄
    var idx = {};
    recRows_().forEach(function (r) { var k = r.no + '|' + r.label; (idx[k] = idx[k] || []).push(r); });
    MEMO_.recIdx = idx; MEMO_.recIdxOf = recRows_();
  }
  return (MEMO_.recIdx[no + '|' + label] || []).filter(function (r) { return !cycle || r.cycle === cycle; })[0] || null;
}
function recMeta_(r) {
  var o = {};
  Object.keys(r).forEach(function (k) { if (k !== '_json' && k !== 'row') o[k] = r[k]; });
  return o;
}
function dataOf_(r) {
  if (r._json == null) {   // 從快取來的紀錄沒有內容欄，用到時只讀這一列
    var t = recTable_(), v = t.sh.getRange(r.row, 1, 1, t.w).getValues()[0];
    r._json = ['內容', '內容2', '內容3', '內容4'].map(function (c) { var x = t.col[c] ? v[t.col[c] - 1] : ''; return String(x == null ? '' : x); }).join('');
  }
  try { return JSON.parse(r._json || '{}') || {}; } catch (e) { return {}; }
}
function isDone_(r) { return !!r && (r.status === ST.sub || r.status === ST.chk || r.status === ST.ok); }

/** 寫回一列（只寫有給的欄位）。 */
function writeRec_(row, o) {
  var t = recTable_();
  Object.keys(o).forEach(function (k) {
    if (k === 'json') {
      var s = o.json, parts = [s.slice(0, CHUNK), s.slice(CHUNK, CHUNK * 2), s.slice(CHUNK * 2, CHUNK * 3), s.slice(CHUNK * 3)];
      if (s.length > CHUNK * 4) throw new Error('too_big');
      ['內容', '內容2', '內容3', '內容4'].forEach(function (c, i) { t.sh.getRange(row, t.col[c]).setNumberFormat('@').setValue(parts[i]); });
    } else if (t.col[k]) {
      t.sh.getRange(row, t.col[k]).setNumberFormat('@').setValue(o[k] == null ? '' : String(o[k]));
    }
  });
}

/** 依欄位設定只留下表單有的欄位。 */
function cleanData_(schema, data) {
  var out = {};
  data = data || {};
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (f) {
      if (!f.k || f.type === 'note') return;
      var v = data[f.k];
      if (v == null || v === '') return;
      out[f.k] = JSON.parse(JSON.stringify(v));
    });
  });
  return out;
}
/** 欄位是否必填：欄位本身設 req，或管理設定「全部欄位必填」＝是（備註、說明、附件不算）。 */
function isReq_(f) {
  if (f.req) return true;
  if (setting_('全部欄位必填') !== '是') return false;
  return f.type !== 'note' && f.type !== 'files' && !/備[註注]/.test(f.label || '');
}
/**
 * 欄位填寫規則（與 Index.html 的 ruleMsg 相同）：min／max、int、maxLen、digits、pattern＋patternMsg、date 的 min／max 可寫 "today"。
 * 回傳錯誤文字，沒錯回傳空字串。送審時檢查；存草稿不擋。
 */
function ruleMsg_(f, v) {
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
  if (f.pattern && !new RegExp(f.pattern).test(v)) return f.patternMsg || lab + '格式不對';
  return '';
}
/** 表格欄位的每一格照 cols 上的規則檢查（與 Index.html 的 tableRuleMsgs 相同）。 */
function tableRuleMsgs_(fd, v) {
  var out = [];
  if (!v || typeof v !== 'object' || !fd.cols) return out;
  var rows = fd.rows ? fd.rows.map(function (n, i) { return [n, v[i] || {}]; })
    : (v instanceof Array ? v : []).map(function (r, i) { return ['第 ' + (i + 1) + ' 列', r || {}]; });
  rows.forEach(function (rw) {
    fd.cols.forEach(function (c) {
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
function rules_(schema, data) {
  var out = [];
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
function missing_(schema, data) {
  var miss = [];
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
function shown_(f, data) {
  if (!f.show) return true;
  var v = data[f.show.k], want = f.show.in || [f.show.eq];
  if (v instanceof Array) return v.some(function (x) { return want.indexOf(x) >= 0; });
  return want.indexOf(v) >= 0;
}
function summaryOf_(schema, data) {
  return (schema.summary || []).map(function (k) {
    var v = data[k];
    return v instanceof Array ? v.join('、') : str_(v);
  }).filter(function (x) { return x; }).join('／').slice(0, 200);
}

// ---------- 待辦 ----------
var LOOKBACK_DAILY = 14;            // 每日表：只往回看兩週的漏填
function startDate_() { return setting_('啟用日期') || today_(); }
/** 某張表在 [from, today] 之間每一期的狀態。 */
function periodStatus_(f, cycle, from, today, max) {
  return schedulePeriodsBetween_(f, cycle, from, today, max).map(function (p) {
    var r = recFor_(f.no, cycle, p.label);
    return { cycle: cycle, label: p.label, pa: pAlias_(f.no, cycle, p.label), start: p.start, due: p.due, status: r ? r.status : '', id: r ? r.id : '', by: r ? r.byName : '' };
  });
}
function myTodo() {
  var today = today_(), start = startDate_(), me = SESSION_.id, out = { overdue: [], today: [], soon: [], later: [], back: [], draft: [], events: [] };
  forms_().forEach(function (f) {
    if (!f.ready || !has_(assignees_(f), me)) return;
    if (isEventForm_(f)) { out.events.push({ no: f.no, name: f.name, item: f.item, cycle: f.cycles[0] || '' }); return; }
    fixedCycles_(f).forEach(function (c) {
      var from = start;
      if (CYCLE_DEF[c].kind === 'day') { var lb = ymd_(addDays_(parseYmd_(today), -LOOKBACK_DAILY + 1)); if (lb > from) from = lb; }
      var daily = CYCLE_DEF[c].kind === 'day', late = [];
      periodStatus_(f, c, from, today, 60).forEach(function (p) {
        if (p.status === ST.sub || p.status === ST.chk || p.status === ST.ok) return;
        var card = { no: f.no, name: f.name, item: f.item, cycle: c, label: p.label, pa: pAlias_(f.no, c, p.label), due: p.due, status: p.status, id: p.id, days: daysBetween_(today, p.due) };
        if (p.status === ST.back) out.back.push(card);
        else if (p.due < today && daily && !p.status) late.push(card);          // 每日表的漏填合併成一張卡
        else if (p.due < today) out.overdue.push(card);
        else if (p.due === today) out.today.push(card);
        else if (card.days <= 7) out.soon.push(card);
        else out.later.push(card);
        if (p.status === ST.draft) card.draft = true;
      });
      if (late.length === 1) out.overdue.push(late[0]);
      else if (late.length) {
        var last = late[late.length - 1];
        out.overdue.push({ no: f.no, name: f.name, item: f.item, cycle: c, label: last.label + ' 起共 ' + late.length + ' 天未填', due: last.due,
                           days: last.days, group: late.map(function (x) { return x.label; }) });
      }
    });
  });
  // 自己的事件型草稿／退回
  recRows_().forEach(function (r) {
    if (r.by !== me || r.status === ST.sub || r.status === ST.chk || r.status === ST.ok) return;
    var f = forms_().filter(function (x) { return x.no === r.no; })[0];
    if (!f || !isEventForm_(f)) return;
    (r.status === ST.back ? out.back : out.draft).push({ no: r.no, name: r.name, item: f.item, cycle: r.cycle, label: r.label, status: r.status, id: r.id, summary: r.summary });
  });
  var byDue = function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; };
  ['overdue', 'today', 'soon', 'later'].forEach(function (k) { out[k].sort(byDue); });
  if (SESSION_.level >= LV.副主任) out.reviews = reviewQueue().length;
  return out;
}

// ---------- 表單列表、開表單 ----------
/** 填寫頁的全站選項（管理 › 系統設定 › 表單填寫選項）。 */
/** 凱琳（ⅴ）表單是否也發提醒：預設是（與原本行為相同）。 */
/** 凱琳（ⅴ）表單能否在本系統填寫：管理設定「表單頁顯示凱琳的表單」＝是，且該表已建立欄位設定。 */
function showSysOn_() { return setting_('表單頁顯示凱琳表單') === '是'; }
function remindOn_(f) { return !!f.remind && (!!f.sys || setting_('凱琳表單也提醒') !== '否'); }
function fillOpts_() {
  return { remindSys: setting_('凱琳表單也提醒') !== '否', showSys: setting_('表單頁顯示凱琳表單') === '是', tickAll: setting_('顯示全部打勾按鈕') !== '否', allReq: setting_('全部欄位必填') === '是', roomy: setting_('按鈕留白') === '是' };
}
function listForms() {
  var opts = fillOpts_();
  return forms_().filter(function (f) { return (f.sys || opts.showSys) && canSee_(f); }).map(function (f) {
    return { no: f.no, name: f.name, item: f.item, cycles: f.cycles, resp: f.resp, sup: f.sup, ready: f.ready, sys: !!f.sys, event: isEventForm_(f),
             mine: has_(assignees_(f), SESSION_.id), assignees: assignees_(f).map(function (p) { return p.name; }) };
  });
}
function formMeta_(f) {
  return { no: f.no, alias: formAlias_(f.no), name: f.name, full: f.full, item: f.item, cycles: f.cycles, resp: f.resp, sup: f.sup, note: f.note, event: isEventForm_(f),
           fmt: f.fmt, monthExport: !!(f.schema && f.schema.monthExport),
           assignees: assignees_(f).map(function (p) { return p.name; }), reviewers: reviewers_(f).map(function (p) { return p.name; }) };
}
/** 一張表的首頁：最近各期狀態（固定週期）或紀錄列表（事件型）。 */
function openForm(no) {
  var f = formOf_(no);
  if (!canSee_(f)) throw new Error('forbidden');
  var out = { form: formMeta_(f), canFill: canFill_(f), periods: [], records: [] };
  var today = today_(), start = startDate_();
  fixedCycles_(f).forEach(function (c) {
    var from = ymd_(addDays_(parseYmd_(today), -400));
    out.periods = out.periods.concat(periodStatus_(f, c, from < start ? from : start, today, CYCLE_DEF[c].kind === 'day' ? 31 : 12)
      .map(function (p) { p.late = !isDone_({ status: p.status }) && p.due < today && p.due >= start; return p; }));
  });
  out.records = recRows_().filter(function (r) { return r.no === f.no; }).slice(-200).reverse().map(recMeta_);
  return out;
}
/**
 * 開一份填寫紀錄：{id} 開舊的；{no, cycle, label} 開固定週期某一期（沒有就是空白）；{no, isNew:true} 事件型新增。
 * 回傳表單設定、資料、上一期資料（參考用）與可以做的動作。
 */
function openRecord(q) {
  q = q || {};
  var r = q.id ? recOf_(q.id) : null;
  var f = formOf_(r ? r.no : q.no);
  if (!canSee_(f)) throw new Error('forbidden');
  if (!f.schema) throw new Error('no_schema');
  if (!r && q.pa && !q.label) {
    var hit = periodOfAlias_(f, q.pa);
    if (!hit) throw new Error('no_period');
    q = { no: f.no, cycle: hit.cycle, label: hit.label };
  }
  var cycle = r ? r.cycle : (q.cycle || f.cycles[0] || ''), label = r ? r.label : String(q.label || '');
  if (!r && label && isFixedCycle_(cycle)) r = recFor_(f.no, cycle, label);
  var due = r ? r.due : '';
  if (!r && isFixedCycle_(cycle)) {
    if (!label) label = schedulePeriodOf_(f, cycle, today_()).label;
    due = schedulePeriodByLabel_(f, cycle, label).due;
  }
  // 上一期（固定週期）或同表最近一筆（事件型）作參考
  var prev = null;
  var mine = recRows_().filter(function (x) { return x.no === f.no && (!r || x.id !== r.id) && (x.status === ST.ok || x.status === ST.sub || x.status === ST.chk); });
  if (isFixedCycle_(cycle)) mine = mine.filter(function (x) { return x.label < label; });
  if (mine.length) {
    mine.sort(function (a, b) { return a.label < b.label ? 1 : -1; });
    prev = { label: mine[0].label, data: dataOf_(mine[0]), by: mine[0].byName };
  }
  var status = r ? r.status : '';
  var editable = canFill_(f) && (status !== ST.ok || SESSION_.level >= LV.系統管理員);
  return {
    form: formMeta_(f), schema: f.schema, staff: staffNames_(),
    rec: r ? recMeta_(r) : { id: '', no: f.no, cycle: cycle, label: label, due: due, status: '' },
    data: r ? dataOf_(r) : {}, prev: prev, me: SESSION_.name,
    can: { edit: editable, review: !!r && ((status === ST.sub && canReview_(f, r)) || canCheck_(r)),
           coedit: !!r && (status === ST.sub || status === ST.chk) && r.by !== SESSION_.id && (canReview_(f, r) || canCheck_(r) || SESSION_.level >= LV.系統管理員),
           comment: !!r && (SESSION_.level >= LV.主任 || has_(reviewers_(f), SESSION_.id)),
           del: !!r && status !== ST.ok && (r.by === SESSION_.id || SESSION_.level >= LV.系統管理員),
           export: !!r }
  };
}
function periodByLabel_(cycle, label) {
  // 從標籤反推：往回找最多 3 年內符合的那一期
  var ps = periodsBetween_(cycle, ymd_(addDays_(parseYmd_(today_()), -1100)), ymd_(addDays_(parseYmd_(today_()), 370)), 1500);
  var p = ps.filter(function (x) { return x.label === label; })[0];
  if (!p) throw new Error('bad_period');
  return p;
}
function staffNames_() { return pickable_().map(function (a) { return { name: a.name, title: a.title }; }); }
function newRecord(no) { return openRecord({ no: no, isNew: true }); }

/** 比對代修前後的欄位變更摘要（給審核時間軸顯示）。 */
function fmtVal_(v) {
  if (v == null || v === '') return '（空）';
  if (v instanceof Array) return v.length ? v.map(function (x) { return typeof x === 'object' ? JSON.stringify(x) : String(x); }).join('、').slice(0, 60) : '（空）';
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 60);
  return String(v).slice(0, 60);
}
function diffData_(schema, oldD, newD) {
  var out = [];
  oldD = oldD || {}; newD = newD || {};
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (fd) {
      if (!fd.k || fd.type === 'note') return;
      var a = oldD[fd.k], b = newD[fd.k];
      if (JSON.stringify(a == null ? '' : a) === JSON.stringify(b == null ? '' : b)) return;
      if (fd.type === 'checklist' && fd.items) {
        var oa = a || {}, nb = b || {};
        fd.items.forEach(function (it) {
          var ov = oa[it.k] || {}, nv = nb[it.k] || {};
          if (JSON.stringify(ov) !== JSON.stringify(nv)) {
            out.push((it.label || it.k) + '：「' + fmtVal_([ov.v, ov.note].filter(Boolean).join('／')) + '」→「' + fmtVal_([nv.v, nv.note].filter(Boolean).join('／')) + '」');
          }
        });
      } else if (fd.type === 'table') {
        out.push('修改「' + (fd.label || fd.k) + '」表格內容');
      } else {
        out.push((fd.label || fd.k) + '：「' + fmtVal_(a) + '」→「' + fmtVal_(b) + '」');
      }
    });
  });
  return out.slice(0, 15);
}
function pushHistory_(r, entry) {
  var h = (r && r.history ? r.history.slice() : []);
  h.push(entry);
  if (h.length > 50) h = h.slice(-50);
  while (JSON.stringify(h).length > 40000 && h.length > 1) h.shift();
  return JSON.stringify(h);
}

/** 存檔：action = 'draft'（存草稿）、'submit'（送審）或 'coedit'（審核者／管理者代修）。 */
function saveRecord(o) {
  o = o || {};
  return withLock_(function () {
    MEMO_.recs = null;
    var r = o.id ? recOf_(o.id) : null;
    var f = formOf_(r ? r.no : o.no);
    var isCoEdit = !!(r && o.action === 'coedit');
    if (isCoEdit) {
      if (!canReview_(f, r) && !canCheck_(r) && SESSION_.level < LV.系統管理員) throw new Error('forbidden');
      if (r.status !== ST.sub && r.status !== ST.chk) throw new Error('locked_rec');
    } else {
      if (!canFill_(f)) throw new Error('forbidden');
      if (r && (r.status === ST.ok || r.status === ST.chk) && SESSION_.level < LV.系統管理員) throw new Error('locked_rec');
    }
    var cycle = r ? r.cycle : String(o.cycle || f.cycles[0] || ''), label = r ? r.label : String(o.label || ''), due = r ? r.due : '';
    var data = cleanData_(f.schema, o.data);
    if (!r) {
      if (isFixedCycle_(cycle)) {
        if (!label) label = schedulePeriodOf_(f, cycle, today_()).label;
        due = schedulePeriodByLabel_(f, cycle, label).due;
        r = recFor_(f.no, cycle, label);                  // 別人剛好也開了同一期：寫進同一份
        if (r && r.status === ST.ok) throw new Error('locked_rec');
      } else {
        var pk = f.schema.periodKey;
        label = (pk && data[pk]) ? String(data[pk]).slice(0, 10) : today_();
      }
    } else if (!isFixedCycle_(cycle) && f.schema.periodKey && data[f.schema.periodKey]) {
      label = String(data[f.schema.periodKey]).slice(0, 10);
    }
    var submit = o.action === 'submit';
    if (submit) {
      var miss = missing_(f.schema, data);
      if (miss.length) throw new Error('missing:' + miss.join('、'));
      var bad = rules_(f.schema, data);
      if (bad.length) throw new Error('rule:' + bad.join('、'));
    }
    var json = JSON.stringify(data), now = now_();
    var oldData = r && (isCoEdit || (r.status === ST.sub && r.by && r.by !== SESSION_.id)) ? dataOf_(r) : null;
    var diffs = oldData ? diffData_(f.schema, oldData, data) : [];
    var status = isCoEdit ? r.status : (submit ? (reviewOff_() ? ST.ok : ST.sub) : (r && (r.status === ST.sub || r.status === ST.chk) ? r.status : (r && r.status === ST.ok ? ST.ok : ST.draft)));
    var keepBy = !!(r && r.by && r.by !== SESSION_.id && (isCoEdit || r.status === ST.sub || r.status === ST.chk || r.status === ST.ok));
    var fields = { '期別': label, '狀態': status, '填寫人帳號': keepBy ? r.by : SESSION_.id, '填寫人': keepBy ? r.byName : SESSION_.name, '更新時間': now, '摘要': summaryOf_(f.schema, data), json: json };
    if (submit) {
      fields['送審時間'] = now; fields['審核意見'] = '';
      fields['歷程'] = pushHistory_(r, { at: now, by: SESSION_.name, role: SESSION_.role, act: keepBy ? '代修並送審' : '送審', msg: String(o.editNote || '').trim().slice(0, 300), diffs: diffs });
    } else if (isCoEdit || (keepBy && diffs.length)) {
      fields['歷程'] = pushHistory_(r, { at: now, by: SESSION_.name, role: SESSION_.role, act: '代修', msg: String(o.editNote || '').trim().slice(0, 300), diffs: diffs });
    }
    if (submit && reviewOff_()) { fields['審核人'] = ''; fields['審核人帳號'] = ''; fields['審核時間'] = now; }
    var id;
    if (r) {
      id = r.id;
      writeRec_(r.row, fields);
    } else {
      var t = recTable_();
      id = Utilities.getUuid().replace(/-/g, '');   // 128 位亂數，網址 #rec/ 不含時間或可猜的部分
      var row = Math.max(t.sh.getLastRow(), 1) + 1;
      fields['紀錄ID'] = id; fields['表單序號'] = f.no; fields['表單名稱'] = f.name; fields['週期'] = cycle; fields['應完成日'] = due; fields['建立時間'] = now;
      writeRec_(row, fields);
    }
    MEMO_.recs = null;
    log_(isCoEdit ? '代修' : (submit ? '送審' : '存檔'), f.name + ' ' + label, isCoEdit ? (diffs.join('；') || '無欄位變更') : ('紀錄 ' + id));
    if (submit && !reviewOff_()) try { notifyReviewers_(f, recOf_(id)); } catch (e) {}
    return openRecord({ id: id });
  });
}

/**
 * 審核：ok=true 核可；false 退回（要附意見）；'comment' 純留言不改變狀態。
 * 「管理者審核需他人複核」開啟時，管理員核可的紀錄先變成「待複核」，由另一位管理員按核可才定案。
 */
function reviewRecord(id, ok, comment) {
  return withLock_(function () {
    MEMO_.recs = null;
    var r = recOf_(id);
    if (!r) throw new Error('no_rec');
    var f = formOf_(r.no);
    comment = String(comment || '').trim().slice(0, 1000);
    if (ok === 'comment') {
      if (!comment) throw new Error('need_comment');
      if (!(SESSION_.level >= LV.主任 || has_(reviewers_(f), SESSION_.id))) throw new Error('forbidden');
      var nowC = now_();
      writeRec_(r.row, { '歷程': pushHistory_(r, { at: nowC, by: SESSION_.name, role: SESSION_.role, act: '留言', msg: comment }) });
      MEMO_.recs = null;
      log_('審核留言', f.name + ' ' + r.label, comment);
      return openRecord({ id: id });
    }
    var checking = r.status === ST.chk;
    if (checking ? !canCheck_(r) : (r.status !== ST.sub || !canReview_(f, r))) throw new Error('forbidden');
    if (!ok && !comment) throw new Error('need_comment');
    var now = now_(), who = { '審核人': SESSION_.name, '審核人帳號': SESSION_.id, '審核時間': now };
    var proxy = !checking && ok && !has_(reviewers_(f), SESSION_.id) && SESSION_.level >= LV.主任;
    var fields, act;
    if (checking) {
      // 複核：核可就定案（審核人保留）；退回則由複核的人記為退回人
      fields = ok ? { '狀態': ST.ok, '複核人': SESSION_.name, '複核人帳號': SESSION_.id, '複核時間': now }
                  : Object.assign({ '狀態': ST.back, '審核意見': comment }, who);
      act = ok ? '複核核可' : '複核退回';
    } else if (ok && adminReview_() && SESSION_.level >= LV.管理員) {
      fields = Object.assign({ '狀態': ST.chk, '審核意見': comment }, who);
      act = proxy ? '代審（待複核）' : '審核（待複核）';
    } else {
      fields = Object.assign({ '狀態': ok ? ST.ok : ST.back, '審核意見': comment }, who);
      act = ok ? (proxy ? '代審核可' : '核可') : '退回';
    }
    fields['歷程'] = pushHistory_(r, { at: now, by: SESSION_.name, role: SESSION_.role, act: act, msg: comment });
    writeRec_(r.row, fields);
    MEMO_.recs = null;
    log_(act, f.name + ' ' + r.label, comment);
    if (!ok) try { notifyReturned_(f, recOf_(id)); } catch (e) {}
    return openRecord({ id: id });
  });
}
function deleteRecord(id) {
  return withLock_(function () {
    MEMO_.recs = null;
    var r = recOf_(id);
    if (!r) throw new Error('no_rec');
    if (r.status === ST.ok || !(r.by === SESSION_.id || SESSION_.level >= LV.系統管理員)) throw new Error('forbidden');
    recTable_().sh.deleteRow(r.row);
    MEMO_.recs = null;
    log_('刪除', r.name + ' ' + r.label, '紀錄 ' + id + '（' + r.status + '）');
    return true;
  });
}
function listRecords(no) {
  var f = formOf_(no);
  if (!canSee_(f)) throw new Error('forbidden');
  return recRows_().filter(function (r) { return r.no === f.no; }).reverse().map(recMeta_);
}
/** 待我審核。 */
function reviewQueue() {
  if (SESSION_.level < LV.副主任 || reviewOff_()) return [];
  return recRows_().filter(function (r) {
    if (r.status === ST.chk) return canCheck_(r);
    if (r.status !== ST.sub) return false;
    var f = forms_().filter(function (x) { return x.no === r.no; })[0];
    return f && canReview_(f, r);
  }).map(recMeta_);
}

/** 已核准／已退回的紀錄（副主任以上）：主任以上看全部，副主任只看自己審過的；最近 200 筆。 */
function reviewHistory() {
  if (SESSION_.level < LV.副主任) return [];
  var rows = recRows_().filter(function (r) { return (r.status === ST.ok || r.status === ST.back) && r.reviewed; });
  if (SESSION_.level < LV.主任) rows = rows.filter(function (r) { return r.reviewerId === SESSION_.id; });
  rows.sort(function (a, b) { return a.reviewed < b.reviewed ? 1 : a.reviewed > b.reviewed ? -1 : 0; });
  return rows.slice(0, 200).map(recMeta_);
}

/** 總覽（主任以上）：每張可填寫的表本期狀態、逾期數、負責人。 */
function overview() {
  need_(LV.主任);
  var today = today_(), start = startDate_(), rows = [], tot = { forms: 0, done: 0, late: 0, unassigned: 0, review: 0 };
  forms_().forEach(function (f) {
    if (!f.sys) return;
    var who = assignees_(f).map(function (p) { return p.name; });
    var o = { no: f.no, name: f.name, item: f.item, cycles: f.cycles, ready: f.ready, event: isEventForm_(f), assignees: who, cur: [], late: 0, count: 0 };
    if (f.ready) {
      tot.forms++;
      if (!who.length) tot.unassigned++;
      fixedCycles_(f).forEach(function (c) {
        var from = start;
        if (CYCLE_DEF[c].kind === 'day') { var lb = ymd_(addDays_(parseYmd_(today), -30)); if (lb > from) from = lb; }
        var ps = periodStatus_(f, c, from, today, 400);
        if (ps[0]) o.cur.push({ cycle: c, label: ps[0].label, due: ps[0].due, status: ps[0].status });
        o.late += ps.filter(function (p) { return p.due < today && !isDone_({ status: p.status }); }).length;
      });
      o.count = recRows_().filter(function (r) { return r.no === f.no; }).length;
      if (o.cur.length && o.cur.every(function (c) { return isDone_({ status: c.status }); })) tot.done++;
      tot.late += o.late;
    }
    rows.push(o);
  });
  tot.review = reviewOff_() ? 0 : recRows_().filter(function (r) { return r.status === ST.sub || r.status === ST.chk; }).length;
  return { rows: rows, tot: tot, today: today, start: start };
}

// ---------- 表單管理（系統管理員） ----------
function listFormConfig() {
  need_(LV.系統管理員);
  return forms_().map(function (f) {
    return { no: f.no, name: f.name, item: f.item, cycles: f.cycles, resp: f.resp, sup: f.sup, sys: f.sys, remind: f.remind, hasSchema: !!f.schema, ready: f.ready,
             tpl: f.tpl, tplName: f.tplName, tplType: f.tplType, fmt: f.fmt, builtIn: !!(FORM_DEFS[f.name] || FORM_DEFS[baseName_(f.name)]),
             sched: f.sched, schedText: f.schedText,
             assign: (assignRows_()[f.no] ? { fill: str_(assignRows_()[f.no]['填寫人']), review: str_(assignRows_()[f.no]['審核人']) } : null),
             assignees: assignees_(f).map(function (p) { return p.name; }), reviewers: reviewers_(f).map(function (p) { return p.name; }) };
  });
}
/** 存一張表的設定：名稱、項次（組別）、週期、負責／督促單位、啟用填寫、範本檔ID、輸出格式、指定填寫人／審核人。 */
function saveFormConfig(o) {
  need_(LV.系統管理員);
  o = o || {};
  return withLock_(function () {
    var head = ['序號', '週期', '其他週期', '評鑑項次', '表單名稱', '負責單位', '督促協助單位', '導入系統', '備註'].concat(FORM_EXTRA);
    var f = formOf_(o.no), t = table_(FORMS_SHEET, head);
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
        try { var df = DriveApp.getFileById(id); nm = df.getName(); ty = typeOfMime_(df.getMimeType()); } catch (e) { throw new Error('no_file'); }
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
    if (o.fill != null || o.review != null) {
      var at = table_(ASSIGN_SHEET, ASSIGN_HEAD), cur = assignRows_()[f.no];
      var row = cur ? cur._row : Math.max(at.sh.getLastRow(), 1) + 1;
      at.sh.getRange(row, 1, 1, 4).setNumberFormat('@').setValues([[f.no, o.name ? String(o.name).trim() : f.name, String(o.fill || '').trim(), String(o.review || '').trim()]]);
    }
    log_('表單設定', o.name ? String(o.name).trim() : f.name, JSON.stringify(o));
    MEMO_ = {};
    return listFormConfig();
  });
}

/** 系統管理員新增一個項次（一張表單）：序號自動編號，預設可在本系統填寫、尚未建立填寫頁。 */
function addFormItem(o) {
  need_(LV.系統管理員);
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
    var no = String(max + 1), vals = { '序號': no, '週期': cycle, '評鑑項次': item, '表單名稱': name, '負責單位': resp, '督促協助單位': sup, '導入系統': '', '備註': '' };
    var width = Math.max.apply(null, Object.keys(t.col).map(function (k) { return t.col[k]; }).concat([head.length]));
    var line = []; for (var i = 0; i < width; i++) line.push('');
    Object.keys(vals).forEach(function (h) { if (t.col[h]) line[t.col[h] - 1] = vals[h]; });
    t.sh.appendRow(line);
    var fill = String(o.fill || '').trim(), review = String(o.review || '').trim();
    if (fill || review) {
      var at = table_(ASSIGN_SHEET, ASSIGN_HEAD);
      var arow = Math.max(at.sh.getLastRow(), 1) + 1;
      at.sh.getRange(arow, 1, 1, 4).setNumberFormat('@').setValues([[no, name, fill, review]]);
    }
    log_('新增表單項次', name, JSON.stringify({ no: no, item: item, cycle: cycle }));
    MEMO_ = {};
    return listFormConfig();
  });
}
/** 系統管理員刪除一個項次。已有填寫紀錄的表單不能刪（改用「停用」）；指派的人也一起移除。 */
function deleteFormItem(o) {
  need_(LV.系統管理員);
  o = o || {};
  var f = formOf_(o.no);
  if (recRows_().some(function (r) { return r.no === f.no; })) throw new Error('has_records');
  return withLock_(function () {
    var t = table_(FORMS_SHEET, FORM_EXTRA);
    t.sh.deleteRow(f.row);
    var a = assignRows_()[f.no];
    if (a && a._row) table_(ASSIGN_SHEET, ASSIGN_HEAD).sh.deleteRow(a._row);
    log_('刪除表單項次', f.name, JSON.stringify({ no: f.no }));
    MEMO_ = {};
    return listFormConfig();
  });
}

/** 填寫限制可以設定的欄位類型，與可用的規則。 */
var RULE_KEYS_ = ['req', 'min', 'max', 'int', 'maxLen', 'digits', 'pattern', 'patternMsg'];
function ruleFieldsOf_(schema) {
  var out = [];
  (schema.sections || []).forEach(function (s) {
    (s.fields || []).forEach(function (fd) {
      if (fd.type === 'note' || fd.type === 'files') return;
      var r = {};
      RULE_KEYS_.forEach(function (k) { if (fd[k] != null) r[k] = fd[k]; });
      out.push({ k: fd.k, label: fd.label, type: fd.type || 'text', section: s.title || '', unit: fd.unit || '', rules: r });
    });
  });
  return out;
}
/** 管理者看到的填寫限制：每個可設定的欄位與目前的規則。 */
function getFieldRules(no) {
  need_(LV.系統管理員);
  var f = formOf_(no);
  if (!f.schema) throw new Error('no_schema');
  return { no: f.no, name: f.name, fields: ruleFieldsOf_(f.schema) };
}
/** 把一個欄位的規則整理成安全的值；不合規的丟錯，不寫進試算表。 */
function cleanRule_(fd, r) {
  var out = {}, bad = function (m) { throw new Error('rule_bad:' + fd.label + '：' + m); };
  r = r || {};
  if (r.req) out.req = true;
  var num = function (v) { return v === '' || v == null ? null : Number(v); };
  if (fd.type === 'number') {
    if (num(r.min) != null) { if (!isFinite(num(r.min))) bad('最小值要是數字'); out.min = num(r.min); }
    if (num(r.max) != null) { if (!isFinite(num(r.max))) bad('最大值要是數字'); out.max = num(r.max); }
    if (out.min != null && out.max != null && out.min > out.max) bad('最小值不能大於最大值');
    if (r.int) out.int = true;
  } else if (fd.type === 'text' || fd.type === 'textarea' || !fd.type) {
    if (num(r.maxLen) != null) { if (!(num(r.maxLen) >= 1)) bad('字數上限至少 1'); out.maxLen = Math.floor(num(r.maxLen)); }
    if (fd.type !== 'textarea' && r.digits) out.digits = true;
    if (r.pattern) {
      try { new RegExp(String(r.pattern)); } catch (e) { bad('格式的正規表示式寫錯了'); }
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
function saveFieldRules(o) {
  need_(LV.系統管理員);
  o = o || {};
  return withLock_(function () {
    var f = formOf_(o.no);
    if (!f.schema) throw new Error('no_schema');
    var schema = JSON.parse(JSON.stringify(f.schema)), rules = o.rules || {}, touched = 0;
    schema.sections.forEach(function (s) {
      (s.fields || []).forEach(function (fd) {
        if (!Object.prototype.hasOwnProperty.call(rules, fd.k)) return;
        if (fd.type === 'note' || fd.type === 'files') return;
        RULE_KEYS_.forEach(function (k) { delete fd[k]; });
        var clean = cleanRule_(fd, rules[fd.k]);
        Object.keys(clean).forEach(function (k) { fd[k] = clean[k]; });
        touched++;
      });
    });
    var t = table_(FORMS_SHEET, FORM_EXTRA);
    t.sh.getRange(f.row, t.col['欄位設定']).setNumberFormat('@').setValue(JSON.stringify(schema));
    log_('填寫限制', f.name, touched + ' 個欄位');
    MEMO_ = {};
    return getFieldRules(o.no);
  });
}

/** 驗證表單欄位設定（schema）結構；回傳欄位總數，不合法直接丟 bad_schema。 */
function validateSchema_(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.sections) || !s.sections.length) {
    throw new Error('bad_schema');
  }
  var seen = {}, totalFields = 0;
  var okTypes = { text: 1, textarea: 1, number: 1, date: 1, time: 1, radio: 1, checks: 1, select: 1, staff: 1, files: 1, note: 1, checklist: 1, table: 1 };
  s.sections.forEach(function (sec) {
    if (!sec || typeof sec !== 'object' || !String(sec.title || '').trim() || !Array.isArray(sec.fields)) {
      throw new Error('bad_schema');
    }
    sec.fields.forEach(function (fd) {
      if (!fd || typeof fd !== 'object') throw new Error('bad_schema');
      var k = String(fd.k || '').trim();
      if (!k || seen[k]) throw new Error('bad_schema');
      seen[k] = 1;
      var tp = fd.type || 'text';
      if (!okTypes[tp]) throw new Error('bad_schema');
      if (tp !== 'note' && !String(fd.label || '').trim()) throw new Error('bad_schema');
      if (fd.pattern) {
        try { new RegExp(String(fd.pattern)); } catch (e) { throw new Error('bad_schema'); }
      }
      if (tp === 'radio' || tp === 'checks' || tp === 'select') {
        if (!Array.isArray(fd.options) || !fd.options.length) throw new Error('bad_schema');
      }
      if (tp === 'checklist') {
        if (!Array.isArray(fd.options) || !fd.options.length || !Array.isArray(fd.items)) throw new Error('bad_schema');
        var itemSeen = {};
        fd.items.forEach(function (it) {
          var ik = it && String(it.k || '').trim();
          if (!ik || itemSeen[ik] || !String(it.label || '').trim()) throw new Error('bad_schema');
          itemSeen[ik] = 1;
        });
      }
      if (tp === 'table') {
        if (!Array.isArray(fd.cols) || !fd.cols.length) throw new Error('bad_schema');
        var colSeen = {};
        fd.cols.forEach(function (c) {
          var ck = c && String(c.k || '').trim();
          if (!ck || colSeen[ck] || !String(c.label || '').trim()) throw new Error('bad_schema');
          colSeen[ck] = 1;
          if (c.pattern) {
            try { new RegExp(String(c.pattern)); } catch (e) { throw new Error('bad_schema'); }
          }
        });
      }
      totalFields++;
    });
  });
  return totalFields;
}

/** 讀取一張表的完整欄位設定（視覺化表單欄位建構器用）：含既有設定或空白範本、是否有歷史紀錄、內建表單範本清單。 */
function getFormSchema(no) {
  need_(LV.系統管理員);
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
    name: f.name,
    hasRecords: hasRecords,
    hasCustom: !!rawCustom,
    ready: f.ready,
    schema: f.schema ? JSON.parse(JSON.stringify(f.schema)) : defaultSchema,
    builtInPresets: builtInPresets
  };
}

/** 儲存一張表的完整欄位設定 JSON 到表單清單「欄位設定」；enableReady 為 true 時同步開放填寫。 */
function saveFormSchema(o) {
  need_(LV.系統管理員);
  o = o || {};
  return withLock_(function () {
    var f = formOf_(o.no);
    var totalFields = validateSchema_(o.schema);
    var json = JSON.stringify(o.schema);
    if (json.length > CHUNK) throw new Error('bad_schema');
    var t = table_(FORMS_SHEET, FORM_EXTRA);
    t.sh.getRange(f.row, t.col['欄位設定']).setNumberFormat('@').setValue(json);
    if (o.enableReady === true) {
      t.sh.getRange(f.row, t.col['啟用填寫']).setValue('');
    }
    log_('欄位設定', f.name, o.schema.sections.length + ' 區段／' + totalFields + ' 欄位' + (o.enableReady === true ? '（開放填寫）' : ''));
    MEMO_ = {};
    return getFormSchema(o.no);
  });
}

// ---------- 範本自動解析成表單欄位設定（Word／Excel） ----------
var TPL_SYS_TAGS_ = { 機構名稱: 1, 表單名稱: 1, 期別: 1, 填寫人: 1, 填寫日期: 1, 審核人: 1, 審核日期: 1, 審核意見: 1 };
var TPL_SKIP_LABELS_ = /^(核章|簽章|簽名|主管核章|主任核章|院長|主任|副主任|單位主管|承辦人|製表|頁次|編號|表單編號)$/;
var TPL_OPT_WORDS_ = /^(符合|不符合|正常|異常|是|否|有|無|完成|未完成|合格|不合格|不適用|良|劣|良好|待改善|改善中|✓|✔|×|✕|○|△)$/;

function tplCleanLabel_(s) {
  return String(s || '').replace(/^[\s\d一二三四五六七八九十]+[、.．)\）]\s*/, '').replace(/[：:\s]+$/g, '').replace(/\s+/g, ' ').trim();
}
function tplBoxOpts_(text) {
  var s = String(text || '').trim();
  if (!/[□☐■☑○◯]/.test(s)) return null;
  var parts = s.split(/[□☐■☑○◯]/).map(function (x) { return x.replace(/[：:、,，;；()\s]+$/g, '').trim(); }).filter(function (x) { return x && x.length <= 20; });
  var uniq = parts.filter(function (x, i) { return parts.indexOf(x) === i; });
  return uniq.length >= 2 && uniq.length <= 12 ? uniq : null;
}
function tplIsBlankVal_(s) {
  var t = String(s || '').replace(/[\s_＿\-－─—.．/／年日月時分點°℃%％()（）【】\[\]]+/g, '');
  return !t || /^\{\{[^}]+\}\}$/.test(String(s || '').trim());
}
function tplMakeKey_(label, used, hintKey) {
  var base = hintKey || '';
  if (!base) {
    var l = String(label || '');
    if (/日期/.test(l)) base = 'date';
    else if (/時間|時段/.test(l)) base = 'time';
    else if (/填寫人|檢查人|巡檢人|記錄人|紀錄人|執行人/.test(l)) base = 'who';
    else if (/住民|姓名/.test(l)) base = 'name';
    else if (/床號|房號/.test(l)) base = 'bed';
    else if (/地點|場所|樓層|區域/.test(l)) base = 'place';
    else if (/總評|結果/.test(l)) base = 'result';
    else if (/改善|處理/.test(l)) base = 'fix';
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
function tplInferField_(label, sample, used, hintKey) {
  var lab = tplCleanLabel_(label);
  if (!lab || lab.length > 28 || TPL_SKIP_LABELS_.test(lab)) return null;
  var fd = { k: tplMakeKey_(lab, used, hintKey), label: lab, type: 'text' };
  var opts = tplBoxOpts_(sample);
  if (opts) {
    fd.type = /複選|多選|可多選/.test(lab) ? 'checks' : 'radio';
    fd.options = opts;
    return fd;
  }
  if (/日期/.test(lab) || /年\s*月\s*日/.test(String(sample || ''))) {
    fd.type = 'date';
    if (/^(填寫|檢查|巡檢|紀錄|記錄)?日期$/.test(lab)) { fd.auto = 'today'; fd.req = true; }
  } else if (/時間|時段/.test(lab)) {
    fd.type = 'time';
  } else if (/填寫人|檢查人|巡檢人|記錄人|紀錄人|護理師|社工|照顧服務員|負責人/.test(lab)) {
    fd.type = 'staff';
    if (/^(填寫|檢查|巡檢|紀錄|記錄)人/.test(lab)) { fd.auto = 'me'; fd.req = true; }
  } else if (/備註|說明|情形|原因|處理|改善|摘要|內容|經過|評估|建議|會議紀錄|討論事項/.test(lab)) {
    fd.type = 'textarea';
  } else if (/溫度|體溫|室溫|濕度|人數|數量|次數|金額|份數|脈搏|血壓|血糖|體重|身高|劑量/.test(lab)) {
    fd.type = 'number';
    if (/溫度|體溫|室溫/.test(lab)) fd.unit = '°C';
    else if (/濕度/.test(lab)) fd.unit = '%';
    else if (/人數/.test(lab)) { fd.unit = '人'; fd.int = true; fd.min = 0; }
    else if (/次數/.test(lab)) { fd.unit = '次'; fd.int = true; fd.min = 0; }
  }
  return fd;
}
function tplParsePlaceholders_(blocks, used) {
  var allText = [];
  blocks.forEach(function (b) {
    if (b.t === 'p') allText.push(b.text || '');
    else if (b.t === 'table') (b.rows || []).forEach(function (r) { allText.push(r.join(' ')); });
  });
  var tags = [], seenTag = {};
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
  var basic = [], clMap = {}, tbMap = {};
  tags.forEach(function (raw) {
    var box = /:框$/.test(raw);
    var clean = raw.replace(/:框$/, '');
    var parts = clean.split('.');
    if (parts.length === 1) {
      if (used[clean]) return;
      used[clean] = 1;
      var fd = { k: clean, label: clean, type: box ? 'radio' : 'text' };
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
      items: c.order.map(function (sk) { return c.items[sk]; }) });
  });
  Object.keys(tbMap).forEach(function (gk) {
    if (used[gk]) return;
    used[gk] = 1;
    var tb = tbMap[gk];
    fields.push({ k: gk, label: '明細表格', type: 'table', cols: tb.order.map(function (sk) { return tb.cols[sk]; }) });
  });
  return fields.length ? { sections: [{ title: '基本資料', fields: fields }] } : null;
}
function tplParseTable_(rows, used, secTitle) {
  var cleanRows = (rows || []).map(function (r) {
    return (r || []).map(function (c) { return String(c == null ? '' : c).replace(/\s+/g, ' ').trim(); });
  }).filter(function (r) { return r.some(function (c) { return c; }); });
  if (!cleanRows.length) return null;
  var head = cleanRows[0], colsN = head.length;
  // 1) 檢查表：表頭含「項目／內容／檢查」且有結果選項欄（符合／不符合／正常／異常…）或資料列含 □ 選項
  var itemCol = -1, optCols = [], noteCol = -1, groupCol = -1;
  head.forEach(function (h, i) {
    if (itemCol < 0 && /項目|內容|查核|檢查|檢核|事項/.test(h)) itemCol = i;
    else if (groupCol < 0 && /類別|分組|項目別|區域|設備|分類/.test(h)) groupCol = i;
    else if (TPL_OPT_WORDS_.test(h)) optCols.push({ i: i, name: h });
    else if (noteCol < 0 && /備註|說明|異常|處理|原因/.test(h)) noteCol = i;
  });
  if (itemCol >= 0 && cleanRows.length >= 2) {
    var clOpts = optCols.map(function (x) { return x.name; });
    if (clOpts.length < 2) {
      // 試著從資料列找 □ 選項（例如「結果」欄放 □正常 □異常）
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
          var isGrp = /^【.+】$/.test(t0) || /^[一二三四五六七八九十]+[、.．]/.test(t0) || (t0.length <= 4 && nextLab.length > t0.length + 1);
          if (isGrp && !TPL_SKIP_LABELS_.test(t0)) { curG = t0.replace(/^【|】$/g, ''); continue; }
        }
        if (groupCol >= 0 && row[groupCol]) curG = row[groupCol];
        var label = row[itemCol] || '';
        if (!label || TPL_SKIP_LABELS_.test(label)) continue;
        var it = { k: 'i' + (items.length + 1), label: label };
        if (curG) it.g = curG;
        items.push(it);
      }
      if (items.length) {
        var noteOn = clOpts.filter(function (o) { return /不符|異常|否|無|未|劣|待|×|✕/.test(o); })[0] || clOpts[1] || '';
        var clFd = { k: tplMakeKey_('檢查項目', used, 'items'), label: secTitle || '檢查項目', type: 'checklist', options: clOpts, req: true, items: items };
        if (noteOn) clFd.noteOn = noteOn;
        return { kind: 'section', title: secTitle || '檢查項目', fields: [clFd] };
      }
    }
  }
  // 2) 鍵值對表單格（常見 2 欄或 4 欄／6 欄「標籤｜空白或選項」）
  var kvPairs = [], kvHits = 0, totalPairs = 0;
  if (colsN === 2 || colsN === 4 || colsN === 6) {
    cleanRows.forEach(function (row) {
      for (var ci = 0; ci + 1 < row.length; ci += 2) {
        var kCell = row[ci], vCell = row[ci + 1];
        if (!kCell) continue;
        totalPairs++;
        if (kCell.length <= 22 && (tplIsBlankVal_(vCell) || !!tplBoxOpts_(vCell))) {
          kvHits++;
          kvPairs.push([kCell, vCell]);
        }
      }
    });
  }
  if (kvPairs.length >= 2 && kvHits >= totalPairs * 0.55) {
    var kvFields = [];
    kvPairs.forEach(function (p) {
      var fd = tplInferField_(p[0], p[1], used);
      if (fd) kvFields.push(fd);
    });
    if (kvFields.length) return { kind: 'fields', fields: kvFields };
  }
  // 3) 一般明細表格（表頭為 2–10 欄）
  if (colsN >= 2 && colsN <= 10) {
    var validHeads = head.filter(function (h) { return h && h.length <= 18; });
    if (validHeads.length >= 2) {
      var colUsed = {}, cols = [];
      head.forEach(function (h, idx) {
        var lb = tplCleanLabel_(h);
        if (!lb || lb.length > 18) return;
        var ck = tplMakeKey_(lb, colUsed, 'c' + (idx + 1));
        var col = { k: ck, label: lb, type: 'text' };
        if (/日期/.test(lb)) col.type = 'date';
        else if (/時間/.test(lb)) col.type = 'time';
        else if (/溫度|體溫|室溫|濕度|人數|數量|次數|金額|份數/.test(lb)) col.type = 'number';
        else if (/符合|正常|完成|打勾|確認|檢核/.test(lb)) { col.type = 'select'; col.options = ['✓', '×']; }
        cols.push(col);
      });
      if (cols.length >= 2) {
        // 檢查第一欄是否為固定列名稱（其餘欄皆空白）
        var fixedRows = [];
        for (var r2 = 1; r2 < cleanRows.length; r2++) {
          var rw = cleanRows[r2];
          if (rw[0] && rw[0].length <= 20 && rw.slice(1).every(tplIsBlankVal_)) fixedRows.push(rw[0]);
        }
        var tbFd = { k: tplMakeKey_(secTitle || '明細', used, 'tbl'), label: secTitle || '明細表格', type: 'table', cols: cols };
        if (fixedRows.length >= 2 && fixedRows.length === cleanRows.length - 1) tbFd.rows = fixedRows;
        return { kind: 'section', title: secTitle || '表單明細', fields: [tbFd] };
      }
    }
  }
  return null;
}
/** 從文件區塊（段落與表格）自動推測表單 schema；失敗或無法辨識回傳 null。 */
function parseTemplateBlocks_(blocks, formName) {
  if (!Array.isArray(blocks) || !blocks.length) return null;
  var used = {};
  // 優先保留範本裡本來就寫好的 {{欄位代碼}}
  var fromTags = tplParsePlaceholders_(blocks, {});
  if (fromTags) {
    try { validateSchema_(fromTags); return fromTags; } catch (e) {}
  }
  var basic = [], extraSecs = [], curTitle = '';
  blocks.forEach(function (b) {
    if (b.t === 'p') {
      var txt = String(b.text || '').trim();
      if (!txt || txt === formName) return;
      if (/[：:]/.test(txt)) {
        var segs = txt.split(/\s{2,}|　{2,}|\t+/).map(function (x) { return x.trim(); }).filter(Boolean);
        segs.forEach(function (seg) {
          var m = seg.match(/^([^：:]{1,22})[：:](.*)$/);
          if (!m) return;
          var lb = m[1].trim(), val = m[2].trim();
          if (!tplIsBlankVal_(val) && !tplBoxOpts_(val)) return;
          var fd = tplInferField_(lb, val, used);
          if (fd) basic.push(fd);
        });
      } else if (txt.length <= 20 && !/機構|長照|中心|社團法人/.test(txt)) {
        curTitle = txt.replace(/^[一二三四五六七八九十\d]+[、.．]\s*/, '').trim();
      }
    } else if (b.t === 'table') {
      var res = tplParseTable_(b.rows, used, curTitle);
      if (!res) return;
      if (res.kind === 'fields') basic = basic.concat(res.fields);
      else if (res.kind === 'section') extraSecs.push({ title: res.title, fields: res.fields });
      curTitle = '';
    }
  });
  var sections = [];
  if (basic.length) sections.push({ title: '基本資料', fields: basic });
  extraSecs.forEach(function (s) { if (s.fields && s.fields.length) sections.push(s); });
  if (!sections.length) return null;
  // 若完全沒偵測到日期／填寫人，補進基本資料開頭方便日常紀錄
  var allK = {};
  sections.forEach(function (s) { s.fields.forEach(function (f) { allK[f.k] = 1; }); });
  var schema = { sections: sections };
  try {
    validateSchema_(schema);
    if (JSON.stringify(schema).length > CHUNK) return null;
    return schema;
  } catch (e) {
    return null;
  }
}
function readTemplateBlocks_(fileId, mime) {
  var blocks = [];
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
      var curTbl = [];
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
function parseTemplateSchema_(fileId, mime, formName) {
  if (!fileId) return null;
  if (mime !== MimeType.GOOGLE_DOCS && mime !== MimeType.GOOGLE_SHEETS) return null;
  var blocks = readTemplateBlocks_(fileId, mime);
  return parseTemplateBlocks_(blocks, formName);
}
/** 從已上傳的 Word／Excel 範本解析出建議欄位設定（供建構器預覽確認，不直接覆寫原設定）。 */
function parseTemplateSchema(no) {
  need_(LV.系統管理員);
  var f = formOf_(no);
  if (!f.tpl) throw new Error('no_tpl');
  var mime = f.tplType === '試算表' ? MimeType.GOOGLE_SHEETS : MimeType.GOOGLE_DOCS;
  try { mime = DriveApp.getFileById(f.tpl).getMimeType() || mime; } catch (e) {}
  var schema = parseTemplateSchema_(f.tpl, mime, f.name);
  if (!schema) throw new Error('no_parse');
  return { no: f.no, name: f.name, schema: schema, count: validateSchema_(schema) };
}

/** 範本類型：文件（Google 文件，可自動填入）、試算表、PDF、圖片、其他。 */
function typeOfMime_(m) {
  m = String(m || '');
  if (m === MimeType.GOOGLE_DOCS) return '文件';
  if (m === MimeType.GOOGLE_SHEETS) return '試算表';
  if (m === 'application/pdf') return 'PDF';
  if (/^image\//.test(m)) return '圖片';
  return '其他';
}
function setTpl_(t, row, id, name, type) {
  t.sh.getRange(row, t.col['範本檔ID']).setNumberFormat('@').setValue(id || '');
  t.sh.getRange(row, t.col['範本檔名']).setNumberFormat('@').setValue(name || '');
  t.sh.getRange(row, t.col['範本類型']).setNumberFormat('@').setValue(type || '');
}
var TPL_TYPES = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': MimeType.GOOGLE_DOCS,
  'application/msword': MimeType.GOOGLE_DOCS,
  'application/vnd.oasis.opendocument.text': MimeType.GOOGLE_DOCS,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': MimeType.GOOGLE_SHEETS,
  'application/vnd.ms-excel': MimeType.GOOGLE_SHEETS,
  'application/pdf': '',
  'image/png': '', 'image/jpeg': ''
};
/** 表單設定：上傳範本檔（Word 會轉成 Google 文件，匯出時可自動填入；Excel 轉試算表；PDF、圖片原樣保存）。尚未建立填寫頁時會自動解析範本欄位並建立填寫格式。 */
function uploadTemplate(o) {
  need_(LV.系統管理員);
  o = o || {};
  var f = formOf_(o.no);
  var type = String(o.type || ''), name = String(o.name || '範本').replace(/[\\\/:*?"<>|]/g, ' ').slice(0, 120);
  if (!type) type = /\.docx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : /\.doc$/i.test(name) ? 'application/msword' : /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : /\.xls$/i.test(name) ? 'application/vnd.ms-excel' : '';
  if (!(type in TPL_TYPES)) throw new Error('bad_tpl_type');
  var bytes = Utilities.base64Decode(String(o.b64 || ''));
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error('too_big');
  var folder = settingFolder_('範本資料夾ID', '例行表單範本');
  var title = (f.item ? f.item + '_' : '') + f.name, target = TPL_TYPES[type], id, mime;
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
  var parsed = null, parsedCount = 0;
  if (!f.schema && (mime === MimeType.GOOGLE_DOCS || mime === MimeType.GOOGLE_SHEETS)) {
    try {
      parsed = parseTemplateSchema_(id, mime, f.name);
      if (parsed) parsedCount = validateSchema_(parsed);
    } catch (e) { parsed = null; }
  }
  return withLock_(function () {
    var t = table_(FORMS_SHEET, FORM_EXTRA);
    setTpl_(t, f.row, id, name, typeOfMime_(mime));
    if (parsed && parsedCount > 0) {
      t.sh.getRange(f.row, t.col['欄位設定']).setNumberFormat('@').setValue(JSON.stringify(parsed));
      t.sh.getRange(f.row, t.col['啟用填寫']).setValue('');
    }
    if (typeof CAPTURE_ !== 'undefined' && CAPTURE_) CAPTURE_.grid[FORMS_SHEET] = 1;
    log_('上傳範本', f.name, name + (parsedCount ? '（自動對應 ' + parsedCount + ' 欄位）' : ''));
    MEMO_ = {};
    return listFormConfig();
  });
}
