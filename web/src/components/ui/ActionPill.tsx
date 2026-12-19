import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react'

interface ActionPillCtx {
  openId: string | null
  busy: boolean
  setOpen: (id: string | null) => void
  registerDef: (id: string) => void
  setBusy: (b: boolean) => void
  resetToDef: () => void
}

const PillContext = createContext<ActionPillCtx | null>(null)

export function ActionPill({
  children,
  sm,
  autoFold,
  className = '',
}: {
  children: ReactNode
  sm?: boolean
  autoFold?: boolean
  className?: string
}) {
  const defRef = useRef<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)

  const registerDef = useCallback((id: string) => {
    defRef.current = id
    setOpenId((cur) => (cur === null ? id : cur))
  }, [])

  const setOpen = useCallback(
    (id: string | null) => {
      if (busy) return
      setOpenId(id)
    },
    [busy],
  )

  const resetToDef = useCallback(() => {
    if (busy) return
    setOpenId(autoFold ? null : defRef.current)
  }, [autoFold, busy])

  return (
    <PillContext.Provider value={{ openId, busy, setOpen, registerDef, setBusy, resetToDef }}>
      <div
        ref={barRef}
        className={`apill${sm ? ' sm' : ''}${autoFold ? ' auto-fold' : ''} ${className}`.trim()}
        onPointerLeave={() => resetToDef()}
        onBlur={(e) => {
          if (!barRef.current?.contains(e.relatedTarget as Node | null) && !barRef.current?.matches(':hover')) {
            resetToDef()
          }
        }}
      >
        {children}
      </div>
    </PillContext.Provider>
  )
}

export function ActionPillBtn({
  id,
  icon,
  label,
  doneLabel,
  doneTick,
  variant = 'default',
  defaultOpen,
  pressed,
  disabled,
  loading,
  spin,
  type = 'button',
  href,
  target,
  rel,
  className = '',
  title,
  onClick,
}: {
  id?: string
  icon: ReactNode
  label: string
  doneLabel?: string
  doneTick?: number
  variant?: 'default' | 'primary' | 'ok' | 'danger'
  defaultOpen?: boolean
  pressed?: boolean
  disabled?: boolean
  loading?: boolean
  spin?: boolean
  type?: 'button' | 'submit' | 'reset'
  href?: string
  target?: string
  rel?: string
  className?: string
  title?: string
  onClick?: () => unknown
}) {
  const ctx = useContext(PillContext)
  const autoId = useId()
  const key = id || autoId
  const [done, setDone] = useState(false)
  const [doneText, setDoneText] = useState(doneLabel || '已完成')
  const timerRef = useRef<number | null>(null)
  const lastTick = useRef<number>(doneTick || 0)

  useEffect(() => {
    if (defaultOpen && ctx) ctx.registerDef(key)
  }, [defaultOpen, key, ctx])

  const triggerDone = useCallback(
    (txt?: string) => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
      setDoneText(txt || doneLabel || '已完成')
      setDone(false)
      ctx?.setBusy(true)
      ctx?.setOpen(key)
      requestAnimationFrame(() => {
        setDone(true)
      })
      timerRef.current = window.setTimeout(() => {
        setDone(false)
        ctx?.setBusy(false)
        ctx?.resetToDef()
      }, 1450)
    },
    [ctx, doneLabel, key],
  )

  useEffect(() => {
    if (doneTick && doneTick !== lastTick.current) {
      lastTick.current = doneTick
      triggerDone(doneLabel)
    }
  }, [doneTick, doneLabel, triggerDone])

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const isOpen = done || (ctx ? ctx.openId === key : !!defaultOpen)
  const vCls = variant === 'default' ? '' : ` ${variant}`
  const cls = `apb${vCls}${isOpen ? ' open' : ''}${done ? ' done' : ''}${spin || loading ? ' spin' : ''} ${className}`.trim()

  const inner = (
    <>
      <span className="apb-i" aria-hidden="true">
        <span className="apb-ic">{icon}</span>
        <span className="apb-ck">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5L10 17.5L19 7.5" pathLength={1} />
          </svg>
        </span>
      </span>
      <span className="apb-w">
        <span className="apb-l">{done ? doneText : label}</span>
      </span>
    </>
  )

  const hoverProps = {
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch' && !disabled) ctx?.setOpen(key)
    },
    onFocus: () => {
      if (!disabled) ctx?.setOpen(key)
    },
  }

  if (href) {
    return (
      <a
        id={id}
        href={href}
        target={target}
        rel={rel}
        className={cls}
        title={title || label}
        aria-label={label}
        {...hoverProps}
      >
        {inner}
      </a>
    )
  }

  return (
    <button
      id={id}
      type={type}
      disabled={disabled || loading}
      className={cls}
      title={title || label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={() => void onClick?.()}
      {...hoverProps}
    >
      {inner}
    </button>
  )
}

/** 表單設定專用的範本上傳按鈕：保留完整箭頭跳出轉圈、投回箱子、綠色打勾描繪與失敗搖晃動畫 */
export function TplUploadBtn({
  hasTpl,
  tplHint,
  formName,
  accept,
  onUpload,
}: {
  hasTpl: boolean
  tplHint: string
  formName: string
  accept: string
  onUpload: (file: File) => Promise<boolean>
}) {
  const ctx = useContext(PillContext)
  const key = useId()
  const [phase, setPhase] = useState<'idle' | 'from-box' | 'from-re' | 'done-ok' | 'done-err'>('idle')
  const [labelText, setLabelText] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const idleLabel = hasTpl ? '重傳範本' : '上傳範本'
  const isOpen = phase !== 'idle' || (ctx ? ctx.openId === key : false)

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const wasOn = hasTpl
    ctx?.setBusy(true)
    ctx?.setOpen(key)
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, wasOn ? 20 : 120)))
    setPhase(wasOn ? 'from-re' : 'from-box')
    setLabelText('上傳中…')
    if (!wasOn) await new Promise((r) => setTimeout(r, 220))
    const t0 = Date.now()
    const ok = await onUpload(file)
    const wait = (wasOn ? 500 : 950) - (Date.now() - t0)
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    if (inputRef.current) inputRef.current.value = ''
    if (ok) {
      setLabelText('已上傳')
      setPhase('idle')
      requestAnimationFrame(() => {
        setPhase('done-ok')
      })
      window.setTimeout(() => {
        setPhase('idle')
        setLabelText(null)
        ctx?.setBusy(false)
        ctx?.resetToDef()
      }, 1760)
    } else {
      setLabelText('上傳失敗')
      setPhase('done-err')
      window.setTimeout(() => {
        setPhase('idle')
        setLabelText(null)
        ctx?.setBusy(false)
        ctx?.resetToDef()
      }, 1400)
    }
  }

  const cls = [
    'apb tpl-apb',
    hasTpl || phase === 'done-ok' ? 'on' : 'primary',
    isOpen ? 'open' : '',
    phase === 'from-box' ? 'busy from-box' : '',
    phase === 'from-re' ? 'busy from-re' : '',
    phase === 'done-ok' ? 'done-ok' : '',
    phase === 'done-err' ? 'done-err' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <label
      role="button"
      tabIndex={0}
      title={tplHint}
      aria-label={`${tplHint}：${formName}`}
      className={cls}
      onClick={(e) => e.stopPropagation()}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch' && phase === 'idle') ctx?.setOpen(key)
      }}
      onFocus={() => {
        if (phase === 'idle') ctx?.setOpen(key)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          inputRef.current?.click()
        }
      }}
    >
      <span className="apb-i" aria-hidden="true">
        <span className="apb-ic">
          <svg
            className="tpl-ico"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <g className="ic-tray">
              <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
            </g>
            <g className="ic-arr">
              <path d="M12 16V4" />
              <path d="M7 9l5-5 5 5" />
            </g>
            <g className="ic-re" strokeWidth="2">
              <path d="M19.4 10.2A8 8 0 1 1 13.3 5.3" />
              <path d="M10.4 2.4L13.9 5.3L10.8 8.5" />
            </g>
            <g className="ic-ok" strokeWidth="2.5">
              <path d="M5 12.5L10 17.5L19 7.5" pathLength={1} />
            </g>
            <g className="ic-err" strokeWidth="2.4">
              <path className="x1" d="M7 7L17 17" pathLength={1} />
              <path className="x2" d="M17 7L7 17" pathLength={1} />
            </g>
          </svg>
        </span>
      </span>
      <span className="apb-w">
        <span className="apb-l">{labelText ?? idleLabel}</span>
      </span>
      <input ref={inputRef} type="file" hidden accept={accept} onChange={(e) => void handleFile(e)} />
    </label>
  )
}
