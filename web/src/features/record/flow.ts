import type { Mark, RecordHistoryItem } from '@/api/types'
import type { IcName } from '@/components/ui/kit'
import { fullDay } from '@/lib/format'
import {
  badOptionOf,
  isEmptyVal,
  isFieldShown,
  itemLabel,
  posId,
  tableRows,
  type FieldDef,
  type FormSchema,
  type RecordData,
} from '@/schemas/formSchema'

/** 送審、退回、修改、核可的過程：動作名稱照後端的「歷程」，畫面用白話。 */
const WHAT: Record<string, [IcName, string, string?]> = {
  送審: ['up', '送出審核'],
  代修: ['pen', '代為修改'],
  代修並送審: ['up', '代為修改並送審'],
  退回: ['undo', '退回，請修改', 'bad'],
  複核退回: ['undo', '複核退回，請修改', 'bad'],
  核可: ['ok', '核可', 'ok'],
  代審核可: ['ok', '代審核可', 'ok'],
  '審核（待複核）': ['ok', '審核通過，等待複核', 'ok'],
  '代審（待複核）': ['ok', '代審通過，等待複核', 'ok'],
  複核核可: ['ok', '複核通過', 'ok'],
  留言: ['chat', '留言'],
}
export const whatOf = (act = ''): [IcName, string, string?] => WHAT[act] || ['clock', act]

const isSend = (h: RecordHistoryItem) => !!h.act?.endsWith('送審')
const isBack = (h: RecordHistoryItem) => !!h.act?.endsWith('退回')
const isPass = (h: RecordHistoryItem) => /核可$|待複核）$/.test(h.act || '')

export const lastSend = (hist: RecordHistoryItem[]) => [...hist].reverse().find(isSend)
export const sendTimes = (hist: RecordHistoryItem[] = []) => hist.filter(isSend).length
/** 第幾次送審；第一次不用說「重新」 */
export const isResend = (hist: RecordHistoryItem[], h: RecordHistoryItem) =>
  h.act === '送審' && hist.indexOf(h) > hist.findIndex(isSend)
/** 退回後還沒重新送審：回傳那一次退回。後端存草稿後狀態會變「草稿」，所以看歷程不看狀態 */
export function pendingBack(hist: RecordHistoryItem[]): RecordHistoryItem | undefined {
  const last = [...hist].reverse().find((h) => isSend(h) || isBack(h) || isPass(h))
  return last && isBack(last) ? last : undefined
}

export const posOf = (m: Mark) => posId(m.k, m.item ?? m.row)

const allFields = (schema: FormSchema) => schema.sections.flatMap((s) => s.fields)

function spot(schema: FormSchema, pos: string): [FieldDef?, string?] {
  const i = pos.indexOf(':')
  const k = i < 0 ? pos : pos.slice(0, i)
  return [allFields(schema).find((f) => f.k === k), i < 0 ? undefined : pos.slice(i + 1)]
}

/** 畫面上的代號換回後端存的格式 */
export function markOf(schema: FormSchema, pos: string, text: string): Mark {
  const [fd, sub] = spot(schema, pos)
  if (!fd || sub == null) return { k: fd?.k || pos, text }
  if (fd.type === 'checklist') return { k: fd.k, item: sub, text }
  return { k: fd.k, row: fd.rows?.length ? Number(sub) : sub, text }
}

export function labelAt(schema: FormSchema, pos: string, data: RecordData = {}): string {
  const [fd, sub] = spot(schema, pos)
  if (!fd) return '這張表'
  if (sub == null) return fd.label
  if (fd.type === 'checklist') {
    const it = fd.items?.find((x) => x.k === sub)
    return it ? itemLabel(fd, it) : fd.label
  }
  const row = tableRows(fd, data[fd.k]).find((r) => r.id === sub)
  return fd.rows?.length ? fd.rows[Number(sub)] || fd.label : `${fd.label}${row?.name || '的一筆'}`
}

/** 改了別的答案之後，那一格可能已經不用填了 */
export function isGone(schema: FormSchema, pos: string, data: RecordData): boolean {
  const [fd, sub] = spot(schema, pos)
  if (!fd || !isFieldShown(fd, data)) return true
  return fd.type === 'table' && !fd.rows?.length && sub != null && !tableRows(fd, data[fd.k]).some((r) => r.id === sub)
}

/** 任何一格的內容換成一行字 */
export function valueText(v: unknown, fd?: { type?: string; unit?: string }): string {
  if (isEmptyVal(v)) return '沒有填'
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === 'object' ? String((x as { name?: string }).name ?? '') : String(x))).join('、')
  if (fd?.type === 'date') return fullDay(String(v))
  return String(v) + (fd?.unit ? ` ${fd.unit}` : '')
}

export interface Diff {
  pos?: string
  label: string
  from: string
  to: string
}

/** 逐格比對兩份內容。可加列的表格用 _id 對列，刪掉的列也會列出來 */
export function diffData(schema: FormSchema, a: RecordData, b: RecordData): Diff[] {
  const out: Diff[] = []
  const add = (pos: string, label: string, from: string, to: string) => {
    if (from !== to) out.push({ pos, label, from, to })
  }
  allFields(schema).forEach((fd) => {
    if (fd.type === 'note') return
    const p = a[fd.k]
    const q = b[fd.k]
    if (fd.type === 'checklist') {
      const text = (x?: { v?: string; note?: string }) =>
        x?.v ? x.v + (x.note && x.v === badOptionOf(fd) ? `，${x.note}` : '') : '沒有填'
      const pm = (p || {}) as Record<string, { v?: string; note?: string }>
      const qm = (q || {}) as typeof pm
      fd.items?.forEach((it) => add(posId(fd.k, it.k), itemLabel(fd, it), text(pm[it.k]), text(qm[it.k])))
    } else if (fd.type === 'table') {
      const old = tableRows(fd, p)
      const now = tableRows(fd, q)
      const cells = (id: string, name: string, x: Record<string, unknown> = {}, y: Record<string, unknown> = {}) =>
        fd.cols?.forEach((c) => add(posId(fd.k, id), `${name}，${c.label}`, valueText(x[c.k], c), valueText(y[c.k], c)))
      now.forEach((r) => cells(r.id, r.name, old.find((o) => o.id === r.id)?.row, r.row))
      old
        .filter((o) => !now.some((r) => r.id === o.id))
        .forEach((o) => out.push({ label: `${fd.label}${o.name}`, from: '有這一筆', to: '刪掉了' }))
    } else add(fd.k, fd.label, valueText(p, fd), valueText(q, fd))
  })
  return out
}

/** 歷程裡存的是「項目：「原本」→「改成」」的文字，拆開來顯示；拆不開就原樣 */
export function parseDiff(s: string): Diff | string {
  const m = /^(.*?)：「([\s\S]*)」→「([\s\S]*)」$/.exec(s)
  const word = (v: string) => (v === '（空）' || !v ? '沒有填' : v)
  return m ? { label: m[1], from: word(m[2]), to: word(m[3]) } : s
}

/** 舊紀錄沒有歷程時，用紀錄上的欄位補出最基本的過程 */
export function historyOf(rec: {
  status?: string
  byName?: string
  submitted?: string
  reviewer?: string
  reviewed?: string
  checker?: string
  checked?: string
  comment?: string
  history?: RecordHistoryItem[]
}): RecordHistoryItem[] {
  if (Array.isArray(rec.history) && rec.history.length) return rec.history
  const out: RecordHistoryItem[] = []
  if (rec.submitted) out.push({ at: rec.submitted, by: rec.byName, act: '送審' })
  if (rec.reviewer && rec.reviewed) {
    const act = rec.status === '退回' ? '退回' : rec.status === '待複核' || rec.checker ? '審核（待複核）' : '核可'
    out.push({ at: rec.reviewed, by: rec.reviewer, act, msg: rec.comment })
  }
  if (rec.checker && rec.checked) out.push({ at: rec.checked, by: rec.checker, act: '複核核可' })
  return out
}
