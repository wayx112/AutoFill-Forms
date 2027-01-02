import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'

/** 離按鍵、離視窗邊緣的距離 */
const GAP = 8

/**
 * 只有圖示的按鍵（data-tip）叫什麼：滑鼠移上去，或用鍵盤選到時，顯示在按鍵上方。
 * 整份清單共用一個；畫在最外層，第一列的才不會被卡片的圓角切掉。
 */
export function Tips({ box }: { box: RefObject<HTMLElement | null> }) {
  const [btn, setBtn] = useState<HTMLElement | null>(null)
  const tip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const off = new AbortController()
    const { signal } = off
    const near = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-tip]')
    // 用鍵盤選到的那一顆：頁面捲動時滑鼠會「經過」別的地方，提示要留著
    const keyed = () => el.querySelector<HTMLElement>('[data-tip]:focus-visible')
    const hide = () => setBtn(null)
    el.addEventListener('pointerover', (e) => e.pointerType !== 'touch' && setBtn(near(e) ?? keyed()), { signal })
    el.addEventListener('pointerleave', () => setBtn(keyed()), { signal })
    el.addEventListener('focusin', (e) => setBtn((e.target as Element).matches(':focus-visible') ? near(e) : null), { signal })
    el.addEventListener('focusout', hide, { signal })
    el.addEventListener('click', hide, { signal })
    window.addEventListener('keydown', (e) => e.key === 'Escape' && hide(), { signal })
    return () => off.abort()
  }, [box])

  // 每次都重算：上傳完檔名會變，篩選後那一列可能已經不在
  useLayoutEffect(() => {
    if (!btn) return
    if (!btn.isConnected) return setBtn(null)
    const place = () => {
      const t = tip.current!
      t.textContent = btn.dataset.tip || ''
      const r = btn.getBoundingClientRect()
      const left = r.left + (r.width - t.offsetWidth) / 2
      const top = r.top - t.offsetHeight - GAP
      t.style.left = `${Math.max(GAP, Math.min(left, document.documentElement.clientWidth - t.offsetWidth - GAP))}px`
      t.style.top = `${top < GAP ? r.bottom + GAP : top}px`
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  })

  // 按鍵自己有 aria-label，這裡只給看得到的人
  return btn && createPortal(<div ref={tip} className="tip no-print" aria-hidden="true" />, document.body)
}
