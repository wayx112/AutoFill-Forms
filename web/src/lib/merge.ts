/*
 * 兩個人改到同一份：base 是我打開時的內容，mine 是我現在的，theirs 是後端最新的。
 * 我沒動過的用最新的，我改過的留著；兩邊都改了同一格，以我的為準。
 */
type Obj = Record<string, unknown>

const none = (v: unknown) => v == null || v === ''
export const same = (a: unknown, b: unknown) => (none(a) && none(b)) || JSON.stringify(a) === JSON.stringify(b)
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const isRows = (v: unknown): v is Obj[] => Array.isArray(v) && v.every(isObj)
/** 表格的列認 _id，附件認 id */
const idOf = (r: Obj) => r._id ?? r.id
const bare = ({ _id: _, ...r }: Obj) => r

function mergeObj(base: Obj, mine: Obj, theirs: Obj): Obj {
  const out = { ...theirs }
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const v = merge(base[k], mine[k], theirs[k])
    if (v === undefined) delete out[k]
    else out[k] = v
  }
  return out
}

function mergeRows(base: Obj[], mine: Obj[], theirs: Obj[]): Obj[] {
  // 舊紀錄的列沒有代號，存檔時才補，兩邊補的不一樣：列數沒變就照順序對
  if (base.length && base.some((r) => idOf(r) == null)) {
    if (mine.length === base.length && theirs.length === base.length)
      return theirs.map((t, i) => ({ ...mergeObj(bare(base[i]), bare(mine[i]), bare(t)), ...(t._id == null ? null : { _id: t._id }) }))
    // 對方沒動這張表，只是存檔時補了代號：照我的
    if (same(theirs.map(bare), base.map(bare))) return mine
    const known = [...base, ...theirs].map(bare)
    return [...theirs, ...mine.filter((m) => !known.some((x) => same(x, bare(m))))]
  }
  const at = (list: Obj[], r: Obj) => (idOf(r) == null ? undefined : list.find((x) => idOf(x) === idOf(r)))
  const kept = theirs.flatMap((t) => {
    const m = at(mine, t)
    const b = at(base, t)
    if (m) return [mergeObj(b || {}, m, t)]
    // 我刪掉的，對方也沒再改過，就一起刪
    return b && same(b, t) ? [] : [t]
  })
  const extra = mine.filter((m) => {
    if (at(theirs, m)) return false
    const b = at(base, m)
    // 對方刪掉的：我改過才留著
    return b ? !same(b, m) : !theirs.some((t) => same(bare(t), bare(m)))
  })
  return [...kept, ...extra]
}

export function merge<T>(base: unknown, mine: T, theirs: T): T {
  if (same(mine, base)) return theirs
  if (same(theirs, base) || same(mine, theirs)) return mine
  // 檢查表的一格（結果和說明）是一組，不拆開
  if (isObj(mine) && isObj(theirs) && !('v' in mine) && !('v' in theirs))
    return mergeObj(isObj(base) ? base : {}, mine, theirs) as T
  if (isRows(mine) && isRows(theirs)) return mergeRows(isRows(base) ? base : [], mine, theirs) as T
  return mine
}
