import { merge } from './merge'

/** 同一格打字停這麼久，後面打的就算下一步 */
const PAUSE = 1500
/** 最多記幾步 */
const MAX = 200

/** 沒填過和清成空白，看起來一樣，不算改過 */
const text = (v: unknown) => JSON.stringify(v, (_, x) => (x === '' || x === null ? undefined : x))
const same = (a: unknown, b: unknown) => a === b || text(a) === text(b)

interface Step<T> {
  was: T
  now: T
  at: number
  /** 在哪一格打的字；點選、加列、上傳是 null */
  field: unknown
  word: number
}
export interface Typing {
  field: unknown
  /** 用注音、拼音打的第幾個詞：還沒選好字之前不能斷開。直接打的是 0 */
  word: number
}

let words = 0
if (typeof document !== 'undefined') document.addEventListener('compositionstart', () => words++, true)

/** 現在這個動作是不是在打字；要在 onChange 裡問 */
export function typing(): Typing | null {
  const e = window.event
  return e?.type === 'input' ? { field: e.target, word: (e as InputEvent).isComposing ? words : 0 } : null
}

/**
 * 「上一步」：記下每一步改之前和改之後的內容。
 * 退回去時只改回那一步動到的格子，中間存過檔、後端補了列代號也不會被蓋掉。
 */
export class Steps<T> {
  private done: Step<T>[] = []
  private undone: Step<T>[] = []

  get size() {
    return this.done.length
  }
  get more() {
    return this.undone.length
  }
  clear() {
    this.done = []
    this.undone = []
  }
  add(was: T, now: T, by: Typing | null = null, at = Date.now()) {
    if (same(was, now)) return
    this.undone = []
    const last = this.done.at(-1)
    if (last && by && last.field === by.field && ((by.word && by.word === last.word) || at - last.at < PAUSE)) {
      last.now = now
      last.at = at
      last.word = by.word
      return
    }
    this.done.push({ was, now, at, field: by?.field ?? null, word: by?.word ?? 0 })
    if (this.done.length > MAX) this.done.shift()
  }
  /** 上一步。回傳退一步之後的內容；沒有可以退的回傳 null */
  back(cur: T): T | null {
    for (let s = this.done.pop(); s; s = this.done.pop()) {
      const out = merge(s.now, s.was, cur)
      if (same(out, cur)) continue // 打了又刪掉，等於沒改
      this.undone.push(s)
      const last = this.done.at(-1)
      if (last) last.field = null // 之後再打字要算新的一步
      return out
    }
    return null
  }
  /** 退錯了：再做一次剛剛退掉的那一步 */
  again(cur: T): T | null {
    const s = this.undone.pop()
    if (!s) return null
    s.field = null
    this.done.push(s)
    return merge(s.was, s.now, cur)
  }
}
