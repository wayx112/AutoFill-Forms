import { flushSync } from 'react-dom'

/** 動畫要用到程式的部分；樣子都在 styles/motion.css。要整個關掉：still() 改成回傳 true，再拿掉 main.tsx 的 motion.css。 */
export const still = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** in 往裡面走、out 返回、tab 換主選單 */
export type Swap = 'in' | 'out' | 'tab'

let turn = 0
let live: ViewTransition | null = null
/** 換頁。換主選單只淡入；往裡面走和返回時，瀏覽器先拍下舊頁，和新頁一起滑動（不支援的瀏覽器也是淡入） */
export function swapPage(kind: Swap | null, update: () => void) {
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
  live = document.startViewTransition(() => flushSync(update))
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

/** 滑動的那半秒瀏覽器不收點擊：點了就直接跳到滑完，再把這一下交給手指下面的按鍵 */
function passTaps() {
  let want: { x: number; y: number } | null = null
  let down = [0, 0]
  const pass = () => {
    if (!want) return
    const el = document.elementFromPoint(want.x, want.y)
    want = null
    el?.closest<HTMLElement>('button, a, label, input')?.click()
  }
  document.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]), true)
  document.addEventListener(
    'pointerup',
    (e) => {
      if (!live || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 10) return
      live.skipTransition()
      want = { x: e.clientX, y: e.clientY }
      // 有的瀏覽器這時不會再送 click，等一下自己補
      setTimeout(pass, 120)
    },
    true,
  )
  document.addEventListener(
    'click',
    (e) => {
      if (e.target === document.documentElement) pass()
      else want = null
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
