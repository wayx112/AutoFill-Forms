/** 日期、期別換成白話。後端給的格式見 apps-script/Periods.ts 的 periodOf_。 */

const thisYear = () => new Date().getFullYear()
const ymd = (y: string | number, m: string, d: string) =>
  `${Number(y) === thisYear() ? '' : `${y} 年 `}${Number(m)} 月 ${Number(d)} 日`

/** 2026-12-22 → 12 月 22 日（不是今年才加年份） */
export function dayText(v?: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(v || '').slice(0, 10))
  return m ? ymd(m[1], m[2], m[3]) : String(v || '')
}

/** 內容裡的日期一律帶年份，避免看錯年 */
export function fullDay(v: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v)
  return m ? `${m[1]} 年 ${Number(m[2])} 月 ${Number(m[3])} 日` : v
}

/** 2026-12-22 09:15:03 → 12 月 22 日 09:15（full 連年份和秒都寫） */
export function stampText(v?: string, full = false): string {
  const s = String(v || '')
  const t = /[ T](\d\d:\d\d)(:\d\d)?/.exec(s)
  const time = t ? ` ${t[1]}${(full && t[2]) || ''}` : ''
  return `${full ? fullDay(s.slice(0, 10)) : dayText(s)}${time}`
}

export function weekdayText(v: string): string {
  const d = new Date(`${v}T00:00:00`)
  return Number.isNaN(d.getTime()) ? '' : `星期${'日一二三四五六'[d.getDay()]}`
}

/** 期別標籤：2026-12 → 12 月份、2026-H2 → 下半年、2026-Q4 → 第 4 季、2026-W51 → 第 51 週 */
export function periodText(v?: string): string {
  const s = String(v || '')
  const y = s.slice(0, 4)
  const pre = Number(y) === thisYear() ? '' : `${y} 年 `
  let m
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return dayText(s)
  if ((m = /^\d{4}-(\d\d)$/.exec(s))) return `${pre}${Number(m[1])} 月份`
  if ((m = /^\d{4}-(\d\d)~(\d\d)$/.exec(s))) return `${pre}${Number(m[1])} 到 ${Number(m[2])} 月`
  if ((m = /^\d{4}-Q(\d)$/.exec(s))) return `${pre}第 ${m[1]} 季`
  if ((m = /^\d{4}-H(\d)$/.exec(s))) return `${pre}${m[1] === '1' ? '上' : '下'}半年`
  if ((m = /^\d{4}-W(\d\d)$/.exec(s))) return `${pre}第 ${Number(m[1])} 週`
  if ((m = /^\d{4}-W(\d\d)~W(\d\d)$/.exec(s))) return `${pre}第 ${Number(m[1])} 到 ${Number(m[2])} 週`
  if (/^\d{4}$/.test(s)) return `${s} 年`
  if ((m = /^(\d{4})~(\d{4})$/.exec(s))) return `${m[1]} 到 ${m[2]} 年`
  return s
}

/** 操作紀錄的對象：「表單名稱 2026-12」→［表單名稱, 12 月份］ */
export function splitTarget(raw: string): [string, string] {
  const m = /^(.+) (\d{4}(?:-\S+)?)$/.exec(raw || '')
  return m ? [m[1], periodText(m[2])] : [raw || '', '']
}

export function nowHM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 名字太多時只列兩位 */
export const names = (list: string[], none = '') =>
  !list.length ? none : list.length > 3 ? `${list.slice(0, 2).join('、')} 等 ${list.length} 人` : list.join('、')
