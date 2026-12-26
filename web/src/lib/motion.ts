import { flushSync } from 'react-dom'

/** 動畫要用到程式的部分；樣子都在 styles/motion.css。要整個關掉：still() 改成回傳 true，再拿掉 main.tsx 的 motion.css。 */
export const still = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** in 往裡面走、out 返回、tab 換主選單、login 從登入畫面進到系統 */
export type Swap = 'in' | 'out' | 'tab' | 'login'

let turn = 0
let live: ViewTransition | null = null
/** 上次換頁的時間 */
let swapped = -Infinity
/**
 * 換頁。換主選單只淡入；往裡面走和返回時，瀏覽器先拍下舊頁，和新頁一起滑動（不支援的瀏覽器也是淡入）。
 * after 在新頁排好之後才做，捲動位置要等新頁的高度出來才對。
 */
export function swapPage(kind: Swap | null, change: () => void, after: () => void = () => {}) {
  const update = () => {
    flushSync(change)
    after()
  }
  if (kind) swapped = performance.now()
  if (!kind || still()) return update()
  const root = document.documentElement
  const mine = ++turn
  const end = () => {
    if (mine !== turn) return
    delete root.dataset.nav
    live = null
  }
  if (kind === 'tab' || !document.startViewTransition) {
    root.dataset.nav = 'tab'
    update()
    setTimeout(end, 320)
    return
  }
  root.dataset.nav = kind
  live = document.startViewTransition(update)
  live.ready.catch(() => {
    /* 連續點很快時前一個會被跳過，畫面還是會換 */
  })
  void live.finished.finally(end)
}

/** 換深淺色：整個畫面淡過去。途中點別的地方一樣算數（passTaps） */
export function fadeTheme(update: () => void) {
  if (still() || !document.startViewTransition) return update()
  const v = document.startViewTransition(() => flushSync(update))
  live = v
  v.ready.catch(() => {})
  void v.finished.finally(() => {
    if (live === v) live = null
  })
}

type Spot = { x: number; y: number }
/** 每一頁左上角的返回 */
const BACK = '.fillbar > .btn'
const near = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) < 24

/** 滑動的那半秒瀏覽器不收點擊：點了就直接跳到滑完，再把這一下交給手指下面的按鍵 */
function passTaps() {
  let want: (Spot & { again: boolean }) | null = null
  let down: Spot = { x: 0, y: 0 }
  /** 上一次算數的點擊；sent 是剛剛補過的那一下 */
  let last: Spot = { x: -99, y: -99 }
  let sent = -Infinity
  /** 上一次按的是不是返回 */
  let back = false
  const isBack = (el: Element | null) => !!el?.closest(BACK)
  /** 同一個地方連點兩下，第一下已經換頁了，第二下不要按到新頁剛好在那裡的按鍵 */
  const twice = (at: Spot) => performance.now() - swapped < (back ? 600 : 400) && near(at, last)
  /** 只有連按兩次「返回」是真的要退兩頁；手機上兩頁的返回高度不同，所以直接找新頁的返回鍵 */
  const backAgain = () => {
    const el = document.querySelector<HTMLElement>(BACK)
    if (back && el?.offsetParent) el.click()
  }
  const pass = () => {
    if (!want) return
    const { again, ...at } = want
    want = null
    sent = performance.now()
    if (again) return backAgain()
    const el = document.elementFromPoint(at.x, at.y)
    last = at
    back = isBack(el)
    el?.closest<HTMLElement>('button, a, label, input')?.click()
  }
  document.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }), true)
  document.addEventListener(
    'pointerup',
    (e) => {
      const at = { x: e.clientX, y: e.clientY }
      const again = twice(at)
      if (!live || !near(at, down) || (again && !back)) return
      live.skipTransition()
      want = { ...at, again }
      // 有的瀏覽器這時不會再送 click，等一下自己補
      setTimeout(pass, 120)
    },
    true,
  )
  document.addEventListener(
    'click',
    (e) => {
      // 程式補的、用鍵盤按的沒有位置，不用管
      if (!e.detail) return
      const at = { x: e.clientX, y: e.clientY }
      // 補完之後瀏覽器自己的 click 才到，同一下也不要算兩次
      const done = performance.now() - sent < 300 && near(at, last)
      if (done || twice(at)) {
        want = null
        e.preventDefault()
        e.stopPropagation()
        if (!done) backAgain()
      } else if (e.target === document.documentElement) pass()
      else {
        want = null
        last = at
        back = isBack(e.target as Element)
      }
    },
    true,
  )
}

/** 內容讀好、換掉載入畫面的那一下：只有新出現的東西淡入（.wrap[data-fresh]） */
export function fadeNext(el: Element | null) {
  const box = el?.closest<HTMLElement>('.wrap')
  if (!box) return
  box.dataset.fresh = ''
  setTimeout(() => delete box.dataset.fresh, 400)
}

/** 對話框關掉時留一張影子淡出，不會突然不見 */
export function fadeAway(dialog: HTMLElement) {
  if (still()) return
  const box = document.createElement('div')
  box.className = 'ghost'
  box.inert = true
  const copy = dialog.cloneNode(true) as HTMLElement
  const typed = dialog.querySelectorAll<HTMLTextAreaElement>('textarea')
  copy.querySelectorAll('textarea').forEach((t, i) => (t.value = typed[i].value))
  // 名字和 id 拿掉，才不會影響畫面上真正的欄位
  copy.querySelectorAll('[id], [name]').forEach((e) => {
    e.removeAttribute('id')
    e.removeAttribute('name')
  })
  box.append(copy)
  document.body.append(box)
  copy.scrollTop = dialog.scrollTop
  setTimeout(() => box.remove(), 220)
}

export function watchTaps() {
  passTaps()
  // 打勾的動畫只給剛剛按到的那一格；開頁時已經勾好的不動
  document.addEventListener(
    'click',
    (e) => (e.target as Element).closest?.('.tick')?.setAttribute('data-hit', ''),
    true,
  )
}
