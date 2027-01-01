import { useEffect, useState } from 'react'
import { Ic } from './kit'

export type ToastKind = 'ok' | 'err' | 'info'

/** 訊息後面的按鍵 */
interface ToastAct {
  label: string
  run: () => void
}

interface ToastItem {
  id: number
  text: string
  kind: ToastKind
  act?: ToastAct
  leaving?: boolean
}

type Listener = (item: ToastItem | null) => void

let seq = 1
const listeners = new Set<Listener>()
let hideTimer: number | null = null
let removeTimer: number | null = null

function hideAfter(item: ToastItem, ms: number) {
  hideTimer = window.setTimeout(() => {
    listeners.forEach((fn) => fn({ ...item, leaving: true }))
    removeTimer = window.setTimeout(() => {
      listeners.forEach((fn) => fn(null))
    }, 220)
  }, ms)
}

function emit(text: string, kind: ToastKind, act?: ToastAct) {
  const item: ToastItem = { id: seq++, text: String(text ?? ''), kind, act }
  if (hideTimer) window.clearTimeout(hideTimer)
  if (removeTimer) window.clearTimeout(removeTimer)
  listeners.forEach((fn) => fn(item))
  // 錯誤不會自己消失，什麼時候收起來看 Toaster
  if (kind !== 'err') hideAfter(item, act ? 5000 : 2600)
}

export const toast = {
  success: (msg: string, act?: ToastAct) => emit(msg, 'ok', act),
  error: (msg: string) => emit(msg, 'err'),
  info: (msg: string) => emit(msg, 'info'),
  hide: () => listeners.forEach((fn) => fn(null)),
}

export function Toaster() {
  const [item, setItem] = useState<ToastItem | null>(null)

  useEffect(() => {
    // 換到登入畫面再回來，之前那則訊息的收尾不要再閃一次
    const fn: Listener = (next) => setItem((now) => (next?.leaving && now?.id !== next.id ? now : next))
    listeners.add(fn)
    const onRej = (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string } | undefined
      emit(r?.message || '操作失敗，請再試一次', 'err')
    }
    window.addEventListener('unhandledrejection', onRej)
    return () => {
      listeners.delete(fn)
      window.removeEventListener('unhandledrejection', onRej)
    }
  }, [])

  // 錯誤留到按 ×。接著做了別的事（按別的按鍵、換頁）才倒數 4.5 秒，舊的錯誤不會一直蓋在新的結果上
  useEffect(() => {
    if (item?.kind !== 'err' || item.leaving) return
    const stop = new AbortController()
    // capture：剛剛引發這個錯誤的那一下點擊還在往外傳，不能算是「接著做的事」
    const opts = { capture: true, signal: stop.signal }
    const moveOn = () => {
      stop.abort()
      hideAfter(item, 4500)
    }
    window.addEventListener('hashchange', moveOn, opts)
    document.addEventListener('click', (e) => (e.target as Element).closest('button, a') && moveOn(), opts)
    return () => stop.abort()
  }, [item])

  if (!item) return null

  return (
    <div
      key={item.id}
      role={item.kind === 'err' ? 'alert' : 'status'}
      aria-live={item.kind === 'err' ? 'assertive' : 'polite'}
      className={`af-toast${item.kind === 'err' ? ' err' : ''}${item.leaving ? ' out' : ''}`}
    >
      {item.text}
      {item.act && (
        <button
          type="button"
          onClick={() => {
            toast.hide()
            item.act!.run()
          }}
        >
          {item.act.label}
        </button>
      )}
      {item.kind === 'err' && (
        <button type="button" aria-label="關閉訊息" onClick={toast.hide}>
          <Ic n="x" />
        </button>
      )}
    </div>
  )
}
