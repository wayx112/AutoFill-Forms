import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { still } from './motion'

/** 頁面滑到定位的時間，和 ui.css 的 .main[data-swipe=rest] 一致 */
const REST = 260
/** 螢幕邊緣留給手機自己的「滑回上一頁」 */
const EDGE = 24

interface Pages {
  /** 整個外框，手指在這裡面都算 */
  shell: RefObject<HTMLElement | null>
  /** 裝頁面的那一塊：現在這一頁是 .wrap，旁邊那一頁多一個 .peek */
  main: RefObject<HTMLElement | null>
  /** 底部選單，膠囊跟著頁面一起走 */
  bar: RefObject<HTMLElement | null>
  /** 現在在第幾個主頁面；不能滑的頁面給 -1 */
  at: number
  count: number
  /** 先把旁邊那一頁畫出來；null 是收掉 */
  onPeek: (index: number | null) => void
  onPick: (index: number) => void
}

/** 這些地方自己要用到左右滑：打字、拖動的膠囊、可以左右捲的東西、對話框 */
function busy(from: Element, shell: Element) {
  if (from.closest('input, textarea, select, [contenteditable], .seg, .tabbar, dialog, .menu')) return true
  for (let el: Element | null = from; el && el !== shell; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true
  }
  return false
}

/**
 * 手機：主頁面左右滑動切換。頁面緊跟著手指，旁邊那一頁一起進來，底部的膠囊也跟著走。
 * 拖的時候每一格畫面直接寫位置，不經過 React，也不靠 transition。
 */
export function useSwipe(pages: Pages) {
  const now = useRef(pages)
  const redraw = useRef(() => {})
  const reset = useRef(() => {})
  const { shell, at } = pages

  // 頁面讀好資料會重新排版，手指還在滑的話馬上放回手指的位置
  useLayoutEffect(() => {
    now.current = pages
    redraw.current()
  })
  // 滑到一半從別的地方換了頁，就不要再換一次
  useLayoutEffect(() => () => reset.current(), [at])

  useEffect(() => {
    const box = shell.current
    if (!box) return
    /** x0、y0＝按下的位置，x＝手指，d＝頁面移了多少，v＝手指的速度（px/ms），to＝旁邊那一頁 */
    let g: { x0: number; y0: number; x: number; t: number; d: number; v: number; on: boolean; to: number } | null = null
    /** 放開之後正在滑到定位；go＝要換頁，不然就是滑回原位 */
    let rest: { go: boolean; to: number; d: number; timer: number } | null = null

    const cells = () => [...(now.current.bar.current?.children || [])] as HTMLElement[]

    /** 頁面移 d，膠囊移同樣的比例 */
    const put = (d: number, to: number) => {
      const { main, bar, at } = now.current
      const m = main.current
      if (!m) return
      const w = m.clientWidth
      for (const el of m.children as HTMLCollectionOf<HTMLElement>) {
        const peek = el.classList.contains('peek')
        el.style.translate = `${peek ? d + Math.sign(to - at) * w : d}px`
        // 旁邊那一頁從最上面開始看，換過去的時候才不會跳
        if (peek && !el.style.top) el.style.top = `${window.scrollY + parseFloat(getComputedStyle(m).paddingTop)}px`
      }
      const all = cells()
      if (!all[at]) return
      const part = to < 0 ? 0 : Math.abs(d) / w
      const next = all[to] || all[at]
      bar.current!.style.setProperty('--l', `${all[at].offsetLeft + (next.offsetLeft - all[at].offsetLeft) * part}px`)
      const near = part > 0.5 ? to : at
      all.forEach((c, i) => c.toggleAttribute('data-near', i === near))
    }
    redraw.current = () => {
      if (rest) put(rest.d, rest.to)
      else if (g?.on) put(g.d, g.to)
    }

    const clear = () => {
      const { main, bar } = now.current
      for (const el of (main.current?.children || []) as HTMLCollectionOf<HTMLElement>) {
        el.style.translate = el.style.top = ''
      }
      main.current?.removeAttribute('data-swipe')
      bar.current?.removeAttribute('data-drag')
      bar.current?.removeAttribute('data-rest')
      cells().forEach((c) => c.removeAttribute('data-near'))
    }
    /** 滑到定位了：真的換頁 */
    const finish = () => {
      if (!rest) return
      const { go, to, timer } = rest
      clearTimeout(timer)
      rest = null
      if (go) now.current.onPick(to)
      now.current.onPeek(null)
      clear()
    }
    reset.current = () => {
      if (!rest && !g?.on) return
      clearTimeout(rest?.timer)
      rest = g = null
      now.current.onPeek(null)
      clear()
    }

    const start = (e: TouchEvent) => {
      finish()
      g = null
      const p = e.touches[0]
      const from = e.target as HTMLElement
      if (
        now.current.at < 0 ||
        e.touches.length !== 1 ||
        p.clientX < EDGE ||
        p.clientX > window.innerWidth - EDGE ||
        // 用兩指放大看的時候，左右滑是在移動畫面
        (window.visualViewport?.scale || 1) > 1.01 ||
        !from.isConnected ||
        busy(from, box)
      )
        return
      g = { x0: p.clientX, y0: p.clientY, x: p.clientX, t: e.timeStamp, d: 0, v: 0, on: false, to: -1 }
      // 按到的東西中途不見了（例如清單重新讀取），放開時外框收不到，直接聽它的
      from.addEventListener('touchend', end, { once: true })
      from.addEventListener('touchcancel', end, { once: true })
    }

    const move = (e: TouchEvent) => {
      if (!g) return
      const p = e.touches[0]
      const { main, bar, at, count, onPeek } = now.current
      if (!g.on) {
        const dx = Math.abs(p.clientX - g.x0)
        const dy = Math.abs(p.clientY - g.y0)
        if (e.touches.length === 1 && e.cancelable && Math.max(dx, dy) < 8) return
        // 上下捲、兩指、或瀏覽器已經開始捲動：不是要換頁
        if (e.touches.length !== 1 || !e.cancelable || dx < dy * 1.3 || !main.current) {
          g = null
          return
        }
        g.on = true
        g.x0 = p.clientX
        main.current.dataset.swipe = ''
        if (bar.current) bar.current.dataset.drag = ''
      }
      e.preventDefault()
      const dt = e.timeStamp - g.t
      if (dt > 0) g.v = 0.6 * g.v + 0.4 * ((p.clientX - g.x) / dt)
      g.x = p.clientX
      g.t = e.timeStamp
      const d = p.clientX - g.x0
      const next = d ? at - Math.sign(d) : at
      const to = next !== at && next >= 0 && next < count ? next : -1
      if (to !== g.to) onPeek(to < 0 ? null : to)
      g.to = to
      // 第一頁和最後一頁再過去沒有東西，拉起來會越來越緊
      g.d = to < 0 ? Math.sign(d) * 90 * (1 - 1 / (Math.abs(d) / 200 + 1)) : d
      put(g.d, to)
    }

    function end(e: TouchEvent) {
      const s = g
      g = null
      if (!s?.on) return
      const { main, bar } = now.current
      const w = main.current!.clientWidth
      const v = e.timeStamp - s.t > 80 ? 0 : s.v * Math.sign(s.d)
      const go = e.type !== 'touchcancel' && s.to >= 0 && (v > 0.3 ? Math.abs(s.d) > 16 : v > -0.3 && Math.abs(s.d) > w * 0.38)
      // 不是空的，膠囊放開後才會滑過去（剛開頁時是空的，直接對齊）
      if (bar.current) {
        delete bar.current.dataset.drag
        bar.current.dataset.rest = ''
        bar.current.dataset.go = 'next'
      }
      main.current!.dataset.swipe = 'rest'
      rest = { go, to: s.to, d: go ? Math.sign(s.d) * w : 0, timer: window.setTimeout(finish, REST) }
      if (still()) finish()
      else put(rest.d, rest.to)
    }

    box.addEventListener('touchstart', start, { passive: true })
    box.addEventListener('touchmove', move, { passive: false })
    box.addEventListener('touchend', end)
    box.addEventListener('touchcancel', end)
    return () => {
      clearTimeout(rest?.timer)
      box.removeEventListener('touchstart', start)
      box.removeEventListener('touchmove', move)
      box.removeEventListener('touchend', end)
      box.removeEventListener('touchcancel', end)
    }
  }, [shell])
}
