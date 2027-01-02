import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { still } from '@/lib/motion'
import { useBodyScrollLock } from './Adaptive'
import { Ask } from './kit'

/** 手機上視窗從底部出來，這個寬度以上改放中間（和 Tailwind 的 sm 一樣） */
const isSheet = () => window.innerWidth < 640

/**
 * 手機的底部視窗：捲到最上面時往下拉（或直接拉最上面那一條）就能關掉。
 * onDrop 回傳 false 表示現在不能關，視窗會彈回去。
 */
function usePullDown(onDrop: () => boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  })
  useEffect(() => {
    const sheet = ref.current
    const back = sheet?.parentElement
    if (!sheet || !back) return
    /** y0＝開始拉的位置、d＝拉了多遠、v＝手指往下的速度（px/ms） */
    let g: { x: number; y: number; y0: number; last: number; t: number; d: number; v: number; on: boolean } | null = null
    let leaving = false

    const put = (d: number) => {
      sheet.style.translate = d ? `0 ${d}px` : ''
      back.style.setProperty('--dim', String(1 - Math.min(1, d / sheet.offsetHeight)))
    }
    /** 手指底下有東西還能往上捲，這一下就留給捲動；最上面那一條一定可以拉 */
    const canPull = (el: Element | null) => {
      if (el?.closest('[data-grab]')) return true
      for (let e = el; e; e = e.parentElement) {
        if (e.scrollTop > 0) return false
        if (e === sheet) return true
      }
      return false
    }

    const start = (e: TouchEvent) => {
      g = null
      if (leaving || e.touches.length !== 1 || !isSheet() || !canPull(e.target as Element)) return
      const p = e.touches[0]
      g = { x: p.clientX, y: p.clientY, y0: 0, last: p.clientY, t: e.timeStamp, d: 0, v: 0, on: false }
    }
    const move = (e: TouchEvent) => {
      if (!g) return
      const p = e.touches[0]
      if (!g.on) {
        const dy = p.clientY - g.y
        // 往上、往旁邊、或瀏覽器已經開始捲動：不是要關
        if (e.touches.length !== 1 || dy <= 0 || Math.abs(p.clientX - g.x) > dy || !e.cancelable) {
          g = null
          return
        }
        g.on = true
        g.y0 = p.clientY
        sheet.style.transition = back.style.transition = 'none'
      }
      e.preventDefault()
      const dt = e.timeStamp - g.t
      if (dt > 0) g.v = 0.6 * g.v + 0.4 * ((p.clientY - g.last) / dt)
      g.last = p.clientY
      g.t = e.timeStamp
      g.d = Math.max(0, p.clientY - g.y0)
      put(g.d)
    }
    const end = (e: TouchEvent) => {
      const s = g
      g = null
      if (!s?.on) return
      const v = e.timeStamp - s.t > 80 ? 0 : s.v
      const far = s.d > Math.min(160, sheet.offsetHeight / 3) || (v > 0.5 && s.d > 24)
      sheet.style.transition = back.style.transition = ''
      if (e.type === 'touchcancel' || !far || !drop.current()) return put(0)
      leaving = true
      put(sheet.offsetHeight)
    }
    sheet.addEventListener('touchstart', start, { passive: true })
    sheet.addEventListener('touchmove', move, { passive: false })
    sheet.addEventListener('touchend', end)
    sheet.addEventListener('touchcancel', end)
    return () => {
      sheet.removeEventListener('touchstart', start)
      sheet.removeEventListener('touchmove', move)
      sheet.removeEventListener('touchend', end)
      sheet.removeEventListener('touchcancel', end)
    }
  }, [])
  return ref
}

/** 編輯視窗：電腦在中間，手機從底部出來、可以往下滑掉。改過還沒存就關，會先問一次。 */
export function ModalShell({
  title,
  onClose,
  wide,
  children,
}: {
  title: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}) {
  useBodyScrollLock()
  const edited = useRef(false)
  const [asking, setAsking] = useState(false)

  /** 有沒有改過：打字、選項、勾選、日期、拿掉標籤都算；搜尋和上傳檔案（當下就存了）不算 */
  const touched = (e: SyntheticEvent) => {
    const el = e.target as HTMLElement
    if (e.type === 'click' ? el.closest('.af-dtpop, [data-edit]') : !el.closest('[type=file], [type=search], [data-find]'))
      edited.current = true
  }
  const tryClose = () => {
    if (!edited.current) return true
    setAsking(true)
    return false
  }
  const close = () => {
    if (tryClose()) onClose()
  }

  const ref = usePullDown(() => {
    if (!tryClose()) return false
    // 等視窗滑出畫面再拿掉
    setTimeout(onClose, still() ? 0 : 200)
    return true
  })

  const esc = useRef(close)
  useEffect(() => {
    esc.current = close
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 疊了好幾層時只關最上面那一層；問「要不要放棄」時交給對話框自己處理
      const all = document.querySelectorAll('.af-modal-sheet')
      if (e.key !== 'Escape' || all[all.length - 1] !== ref.current || document.querySelector('dialog[open]')) return
      // 不擋掉的話，同一下 Esc 會把剛打開的「要放棄修改嗎？」也關掉
      e.preventDefault()
      esc.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [ref])

  return createPortal(
    <div
      className="af-modal-back af-fade fixed inset-0 z-50 grid place-items-end p-0 backdrop-blur-[3px] sm:place-items-center sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onInputCapture={touched}
        onChangeCapture={touched}
        onClickCapture={touched}
        className={`af-modal-sheet relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] rounded-b-none border border-[var(--popborder)] bg-[var(--pop)] px-4 shadow-[var(--popsh)] sm:max-h-[90dvh] sm:rounded-[28px] sm:p-6 ${
          wide ? 'sm:max-w-[680px]' : 'sm:max-w-[520px]'
        }`}
      >
        <div data-grab className="af-modal-head">
          <span aria-hidden="true" className="mx-auto mb-2 block h-[5px] w-9 rounded-full bg-[var(--line)] sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <h3 className="m-0 text-[1.375rem] font-bold text-[var(--ink)]">{title}</h3>
            <button
              type="button"
              onClick={close}
              aria-label="關閉"
              className="-mr-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-[1.25rem] text-[var(--mute)] transition hover:bg-[var(--soft)] hover:text-[var(--ink)]"
            >
              ✕
            </button>
          </div>
        </div>
        {children}
      </div>
      {asking && (
        <Ask
          title="要放棄修改嗎？"
          onClose={() => setAsking(false)}
          foot={
            <>
              <button type="button" className="btn warn" onClick={onClose}>
                放棄修改
              </button>
              <button type="button" className="btn go" onClick={() => setAsking(false)}>
                繼續編輯
              </button>
            </>
          }
        >
          <p>改的內容還沒儲存，關掉就會不見。</p>
        </Ask>
      )}
    </div>,
    document.body,
  )
}
