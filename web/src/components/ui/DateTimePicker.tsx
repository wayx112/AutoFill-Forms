import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react'

const pad = (n: number) => String(n).padStart(2, '0')
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const nowHM = () => {
  const d = new Date()
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function DateTimePicker({
  kind,
  value,
  onChange,
  disabled,
  id,
  ariaLabel,
  className = '',
}: {
  kind: 'date' | 'time'
  value: string
  onChange: (val: string) => void
  disabled?: boolean
  id?: string
  ariaLabel?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  const initDate = () => {
    const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
    const d = new Date()
    return {
      yr: m ? Number(m[1]) : d.getFullYear(),
      mo: m ? Number(m[2]) - 1 : d.getMonth(),
    }
  }
  const initTime = () => {
    const m = String(value || '').match(/^(\d{2}):(\d{2})$/)
    const d = new Date()
    return {
      hh: m ? Number(m[1]) : d.getHours(),
      mm: m ? Number(m[2]) : d.getMinutes(),
    }
  }

  const [cal, setCal] = useState(initDate)
  const [tm, setTm] = useState(initTime)

  const openPop = () => {
    if (disabled) return
    if (kind === 'date') setCal(initDate())
    else setTm(initTime())
    if (triggerRef.current && window.innerWidth > 600) {
      const r = triggerRef.current.getBoundingClientRect()
      const pw = kind === 'date' ? 320 : 280
      const ph = 350
      const left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8))
      const below = window.innerHeight - r.bottom
      const top =
        below >= ph + 8 || below >= r.top
          ? Math.min(r.bottom + 6, window.innerHeight - ph - 8)
          : Math.max(8, r.top - ph - 6)
      setPos({ left, top })
    } else {
      setPos(null)
    }
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const tod = todayStr()

  const buildCells = () => {
    const first = new Date(cal.yr, cal.mo, 1)
    const startDow = first.getDay()
    const daysInMo = new Date(cal.yr, cal.mo + 1, 0).getDate()
    const prevDays = new Date(cal.yr, cal.mo, 0).getDate()
    const cells: { s: string; n: number; out: boolean }[] = []
    for (let i = startDow - 1; i >= 0; i--) {
      const d = new Date(cal.yr, cal.mo - 1, prevDays - i)
      cells.push({
        s: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        n: d.getDate(),
        out: true,
      })
    }
    for (let i = 1; i <= daysInMo; i++) {
      cells.push({
        s: `${cal.yr}-${pad(cal.mo + 1)}-${pad(i)}`,
        n: i,
        out: false,
      })
    }
    while (cells.length % 7 !== 0 || cells.length < 42) {
      const i = cells.length - (startDow + daysInMo) + 1
      const d = new Date(cal.yr, cal.mo + 1, i)
      cells.push({
        s: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        n: d.getDate(),
        out: true,
      })
    }
    return cells
  }

  return (
    <>
      <div
        ref={triggerRef}
        onClick={openPop}
        className={`relative flex items-center ${disabled ? 'opacity-60' : 'cursor-pointer'} ${className}`.trim()}
      >
        <input
          id={id}
          type="text"
          readOnly
          inputMode="none"
          disabled={disabled}
          aria-label={ariaLabel || (kind === 'date' ? '選擇日期' : '選擇時間')}
          aria-haspopup="dialog"
          value={value || ''}
          placeholder={kind === 'date' ? 'YYYY-MM-DD' : 'HH:MM'}
          onKeyDown={(e) => {
            if (!disabled && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) {
              e.preventDefault()
              openPop()
            }
          }}
          className="af-input w-full cursor-pointer pr-10 tabular-nums disabled:cursor-default"
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={kind === 'date' ? '開啟日期選擇器' : '開啟時間選擇器'}
          className="pointer-events-none absolute right-2.5 grid size-8 place-items-center border-0 bg-transparent text-[var(--mute)]"
        >
          {kind === 'date' ? <Calendar className="size-4" /> : <Clock className="size-4" />}
        </button>
      </div>

      {open &&
        createPortal(
          <div
            className="af-fade fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:block sm:bg-transparent sm:p-0 sm:backdrop-blur-none"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false)
            }}
          >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={kind === 'date' ? '選擇日期' : '選擇時間'}
            style={
              pos
                ? { position: 'fixed', left: pos.left, top: pos.top, width: kind === 'date' ? 320 : 280 }
                : { width: 'min(420px, 100%)' }
            }
            className="af-dtpop rounded-t-[20px] rounded-b-none border border-[var(--popborder)] bg-[var(--surface)] p-4 shadow-[var(--popsh)] sm:rounded-[1.25rem]"
          >
            {kind === 'date' ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    aria-label="上個月"
                    onClick={() => {
                      const d = new Date(cal.yr, cal.mo - 1, 1)
                      setCal({ yr: d.getFullYear(), mo: d.getMonth() })
                    }}
                    className="grid size-9 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--ink)] hover:bg-[var(--fill2)]"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <b className="text-[1rem] tabular-nums text-[var(--ink)]">
                    {cal.yr} 年 {cal.mo + 1} 月
                  </b>
                  <button
                    type="button"
                    aria-label="下個月"
                    onClick={() => {
                      const d = new Date(cal.yr, cal.mo + 1, 1)
                      setCal({ yr: d.getFullYear(), mo: d.getMonth() })
                    }}
                    className="grid size-9 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--ink)] hover:bg-[var(--fill2)]"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>

                <div className="mb-1 grid grid-cols-7 text-center text-[0.875rem] font-semibold text-[var(--mute)]">
                  {['日', '一', '二', '三', '四', '五', '六'].map((w) => (
                    <span key={w} className="py-1">
                      {w}
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {buildCells().map((c) => {
                    const isSel = c.s === value
                    const isTod = c.s === tod
                    return (
                      <button
                        key={c.s}
                        type="button"
                        aria-label={c.s}
                        aria-pressed={isSel}
                        onClick={() => {
                          onChange(c.s)
                          setOpen(false)
                        }}
                        className={`grid h-9 cursor-pointer place-items-center rounded-full border text-[0.875rem] tabular-nums transition ${
                          isSel
                            ? 'border-transparent bg-[var(--accent)] font-bold text-[var(--onaccent)]'
                            : isTod
                              ? 'border-[var(--accent)] bg-[var(--lime)] font-bold text-[var(--accent)]'
                              : c.out
                                ? 'border-transparent bg-transparent text-[var(--mute)] opacity-45 hover:bg-[var(--soft)]'
                                : 'border-transparent bg-transparent text-[var(--ink)] hover:bg-[var(--soft)]'
                        }`}
                      >
                        {c.n}
                      </button>
                    )
                  })}
                </div>

                <div className="mt-3 flex justify-between gap-2 border-t border-[var(--line)] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      onChange('')
                      setOpen(false)
                    }}
                    className="af-btn af-btn-gray min-h-[2.375rem] px-3.5 py-1 text-[0.875rem]"
                  >
                    清除
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(tod)
                      setOpen(false)
                    }}
                    className="af-btn af-btn-tinted min-h-[2.375rem] px-3.5 py-1 text-[0.875rem]"
                  >
                    今天
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[0.875rem] text-[var(--mute)]">時間（24 小時制）</span>
                  <b className="text-[1.125rem] tabular-nums text-[var(--accent)]">
                    {pad(tm.hh)} : {pad(tm.mm)}
                  </b>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-center text-[0.875rem] font-semibold text-[var(--mute)]">時</span>
                    <div className="flex max-h-52 flex-col gap-1 overflow-y-auto rounded-xl border border-[var(--line)] p-1">
                      {Array.from({ length: 24 }, (_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setTm((p) => ({ ...p, hh: i }))
                            onChange(`${pad(i)}:${pad(tm.mm)}`)
                          }}
                          className={`min-h-[2.125rem] cursor-pointer rounded-lg border-0 text-[0.875rem] font-semibold tabular-nums ${
                            tm.hh === i
                              ? 'bg-[var(--accent)] text-[var(--onaccent)]'
                              : 'bg-transparent text-[var(--ink)] hover:bg-[var(--soft)]'
                          }`}
                        >
                          {pad(i)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="text-center text-[0.875rem] font-semibold text-[var(--mute)]">分</span>
                    <div className="flex max-h-52 flex-col gap-1 overflow-y-auto rounded-xl border border-[var(--line)] p-1">
                      {Array.from({ length: 60 }, (_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setTm((p) => ({ ...p, mm: i }))
                            onChange(`${pad(tm.hh)}:${pad(i)}`)
                          }}
                          className={`min-h-[2.125rem] cursor-pointer rounded-lg border-0 text-[0.875rem] font-semibold tabular-nums ${
                            tm.mm === i
                              ? 'bg-[var(--accent)] text-[var(--onaccent)]'
                              : 'bg-transparent text-[var(--ink)] hover:bg-[var(--soft)]'
                          }`}
                        >
                          {pad(i)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex justify-between gap-2 border-t border-[var(--line)] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      onChange('')
                      setOpen(false)
                    }}
                    className="af-btn af-btn-gray min-h-[2.375rem] px-3 py-1 text-[0.875rem]"
                  >
                    清除
                  </button>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onChange(nowHM())
                        setOpen(false)
                      }}
                      className="af-btn af-btn-tinted min-h-[2.375rem] px-3 py-1 text-[0.875rem]"
                    >
                      現在
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(`${pad(tm.hh)}:${pad(tm.mm)}`)
                        setOpen(false)
                      }}
                      className="af-btn af-btn-primary min-h-[2.375rem] px-3.5 py-1 text-[0.875rem]"
                    >
                      確定
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>,
          document.body,
        )}
    </>
  )
}
