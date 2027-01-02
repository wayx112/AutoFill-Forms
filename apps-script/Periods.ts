/**
 * 期別計算：依表單週期算出某一天屬於哪一期、該期的起訖與應完成日。
 * 只用純 JavaScript（不呼叫任何 Google 服務），所以可以在 node 上測試（tests/periods.test.ts）。
 * 日期一律用 'yyyy-MM-dd' 字串傳遞，時區由 appsscript.json 的 Asia/Taipei 決定。
 */
var CYCLE_DEF: Dict<{ kind: CycleKind; n: number }> = {
  '每日': { kind: 'day', n: 1 },
  '每週': { kind: 'week', n: 1 },
  '每兩週': { kind: 'week', n: 2 },
  '每月': { kind: 'month', n: 1 },
  '每二月': { kind: 'month', n: 2 },
  '每兩月': { kind: 'month', n: 2 },
  '每季': { kind: 'month', n: 3 },
  '每半年': { kind: 'month', n: 6 },
  '每年': { kind: 'month', n: 12 },
  '每二年': { kind: 'month', n: 24 },
  '每兩年': { kind: 'month', n: 24 },
  '每三年': { kind: 'month', n: 36 }
};
/** 事件型：不自動產生，由同仁按「新增一筆」。 */
var EVENT_CYCLES = ['發生時', '新入住', '退住時', '有需求', '每次'];

function isFixedCycle_(c: string) { return Object.prototype.hasOwnProperty.call(CYCLE_DEF, String(c || '').trim()); }
function isEventCycle_(c: string) { return EVENT_CYCLES.indexOf(String(c || '').trim()) >= 0; }

function pad2_(n: number) { return (n < 10 ? '0' : '') + n; }
function ymd_(d: Date) { return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate()); }
function parseYmd_(s: any) {
  if (s instanceof Date) return new Date(s.getFullYear(), s.getMonth(), s.getDate());
  var m = String(s || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) throw new Error('bad_date');
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function addDays_(d: Date, n: number) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function daysBetween_(a: string, b: string) { return Math.round(((parseYmd_(b) as any) - (parseYmd_(a) as any)) / 864e5); }

/** ISO 週：回傳 {year, week, monday}。 */
function isoWeek_(d: Date) {
  var day = (d.getDay() + 6) % 7;                    // 週一=0
  var monday = addDays_(d, -day);
  var thu = addDays_(monday, 3);
  var y = thu.getFullYear();
  var jan4 = new Date(y, 0, 4);
  var w1 = addDays_(jan4, -((jan4.getDay() + 6) % 7));
  return { year: y, week: 1 + Math.round(((monday as any) - (w1 as any)) / (7 * 864e5)), monday: monday };
}

/**
 * 某天所在的期別。
 * @return {{cycle:string, label:string, start:string, end:string, due:string}}
 */
function periodOf_(cycle: string, date: string | Date) {
  cycle = String(cycle || '').trim();
  var def = CYCLE_DEF[cycle];
  if (!def) throw new Error('bad_cycle');
  var d = parseYmd_(date), start, end, label;
  if (def.kind === 'day') {
    start = end = d;
    label = ymd_(d);
    return { cycle: cycle, label: label, start: ymd_(d), end: ymd_(d), due: ymd_(d) };
  }
  if (def.kind === 'week') {
    var w = isoWeek_(d);
    if (def.n === 1) {
      start = w.monday;
      label = w.year + '-W' + pad2_(w.week);
    } else {
      // 雙週：以 2024-01-01（週一）為起點，每 14 天一期
      var anchor = new Date(2024, 0, 1);
      var idx = Math.floor(Math.round(((w.monday as any) - (anchor as any)) / 864e5) / 14);
      start = addDays_(anchor, idx * 14);
      var a = isoWeek_(start), b = isoWeek_(addDays_(start, 7));
      label = a.year + '-W' + pad2_(a.week) + '~W' + pad2_(b.week);
    }
    end = addDays_(start, def.n * 7 - 1);
    return { cycle: cycle, label: label, start: ymd_(start), end: ymd_(end), due: ymd_(addDays_(end, -2)) }; // 最後一週的週五
  }
  // month 類：以「年*12+月」切塊，所以季＝1/4/7/10 月起，半年＝1/7 月起，二年＝偶數年起
  var mi = d.getFullYear() * 12 + d.getMonth();
  var s = Math.floor(mi / def.n) * def.n;
  start = new Date(Math.floor(s / 12), s % 12, 1);
  end = new Date(Math.floor((s + def.n) / 12), (s + def.n) % 12, 0);
  var y = start.getFullYear(), m = start.getMonth() + 1;
  if (def.n === 1) label = y + '-' + pad2_(m);
  else if (def.n === 2) label = y + '-' + pad2_(m) + '~' + pad2_(m + 1);
  else if (def.n === 3) label = y + '-Q' + ((m - 1) / 3 + 1);
  else if (def.n === 6) label = y + '-H' + (m === 1 ? 1 : 2);
  else if (def.n === 12) label = String(y);
  else label = y + '~' + end.getFullYear();
  return { cycle: cycle, label: label, start: ymd_(start), end: ymd_(end), due: ymd_(end) };
}

/** 從 from 到 to（含）之間所有期別，新的在前。最多 max 期。 */
function periodsBetween_(cycle: string, from: string | Date, to: string | Date, max: number) {
  max = max || 400;
  var out = [], p = periodOf_(cycle, to), f = ymd_(parseYmd_(from));
  while (out.length < max && p.end >= f) {
    out.push(p);
    p = periodOf_(cycle, addDays_(parseYmd_(p.start), -1));
  }
  return out;
}

/** 日曆重複規則（RFC 5545 RRULE）與第一次的日期：事件排在每期的應完成日。 */
function rruleOf_(cycle: string, today: string) {
  var def = CYCLE_DEF[String(cycle || '').trim()];
  if (!def) return null;
  var p = periodOf_(cycle, today);
  if (def.kind === 'day') return { first: p.due, rule: 'RRULE:FREQ=DAILY' };
  if (def.kind === 'week') return { first: p.due, rule: 'RRULE:FREQ=WEEKLY;' + (def.n > 1 ? 'INTERVAL=' + def.n + ';' : '') + 'BYDAY=FR' };
  if (def.n % 12 === 0) {
    return { first: p.due, rule: 'RRULE:FREQ=YEARLY;' + (def.n > 12 ? 'INTERVAL=' + (def.n / 12) + ';' : '') + 'BYMONTH=12;BYMONTHDAY=31' };
  }
  return { first: p.due, rule: 'RRULE:FREQ=MONTHLY;' + (def.n > 1 ? 'INTERVAL=' + def.n + ';' : '') + 'BYMONTHDAY=-1' };
}

if (typeof module !== 'undefined') module.exports = { periodOf_: periodOf_, periodsBetween_: periodsBetween_, rruleOf_: rruleOf_, isoWeek_: isoWeek_, isFixedCycle_: isFixedCycle_, isEventCycle_: isEventCycle_, ymd_: ymd_, daysBetween_: daysBetween_ };
