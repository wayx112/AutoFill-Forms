import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { swapPage, type Swap } from './motion'

/** 跟 ReviewView 的左右兩欄用同一個寬度 */
const WIDE = '(min-width: 1180px)'

/** 這一頁在第幾層：主選單 0、表單說明、以前的紀錄和管理的分頁 1、選好院區的表單 1.5、填寫和單筆紀錄 2 */
function level(route: string): number {
  const [head, sub, third] = route.split('/')
  if (head === 'fill' || head === 'new' || head === 'rec') return 2
  // 窄螢幕的審核，點一份會打開整頁
  if (head === 'review' && sub && sub !== 'hist' && !window.matchMedia(WIDE).matches) return 2
  if (head === 'form' && third) return 1.5
  // 電腦版的左邊選單直接列出管理的項目，換過去就像換主選單
  return head === 'form' || head === 'old' || (head === 'admin' && sub && !isWide()) ? 1 : 0
}

const INNER = ['form', 'fill', 'rec', 'new', 'old']
/** 要從清單點進去的那一種頁面（一張表單、一筆紀錄），不在主選單上 */
export const isInner = (route: string) => INNER.includes(route.split('/')[0])
/** 網址指到某一張表單、某一份紀錄 */
export const isDoc = (route: string) => (isInner(route) && !!route.split('/')[1]) || /^review\/(?!hist$)./.test(route)

/** 底部選單的那幾頁，手機可以左右滑 */
export const isMain = (route: string) => level(route) === 0

/** 從 a 換到 b 要用哪一種換頁；同一頁裡切換（表單和我的紀錄、審核的兩份之間）不用 */
/** 有左邊選單的寬度，和 ui.css 的 960px 一致 */
const SIDE = '(min-width: 960px)'
const isWide = () => window.matchMedia(SIDE).matches
export const useWide = () =>
  useSyncExternalStore((cb) => {
    const m = window.matchMedia(SIDE)
    m.addEventListener('change', cb)
    return () => m.removeEventListener('change', cb)
  }, isWide)

function swapOf(a: string, b: string): Swap | null {
  const step = level(b) - level(a)
  if (step) return step > 0 ? 'in' : 'out'
  return a.split('/')[0] === b.split('/')[0] && level(b) < 2 ? null : 'tab'
}

function pageOf(hash: string): string {
  const s = hash.replace(/^#/, '')
  try {
    return decodeURIComponent(s) || 'todo'
  } catch {
    return s
  }
}
const readHash = () => pageOf(window.location.hash)

/**
 * 現在在哪一頁。走過的頁面自己記，返回按鈕照這份紀錄走：
 * 在 App 裡預覽檔案時，瀏覽器不會記上一頁，history.back() 按了沒有反應。
 * 網址和瀏覽器的上一頁只是跟著更新，讓滑動返回也對得上。
 */
export function useRoute() {
  const [route, setRoute] = useState(readHash)
  const [run] = useState(() => Math.random().toString(36).slice(2))
  /** cut＝最近一次直接打開網址（不是在系統裡點過去）是第幾頁 */
  const trail = useRef({ list: [route], at: 0, cut: 0 })
  const shown = useRef(route)
  /** 每一頁離開時捲到哪裡，返回時回到同一個位置 */
  const spots = useRef(new Map<string, number>())

  const show = useCallback((next: string, swiped = false) => {
    const prev = shown.current
    if (next === prev) return
    spots.current.set(prev, window.scrollY)
    shown.current = next
    const kind = swapOf(prev, next)
    const top = kind === 'out' ? spots.current.get(next) || 0 : 0
    // iPhone 從螢幕邊緣滑回上一頁時，系統自己已經有動畫，不要再疊一次
    swapPage(
      swiped ? null : kind,
      () => setRoute(next),
      () => window.scrollTo({ top, behavior: 'auto' }),
    )
  }, [])

  /** 在瀏覽器的紀錄上標出這是第幾頁；url 有給就順便換掉網址 */
  const stamp = useCallback(
    (url?: string) => {
      try {
        window.history.replaceState({ run, at: trail.current.at }, '', url)
      } catch {
        if (url) window.location.hash = url
      }
    },
    [run],
  )

  useEffect(() => {
    let swiped = false
    const onPop = (e: PopStateEvent) => (swiped = !!e.hasUAVisualTransition)
    const onHash = () => {
      const next = readHash()
      const auto = swiped
      swiped = false
      if (next === shown.current) return
      const t = trail.current
      const s = window.history.state as { run?: string; at?: number } | null
      if (s?.run === run && t.list[s.at!] === next) {
        t.at = s.at!
      } else {
        // 網址被直接改掉，接在後面；重新整理以前的頁面，從這裡重新記
        t.list = s ? [next] : [...t.list.slice(0, t.at + 1), next]
        t.at = t.cut = t.list.length - 1
        stamp()
      }
      show(next, auto)
    }
    window.history.scrollRestoration = 'manual'
    stamp()
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('hashchange', onHash)
    }
  }, [run, show, stamp])

  const navigate = useCallback(
    /** swiped＝手指已經把新的那一頁滑進來了，不要再放一次換頁動畫 */
    (hash: string, swiped?: boolean) => {
      const next = pageOf(hash)
      if (next === shown.current) return
      const t = trail.current
      t.list = [...t.list.slice(0, t.at + 1), next]
      t.at++
      show(next, swiped)
      window.location.hash = hash
      stamp()
    },
    [show, stamp],
  )

  /** 回到剛才那一頁；一打開就在這一頁的話，去 fallback。up＝按鍵上寫明了要回哪一頁，剛才不在那裡也去 fallback */
  const goBack = useCallback(
    (fallback: string, up?: boolean) => {
      const t = trail.current
      if (!t.at || (up && t.list[t.at - 1] !== fallback)) {
        t.list = [...t.list.slice(0, t.at), fallback]
        show(fallback)
        stamp(`#${fallback}`)
        return
      }
      const s = window.history.state as { run?: string; at?: number } | null
      const kept = s?.run === run && s.at === t.at
      t.at--
      show(t.list[t.at])
      if (kept) window.history.back()
      else window.location.hash = t.list[t.at]
    },
    [run, show, stamp],
  )

  /** 這一頁不該出現：換成別頁，返回時也不會再回到這裡 */
  const replace = useCallback(
    (hash: string) => {
      const t = trail.current
      t.list[t.at] = hash
      show(hash, true)
      stamp(`#${hash}`)
    },
    [show, stamp],
  )

  /** 這一頁是從哪個主頁面點進來的；直接打開網址的就沒有 */
  const t = trail.current
  let from: string | undefined
  for (let i = t.at; i >= (t.cut <= t.at ? t.cut : 0) && !from; i--) if (!isInner(t.list[i])) from = t.list[i]

  return { route, from, navigate, goBack, replace }
}
