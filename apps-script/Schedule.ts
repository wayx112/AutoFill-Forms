/**
 * 每張表單自己的排程設定（獨立模組，未設定時完全沿用 Periods.ts 預設週期規則）。
 *
 * 「表單清單」新增四欄（加入 FORM_EXTRA）：
 *   最初填寫日期  起算日（YYYY-MM-DD，例如 2027-01-15）
 *   排程間隔      數字＋單位（天／週／月／年，例如 2月、14天、1週、1年）
 *   每月幾號      1–31（每月／多月表用，例如 15）
 *   每年月日      M/D 或 MM-DD（每年／多年表用，例如 3/31）
 */
var RRULE_DOW_ = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
var UNIT_LABEL_: Dict<string> = { day: '天', week: '週', month: '月', year: '年' };

function clampDay_(y: number, m1: number, d: number) {
  var last = new Date(y, m1, 0).getDate();
  return new Date(y, m1 - 1, Math.min(Math.max(1, d), last));
}

function parseInterval_(s: string) {
  var m = String(s || '').trim().match(/^(\d+)\s*(天|日|週|周|個月|月|年)$/);
  if (!m) return null;
  var n = Math.max(1, Math.min(365, Number(m[1])));
  var u = m[2];
  var unit = /天|日/.test(u) ? 'day' : /週|周/.test(u) ? 'week' : /月/.test(u) ? 'month' : 'year';
  return { n: n, unit: unit };
}

function parseMonthDay_(s: string) {
  var m = String(s || '').trim().match(/^(\d{1,2})\s*[\/\-月]\s*(\d{1,2})日?$/);
  if (!m) return null;
  var mo = Number(m[1]), da = Number(m[2]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  return { m: mo, d: da };
}

function normalizeSchedInput_(o: Input) {
  o = o || {};
  var start = String(o.start || '').trim().slice(0, 10);
  if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('bad_setting');
  var ivRaw = String(o.interval || '').trim();
  var iv = ivRaw ? parseInterval_(ivRaw) : null;
  if (ivRaw && !iv) throw new Error('bad_setting');
  var domRaw = String(o.dom == null ? '' : o.dom).trim();
  var dom = domRaw ? Number(domRaw) : 0;
  if (domRaw && (!Number.isInteger(dom) || dom < 1 || dom > 31)) throw new Error('bad_setting');
  var mdRaw = String(o.md || '').trim();
  var md = mdRaw ? parseMonthDay_(mdRaw) : null;
  if (mdRaw && !md) throw new Error('bad_setting');
  return {
    start: start,
    interval: iv ? (iv.n + UNIT_LABEL_[iv.unit]) : '',
    dom: dom ? String(dom) : '',
    md: md ? (md.m + '/' + md.d) : ''
  };
}

function parseSchedule_(f: Pick<Form, 'sched' | 'cycles'>, cycle?: string) {
  var sc = f && f.sched;
  if (!sc) return null;
  var start = /^\d{4}-\d{2}-\d{2}$/.test(sc.start || '') ? sc.start : '';
  var iv = parseInterval_(sc.interval);
  var dom = Number(sc.dom) || 0;
  if (dom < 1 || dom > 31) dom = 0;
  var md = parseMonthDay_(sc.md);
  if (!start && !iv && !dom && !md) return null;

  var unit = iv ? iv.unit : (md ? 'year' : dom ? 'month' : '');
  var n = iv ? iv.n : 1;
  if (!unit) {
    var def = CYCLE_DEF[String(cycle || (f.cycles && f.cycles[0]) || '').trim()];
    if (def) {
      if (def.kind === 'month' && def.n % 12 === 0) { unit = 'year'; n = def.n / 12; }
      else { unit = def.kind; n = def.n; }
    } else {
      unit = 'month'; n = 1;
    }
  }
  return { start: start, n: n, unit: unit, dom: dom, md: md };
}

function hasCustomSchedule_(f: Form, cycle: string) {
  return !!parseSchedule_(f, cycle);
}

/** 白話說明，例如「每 2 月，15 號（2027-01-15 起）」。 */
function scheduleSummary_(sc: Sched) {
  if (!sc) return '';
  var p = parseSchedule_({ sched: sc, cycles: [] });
  if (!p) return '';
  var parts = [];
  if (sc.interval || sc.dom || sc.md) {
    parts.push(p.n === 1 ? ('每' + UNIT_LABEL_[p.unit]) : ('每 ' + p.n + ' ' + UNIT_LABEL_[p.unit]));
  }
  if (p.unit === 'month' && p.dom) parts.push(p.dom + ' 號');
  if (p.unit === 'year' && p.md) parts.push(p.md.m + '/' + p.md.d);
  var text = parts.join('，');
  if (p.start) text += (text ? '（' : '') + p.start + ' 起' + (text ? '）' : '');
  return text;
}

/** 依自訂排程產生第 k 期（k >= 0）的應完成日 Date。 */
function schedDueAt_(p: SchedParts, anchor: Date, k: number) {
  if (p.unit === 'day') return addDays_(anchor, k * p.n);
  if (p.unit === 'week') return addDays_(anchor, k * p.n * 7);
  if (p.unit === 'month') {
    var mi = anchor.getFullYear() * 12 + anchor.getMonth() + k * p.n;
    var y = Math.floor(mi / 12), m1 = (mi % 12) + 1;
    return clampDay_(y, m1, p.dom || anchor.getDate());
  }
  var yy = anchor.getFullYear() + k * p.n;
  var mm = p.md ? p.md.m : (anchor.getMonth() + 1);
  var dd = p.md ? p.md.d : anchor.getDate();
  return clampDay_(yy, mm, dd);
}

function schedLabel_(p: SchedParts, dueDate: Date) {
  var s = ymd_(dueDate);
  if (p.unit === 'month' && p.n === 1) return s.slice(0, 7);
  if (p.unit === 'year' && p.n === 1) return s.slice(0, 4);
  return s;
}

function schedAnchor_(p: SchedParts, fallbackYmd: string) {
  var base = parseYmd_(p.start || fallbackYmd || today_());
  if (p.unit === 'month' && p.dom) {
    var d0 = clampDay_(base.getFullYear(), base.getMonth() + 1, p.dom);
    if (p.start && d0 < base) d0 = clampDay_(base.getFullYear(), base.getMonth() + 1 + p.n, p.dom);
    return d0;
  }
  if (p.unit === 'year' && p.md) {
    var d1 = clampDay_(base.getFullYear(), p.md.m, p.md.d);
    if (p.start && d1 < base) d1 = clampDay_(base.getFullYear() + p.n, p.md.m, p.md.d);
    return d1;
  }
  return base;
}

/** 產生 [from, to] 期間的自訂排程期別（新的在前，最多 max 期）。無自訂時沿用 periodsBetween_。 */
function schedulePeriodsBetween_(f: Form, cycle: string, from: string | Date, to: string | Date, max: number) {
  var p = parseSchedule_(f, cycle);
  if (!p) return periodsBetween_(cycle, from, to, max);
  max = max || 400;
  var fromStr = ymd_(parseYmd_(from)), toStr = ymd_(parseYmd_(to));
  var effFrom = p.start && p.start > fromStr ? p.start : fromStr;
  var anchor = schedAnchor_(p, effFrom);

  // 若 anchor 在 effFrom 之後且沒有設 start，往回推到 effFrom 附近
  var k = 0;
  if (!p.start) {
    while (ymd_(schedDueAt_(p, anchor, k - 1)) >= effFrom && k > -2000) k--;
  }
  var list = [], prevDue = null, guard = 0;
  while (guard++ < 3000) {
    var d = schedDueAt_(p, anchor, k);
    var ds = ymd_(d);
    var startStr = prevDue ? ymd_(addDays_(prevDue, 1)) : (p.start && p.start < ds ? p.start : ds);
    if (ds >= effFrom) {
      list.push({ cycle: cycle, label: schedLabel_(p, d), start: startStr, end: ds, due: ds });
    }
    prevDue = d;
    k++;
    // 超過 to 後停止（保留包含 to 的當期）
    if (ds >= toStr) break;
  }
  list.reverse();
  return list.slice(0, max);
}

function schedulePeriodOf_(f: Form, cycle: string, date: string | Date) {
  var p = parseSchedule_(f, cycle);
  if (!p) return periodOf_(cycle, date);
  var ds = ymd_(parseYmd_(date));
  var ps = schedulePeriodsBetween_(f, cycle, p.start || ds, ds, 10);
  if (ps.length) return ps[0];
  var anchor = schedAnchor_(p, ds);
  var due = ymd_(anchor);
  return { cycle: cycle, label: schedLabel_(p, anchor), start: due, end: due, due: due };
}

function schedulePeriodByLabel_(f: Form, cycle: string, label: string) {
  var p = parseSchedule_(f, cycle);
  if (!p) return periodByLabel_(cycle, label);
  var from = p.start || ymd_(addDays_(parseYmd_(today_()), -1100));
  var to = ymd_(addDays_(parseYmd_(today_()), 730));
  var ps = schedulePeriodsBetween_(f, cycle, from, to, 1500);
  var hit = ps.filter(function (x) { return x.label === label; })[0];
  if (!hit) throw new Error('bad_period');
  return hit;
}

/** 依自訂排程產生 Google 日曆 RRULE 與第一次事件日期。無自訂時沿用 rruleOf_。 */
function scheduleRruleOf_(f: Form, cycle: string, today: string) {
  var p = parseSchedule_(f, cycle);
  if (!p) return rruleOf_(cycle, today);
  var anchor = schedAnchor_(p, today);
  var first = ymd_(anchor);
  var iv = p.n > 1 ? ';INTERVAL=' + p.n : '';
  var rule;
  if (p.unit === 'day') {
    rule = 'RRULE:FREQ=DAILY' + iv;
  } else if (p.unit === 'week') {
    rule = 'RRULE:FREQ=WEEKLY' + iv + ';BYDAY=' + RRULE_DOW_[anchor.getDay()];
  } else if (p.unit === 'month') {
    var dom = p.dom || anchor.getDate();
    rule = 'RRULE:FREQ=MONTHLY' + iv + ';BYMONTHDAY=' + dom;
  } else {
    var mo = p.md ? p.md.m : (anchor.getMonth() + 1);
    var da = p.md ? p.md.d : anchor.getDate();
    rule = 'RRULE:FREQ=YEARLY' + iv + ';BYMONTH=' + mo + ';BYMONTHDAY=' + da;
  }
  return { first: first, rule: rule };
}
