import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

let bodyLockCount = 0
let prevBodyOverflow = ''

/** 鎖定背景頁面捲動（支援多層巢狀彈窗計數） */
export function useBodyScrollLock() {
  useEffect(() => {
    if (bodyLockCount === 0) {
      prevBodyOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    bodyLockCount++
    return () => {
      bodyLockCount = Math.max(0, bodyLockCount - 1)
      if (bodyLockCount === 0) {
        document.body.style.overflow = prevBodyOverflow
      }
    }
  }, [])
}

export interface SegOption {
  value: string
  label: ReactNode
}

/** 雙福寶標準膠囊按鈕（純 CSS，無 WebGL 負擔） */
export function ActionBtn({
  variant = 'primary',
  className = '',
  children,
  icon,
  iconPosition,
  onClick,
  disabled,
  type = 'button',
}: {
  variant?: 'primary' | 'tinted' | 'clear' | 'danger' | 'ok'
  size?: 'sm' | 'md' | 'lg'
  className?: string
  children?: ReactNode
  icon?: ReactNode
  iconPosition?: 'start' | 'end'
  onClick?: () => void
  disabled?: boolean
  type?: 'button' | 'submit' | 'reset'
}) {
  const map = {
    primary: 'af-btn-primary',
    tinted: 'af-btn-tinted',
    clear: 'af-btn-gray',
    danger: 'af-btn-danger',
    ok: 'af-btn-ok',
  }
  return (
    <button type={type} disabled={disabled} onClick={onClick} className={`af-btn ${map[variant]} ${className}`.trim()}>
      {iconPosition === 'start' && icon}
      {children}
      {iconPosition !== 'start' && icon}
    </button>
  )
}

/** 主要非同步送出鈕 */
export function PrimaryCommitBtn({
  children,
  onAction,
  pendingLabel,
  className = '',
  disabled,
}: {
  children: ReactNode
  onAction: () => unknown
  pendingLabel?: string
  successLabel?: string
  resetAfter?: number
  className?: string
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
}) {
  const [busy, setBusy] = useState(false)
  async function handleClick() {
    if (busy || disabled) return
    setBusy(true)
    try {
      await onAction()
    } catch {
      /* error handled by caller */
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={() => void handleClick()}
      className={`af-btn af-btn-primary ${className}`.trim()}
    >
      {busy && pendingLabel ? `${pendingLabel}…` : children}
    </button>
  )
}

/** 分段切換（含平滑滑動膠囊底色） */
export function SegmentedTabs({
  ariaLabel,
  value,
  onChange,
  options,
  className = '',
}: {
  ariaLabel: string
  value: string
  onChange: (v: string) => void
  options: SegOption[]
  size?: 'sm' | 'md' | 'lg'
  highlightClassName?: string
  className?: string
}) {
  const idx = options.findIndex((o) => o.value === value)
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`af-seg${idx < 0 ? ' noi' : ''} ${className}`.trim()}
      style={{ '--n': Math.max(options.length, 1), '--i': Math.max(idx, 0) } as React.CSSProperties}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

/** 素面高質感卡片容器 */
export function SurfaceGlassCard({
  children,
  className = '',
  ...rest
}: HTMLAttributes<HTMLDivElement> & { blur?: number; tint?: number }) {
  const { blur: _b, tint: _t, ...divProps } = rest
  return (
    <div
      className={`rounded-[1rem] border border-[var(--cardline)] bg-[var(--surface)] shadow-[var(--sh1)] ${className}`.trim()}
      {...divProps}
    >
      {children}
    </div>
  )
}

/** 膠囊輸入框（支援前置圖示、後置元件與一鍵清除） */
export function AdaptiveInput({
  value,
  onValueChange,
  placeholder,
  type,
  className = '',
  autoComplete,
  required,
  disabled,
  name,
  id,
  inputMode,
  maxLength,
  start,
  end,
  clearLabel,
}: {
  value?: string
  onValueChange?: (val: string) => void
  placeholder?: string
  type?: string
  className?: string
  autoComplete?: string
  required?: boolean
  disabled?: boolean
  name?: string
  id?: string
  size?: 'sm' | 'md' | 'lg'
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode']
  maxLength?: number
  start?: ReactNode
  end?: ReactNode
  clearLabel?: string
}) {
  const str = String(value ?? '')
  const showClear = !!(clearLabel && str && !disabled)
  if (!start && !end && !clearLabel) {
    return (
      <input
        id={id}
        name={name}
        type={type || 'text'}
        inputMode={inputMode}
        maxLength={maxLength}
        value={str}
        onChange={(e) => onValueChange?.(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        disabled={disabled}
        className={`af-input ${className}`.trim()}
      />
    )
  }
  const padRight = showClear && end ? '4.75rem' : showClear || end ? '2.6rem' : undefined
  return (
    <div className={`relative flex items-center ${className}`.trim()}>
      {start && (
        <span className="pointer-events-none absolute left-4 flex items-center text-[var(--mute)]">{start}</span>
      )}
      <input
        id={id}
        name={name}
        type={type || 'text'}
        inputMode={inputMode}
        maxLength={maxLength}
        value={str}
        onChange={(e) => onValueChange?.(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        disabled={disabled}
        className="af-input w-full"
        style={{
          paddingLeft: start ? '2.5rem' : undefined,
          paddingRight: padRight,
        }}
      />
      {(showClear || end) && (
        <span className="absolute right-2 flex items-center gap-0.5">
          {showClear && (
            <button
              type="button"
              aria-label={clearLabel}
              onClick={() => onValueChange?.('')}
              className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-[0.875rem] text-[var(--mute)] hover:bg-[var(--soft)] hover:text-[var(--ink)]"
            >
              ✕
            </button>
          )}
          {end}
        </span>
      )}
    </div>
  )
}

/** 狀態膠囊標籤（高對比語意色，永遠附中文文字） */
export function StatusPill({ status, late }: { status?: string; late?: boolean }) {
  const text = late && !status ? '逾期未填' : status || '未填'
  const cls =
    text === '核可' || text === '啟用' || text === '可填寫' || text === '已安裝' || text === '✓ 已上傳'
      ? 'bg-[var(--okbg)] text-[var(--ok)]'
      : text === '送審' || text === '待複核'
        ? 'bg-[var(--lime)] text-[var(--accent)]'
        : text === '草稿' || text === '今天到期'
          ? 'bg-[var(--warnbg)] text-[var(--warn)]'
          : text.includes('逾期') || text === '退回' || text === '未指派' || text === '未對應' || text === '尚未安裝'
            ? 'bg-[var(--coralbg)] text-[var(--coral)]'
            : 'bg-[var(--soft)] text-[var(--mute)]'
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-0.5 text-[0.875rem] font-semibold whitespace-nowrap ${cls}`}>
      {text}
    </span>
  )
}

/** 載入骨架 */
export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-4 py-4" aria-busy="true">
      <div className="h-8 w-56 animate-pulse rounded-xl bg-[var(--soft)]" />
      <div className="h-5 w-96 max-w-full animate-pulse rounded-lg bg-[var(--soft)]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="h-32 animate-pulse rounded-2xl bg-[var(--soft)]" />
        <div className="h-32 animate-pulse rounded-2xl bg-[var(--soft)]" />
        <div className="h-32 animate-pulse rounded-2xl bg-[var(--soft)]" />
      </div>
    </div>
  )
}

/** 通用彈窗外殼（高對比、支援 Esc 與點擊遮罩關閉） */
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div
      className="af-fade fixed inset-0 z-50 grid place-items-end bg-black/45 p-0 backdrop-blur-[3px] sm:place-items-center sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`af-modal-sheet relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[20px] rounded-b-none border border-[var(--popborder)] bg-[var(--surface)] p-4 pb-6 shadow-[var(--popsh)] sm:max-h-[90dvh] sm:rounded-[1.25rem] sm:p-6 ${
          wide ? 'sm:max-w-[680px]' : 'sm:max-w-[520px]'
        }`}
      >
        <span
          aria-hidden="true"
          className="mx-auto mb-3 block h-1 w-9 rounded-full bg-[var(--line)] sm:hidden"
        />
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="m-0 text-[1.375rem] font-bold text-[var(--ink)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉"
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-[1.25rem] text-[var(--mute)] transition hover:bg-[var(--soft)] hover:text-[var(--ink)]"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
