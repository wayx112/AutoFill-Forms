import type { Mark, RecordHistoryItem } from '@/api/types'
import type { IcName } from '@/components/ui/kit'
import { fullDay } from '@/lib/format'
import {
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
  確認: ['ok', '確認完成', 'ok'],
  留言: ['chat', '留言'],
  還原: ['undo', '還原'],
}
export const whatOf = (act = ''): [IcName, string, string?] => WHAT[act] || ['clock', act]

const isSend = (h: RecordHistoryItem) => !!h.act?.endsWith('送審')
const isBack = (h: RecordHistoryItem) => !!h.act?.endsWith('退回')
const isPass = (h: RecordHistoryItem) => /核可$|待複核）$/.test(h.act || '')

/** 送審、退回、核可裡還算數的：被還原的拿掉，還原又改回來的再放回去 */
function standing(hist: RecordHistoryItem[]): RecordHistoryItem[] {
  const on: RecordHistoryItem[] = []
  const off: RecordHistoryItem[] = []
  const gives = (h: RecordHistoryItem) => (isSend(h) ? /送審|核可/ : isBack(h) ? /退回/ : /核可|待複核/)
  for (const h of hist) {
    if (isSend(h) || isBack(h) || isPass(h)) {
      on.push(h)
      off.length = 0
    } else if (h.act === '還原') {
      const to = (h.diffs || []).map(parseDiff).find((d) => typeof d !== 'string' && d.label === '狀態') as Diff | undefined
      if (!to) continue
      const last = off[off.length - 1]
      if (last && gives(last).test(to.to)) on.push(off.pop()!)
      else if (on.length) off.push(on.pop()!)
    }
  }
  return on
}

export const lastSend = (hist: RecordHistoryItem[]) => standing(hist).reverse().find(isSend)
export const sendTimes = (hist: RecordHistoryItem[] = []) => hist.filter(isSend).length
/** 第幾次送審；第一次不用說「重新」 */
export const isResend = (hist: RecordHistoryItem[], h: RecordHistoryItem) =>
  h.act === '送審' && hist.indexOf(h) > hist.findIndex(isSend)
/** 退回後還沒重新送審：回傳那一次退回。後端存草稿後狀態會變「草稿」，所以看歷程不看狀態 */
export function pendingBack(hist: RecordHistoryItem[]): RecordHistoryItem | undefined {
  const last = standing(hist).pop()
  return last && isBack(last) ? last : undefined
}

/** 常用的退回原因：點一下加進整體說明，再點一下拿掉。自己打的字不動 */
export const WHYS = ['有漏填', '日期或時間不對', '數字要再確認', '請補說明', '請補照片或附件']
const parts = (why: string) => why.split('、').map((x) => x.trim())
export const hasWhy = (why: string, w: string) => parts(why).includes(w)
export const flipWhy = (why: string, w: string) =>
  hasWhy(why, w)
    ? parts(why).filter((x) => x !== w).join('、')
    : [why.trim(), w].filter(Boolean).join('、')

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

/** 那個欄位、項目或那一列還在不在：表單改過、或那一列被刪掉就不在了 */
function exists(schema: FormSchema, pos: string, data: RecordData): boolean {
  const [fd, sub] = spot(schema, pos)
  if (!fd || sub == null) return !!fd
  if (fd.type === 'checklist') return !!fd.items?.some((x) => x.k === sub)
  return tableRows(fd, data[fd.k]).some((r) => r.id === sub)
}

/** 不在了，或改了別的答案之後那一格已經不用填 */
export function isGone(schema: FormSchema, pos: string, data: RecordData): boolean {
  return !exists(schema, pos, data) || !isFieldShown(spot(schema, pos)[0]!, data)
}

/** 標記的名稱：那一格不在了就用退回當時的名稱 */
export function markLabel(schema: FormSchema, m: Mark, data: RecordData): string {
  const pos = posOf(m)
  return (!exists(schema, pos, data) && m.label) || labelAt(schema, pos, data)
}

const ROW_ID = /^[A-Za-z][\w-]{0,39}$/
/** 可加列的表格：替沒有代號的列補上，存檔後才認得出是同一列。沒有要補的就回傳原本那一份 */
export function withRowIds(schema: FormSchema, data: RecordData): RecordData {
  let out = data
  allFields(schema).forEach((fd) => {
    const v = data[fd.k]
    if (fd.type !== 'table' || fd.rows?.length || !Array.isArray(v)) return
    const used = new Set<string>()
    const rows = (v as Record<string, unknown>[]).map((row) => {
      let id = String(row?._id ?? '')
      const ok = ROW_ID.test(id) && !used.has(id)
      if (!ok) id = `r${Math.random().toString(36).slice(2, 12)}`
      used.add(id)
      return ok ? row : { ...row, _id: id }
    })
    if (rows.some((row, i) => row !== v[i])) out = { ...out, [fd.k]: rows }
  })
  return out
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
  /** 要特別提醒的一句話 */
  note?: string
}

/** 附件換成同名的另一個檔案也算改過，所以比代號或網址 */
const fileKeys = (v: unknown) =>
  (Array.isArray(v) ? (v as { id?: string; url?: string; name?: string }[]) : [])
    .map((x) => x?.id || x?.url || x?.name)
    .join('\n')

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
        [x?.v || '沒有填', x?.note].filter(Boolean).join('，')
      const pm = (p || {}) as Record<string, { v?: string; note?: string }>
      const qm = (q || {}) as typeof pm
      fd.items?.forEach((it) => add(posId(fd.k, it.k), itemLabel(fd, it), text(pm[it.k]), text(qm[it.k])))
    } else if (fd.type === 'table') {
      const old = tableRows(fd, p)
      const now = tableRows(fd, q)
      const fixed = !!fd.rows?.length
      const seen = new Set<unknown>()
      const cells = (id: string, name: string, x: Record<string, unknown> = {}, y: Record<string, unknown> = {}) =>
        fd.cols?.forEach((c) => add(posId(fd.k, id), `${name}，${c.label}`, valueText(x[c.k], c), valueText(y[c.k], c)))
      now.forEach((r, i) => {
        // 舊紀錄的列還沒有代號，只能照順序對
        const was = old.find((o) => o.id === r.id) || (old[i] && !old[i].row._id ? old[i] : undefined)
        seen.add(was)
        cells(r.id, fixed ? r.name : fd.label + r.name, was?.row, r.row)
      })
      old
        .filter((o) => !seen.has(o))
        .forEach((o) => out.push({ label: `${fd.label}${o.name}`, from: '有這一筆', to: '刪掉了' }))
    } else if (fd.type === 'files') {
      const [from, to] = [valueText(p, fd), valueText(q, fd)]
      if (fileKeys(p) !== fileKeys(q)) out.push({ pos: fd.k, label: fd.label, from, to: from === to ? `${to}（換過檔案）` : to })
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

/** 改了幾處。後端最多列 40 項，超過時最後一項是「另外還有 N 處」 */
export function diffCount(list: (Diff | string)[]): number {
  const last = list[list.length - 1]
  const more = typeof last === 'string' ? /^另外還有 (\d+) 處$/.exec(last) : null
  return more ? list.length - 1 + Number(more[1]) : list.length
}

/** 最後一次送審之後，審核的人有沒有代為修改過 */
export function fixedAfterSend(hist: RecordHistoryItem[]): boolean {
  const at = hist.map(isSend).lastIndexOf(true)
  return at >= 0 && hist.slice(at + 1).some((h) => h.act === '代修')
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
