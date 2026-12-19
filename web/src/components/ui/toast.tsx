import { useEffect, useState } from 'react'

export type ToastKind = 'ok' | 'err' | 'info'

interface ToastItem {
  id: number
  text: string
  kind: ToastKind
  leaving?: boolean
}

type Listener = (item: ToastItem | null) => void

let seq = 1
const listeners = new Set<Listener>()
let hideTimer: number | null = null
let removeTimer: number | null = null

function emit(text: string, kind: ToastKind) {
  const item: ToastItem = { id: seq++, text: String(text ?? ''), kind }
  if (hideTimer) window.clearTimeout(hideTimer)
  if (removeTimer) window.clearTimeout(removeTimer)
  listeners.forEach((fn) => fn(item))
  const dur = kind === 'err' ? 4500 : 2600
  hideTimer = window.setTimeout(() => {
    listeners.forEach((fn) => fn({ ...item, leaving: true }))
    removeTimer = window.setTimeout(() => {
      listeners.forEach((fn) => fn(null))
    }, 220)
  }, dur)
}

export const toast = {
  success: (msg: string) => emit(msg, 'ok'),
  error: (msg: string) => emit(msg, 'err'),
  info: (msg: string) => emit(msg, 'info'),
}

export function Toaster() {
  const [item, setItem] = useState<ToastItem | null>(null)

  useEffect(() => {
    const fn: Listener = (next) => setItem(next)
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

  if (!item) return null

  return (
    <div
      key={item.id}
      role={item.kind === 'err' ? 'alert' : 'status'}
      aria-live={item.kind === 'err' ? 'assertive' : 'polite'}
      className={`af-toast${item.kind === 'err' ? ' err' : ''}${item.leaving ? ' out' : ''}`}
    >
      {item.text}
    </div>
  )
}
