import { useState } from 'react'
import { Check, CheckCheck, Plus, Trash2, Upload } from 'lucide-react'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import {
  badOptionOf,
  fieldRuleMessage,
  isFieldRequired,
  isFieldShown,
  isSegCol,
  isSymCol,
  isTapCol,
  tableRuleMessages,
  type FieldDef,
  type FormSchema,
  type RecordData,
  type TableCol,
} from '@/schemas/formSchema'

export interface UploadedFile {
  name: string
  url: string
}

interface DynamicFormRendererProps {
  schema: FormSchema
  data: RecordData
  readOnly: boolean
  today: string
  allReq?: boolean
  tickAllEnabled?: boolean
  staff?: { name: string; title: string }[]
  missKeys?: Set<string>
  selectedFieldKey?: string | null
  onChange: (next: RecordData) => void
  onUploadFile?: (fieldKey: string, files: FileList) => Promise<void>
}

export function DynamicFormRenderer({
  schema,
  data,
  readOnly,
  today,
  allReq = false,
  tickAllEnabled = true,
  staff = [],
  missKeys,
  selectedFieldKey,
  onChange,
  onUploadFile,
}: DynamicFormRendererProps) {
  const [tickCounts, setTickCounts] = useState<Record<string, number>>({})
  const bumpTick = (k: string) => setTickCounts((p) => ({ ...p, [k]: (p[k] || 0) + 1 }))

  const popEl = (el: HTMLElement | null) => {
    if (!el) return
    el.classList.remove('af-tickpop')
    void el.offsetWidth
    el.classList.add('af-tickpop')
  }

  const setField = (k: string, v: unknown) => {
    onChange({ ...data, [k]: v })
  }

  const pillBtnCls = (active: boolean, tone: 'brand' | 'ok' | 'bad' = 'brand') => {
    if (!active) {
      return 'bg-[var(--fill)] text-[var(--ink)] hover:bg-[var(--fill2)]'
    }
    if (tone === 'ok') return 'bg-[var(--okbg)] text-[var(--ok)]'
    if (tone === 'bad') return 'bg-[var(--coralbg)] text-[var(--coral)]'
    return 'bg-[var(--lime)] text-[var(--accent)]'
  }

  /** 卡片版面的欄寬：打勾格三格並排、數字與點選格兩格並排，其餘各佔一整行 */
  const cardSpan = (c: TableCol) =>
    isSymCol(c) ? ' third' : isTapCol(c) || c.type === 'number' ? ' half' : ''

  function renderTableCell(
    fd: FieldDef,
    c: TableCol,
    val: unknown,
    ri: number,
    setCell: (nv: unknown) => void,
  ) {
    const strVal = val == null ? '' : String(val)
    if (isTapCol(c)) {
      const opts = c.options || []
      const idx = opts.indexOf(strVal)
      const sym = isSymCol(c)
      const tone = idx < 0 ? 'brand' : sym ? (idx === 0 ? 'ok' : 'bad') : 'brand'
      return (
        <button
          type="button"
          disabled={readOnly}
          aria-label={`${c.label}：${strVal || '未填'}`}
          onClick={(e) => {
            const next = idx + 1 < opts.length ? opts[idx + 1] : ''
            setCell(next)
            popEl(e.currentTarget)
          }}
          className={`inline-flex min-h-[2.75rem] cursor-pointer items-center justify-center rounded-full border-0 font-bold transition active:scale-95 disabled:cursor-default ${
            sym ? 'w-11 text-[1.25rem]' : 'px-3.5 text-[0.9375rem]'
          } ${pillBtnCls(idx >= 0, tone)}`}
        >
          {strVal}
        </button>
      )
    }

    if (isSegCol(c)) {
      return (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={c.label}>
          {(c.options || []).map((o) => {
            const active = o === strVal
            return (
              <button
                key={o}
                type="button"
                disabled={readOnly}
                aria-pressed={active}
                onClick={() => setCell(active ? '' : o)}
                className={`min-h-[2.625rem] flex-1 cursor-pointer rounded-full border-0 px-3 text-[0.9375rem] font-semibold whitespace-nowrap transition active:scale-95 ${pillBtnCls(active)}`}
              >
                {o}
              </button>
            )
          })}
        </div>
      )
    }

    if (c.type === 'select') {
      return (
        <select
          aria-label={c.label}
          disabled={readOnly}
          value={strVal}
          onChange={(e) => setCell(e.target.value)}
          className="af-select min-w-[6.875rem]"
        >
          <option value="" />
          {(c.options || []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )
    }

    if (c.type === 'date' || c.type === 'time') {
      return (
        <DateTimePicker
          kind={c.type}
          disabled={readOnly}
          value={strVal}
          onChange={(v) => setCell(v)}
          ariaLabel={c.label}
          className={c.type === 'date' ? 'min-w-[10.5rem]' : 'min-w-[8rem]'}
        />
      )
    }

    return (
      <input
        type={c.type === 'number' ? 'number' : 'text'}
        inputMode={c.type === 'number' ? (c.int ? 'numeric' : 'decimal') : c.digits ? 'numeric' : undefined}
        step={c.type === 'number' ? (c.int ? '1' : 'any') : undefined}
        maxLength={c.maxLen}
        aria-label={c.label}
        disabled={readOnly}
        value={strVal}
        onChange={(e) => setCell(e.target.value)}
        className="af-input min-w-[6.875rem]"
      />
    )
  }

  function renderField(fd: FieldDef) {
    if (!isFieldShown(fd, data)) return null
    const val = data[fd.k]
    const req = isFieldRequired(fd, allReq)
    const isMiss = missKeys?.has(fd.k)
    const ruleErr =
      fd.type === 'table'
        ? tableRuleMessages(fd, data, today)[0] || ''
        : fieldRuleMessage(fd, val, today)
    const wide =
      fd.wide ||
      ['checklist', 'table', 'textarea', 'files', 'note', 'checks'].includes(fd.type || 'text') ||
      (fd.type === 'radio' && (fd.options || []).length > 2) ||
      (fd.type === 'staff' && fd.multi)

    const isSelected = !!selectedFieldKey && selectedFieldKey === fd.k
    return (
      <div
        key={fd.k}
        data-field-key={fd.k}
        className={`flex flex-col gap-2 rounded-2xl transition ${wide ? 'sm:col-span-2 lg:col-span-3' : ''} ${
          isSelected ? '-m-2 p-2 ring-2 ring-[var(--accent)] bg-[var(--lime)]/20' : ''
        }`}
      >
        <div className="flex flex-wrap items-baseline gap-2">
          <span
            className={`text-[1rem] font-semibold ${
              isMiss ? 'text-[var(--coral)]' : 'text-[var(--ink)]'
            }`}
          >
            {fd.label}
            {req && <span className="ml-1 text-[var(--coral)]">*</span>}
          </span>
          {isMiss && (
            <span className="text-[0.875rem] font-semibold text-[var(--coral)]">請填寫</span>
          )}
          {fd.hint && <span className="text-[0.875rem] text-[var(--mute)]">{fd.hint}</span>}
        </div>

        {/* 1. note */}
        {fd.type === 'note' && (
          <p className="m-0 rounded-2xl bg-[var(--soft)] px-4 py-3 text-[0.9375rem] text-[var(--mute)]">
            {fd.text || ''}
          </p>
        )}

        {/* 2. textarea */}
        {fd.type === 'textarea' && (
          <textarea
            disabled={readOnly}
            maxLength={fd.maxLen}
            value={String(val ?? '')}
            onChange={(e) => setField(fd.k, e.target.value)}
            className="af-textarea"
          />
        )}

        {/* 3. number */}
        {fd.type === 'number' && (
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode={fd.int ? 'numeric' : 'decimal'}
              step={fd.int ? '1' : 'any'}
              min={fd.min}
              max={fd.max}
              disabled={readOnly}
              value={val == null ? '' : String(val)}
              onChange={(e) =>
                setField(fd.k, e.target.value === '' ? '' : Number(e.target.value))
              }
              className="af-input tabular-nums"
            />
            {fd.unit && <span className="shrink-0 text-[0.9375rem] text-[var(--mute)]">{fd.unit}</span>}
          </div>
        )}

        {/* 4. date / time */}
        {(fd.type === 'date' || fd.type === 'time') && (
          <DateTimePicker
            kind={fd.type}
            disabled={readOnly}
            value={String(val ?? '')}
            onChange={(v) => setField(fd.k, v)}
            ariaLabel={fd.label}
          />
        )}

        {/* 5. select */}
        {fd.type === 'select' && (
          <select
            disabled={readOnly}
            value={String(val ?? '')}
            onChange={(e) => setField(fd.k, e.target.value)}
            className="af-select"
          >
            <option value="" />
            {(fd.options || []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        )}

        {/* 6. radio（2 選項＝滑動切換膠囊 .af-sw，3+ 選項＝均分置中膠囊） */}
        {fd.type === 'radio' &&
          ((fd.options || []).length === 2 ? (() => {
            const opts = fd.options || []
            const selIdx = opts.indexOf(String(val ?? ''))
            return (
              <div
                className={`af-sw${selIdx < 0 ? ' empty' : ''}`}
                style={{ '--sw-i': Math.max(selIdx, 0) } as React.CSSProperties}
                role="radiogroup"
                aria-label={fd.label}
              >
                {opts.map((o, oi) => {
                  const active = selIdx === oi
                  return (
                    <button
                      key={o}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={readOnly}
                      onClick={() => setField(fd.k, o)}
                      className={active ? 'on' : ''}
                    >
                      <span>{o}</span>
                    </button>
                  )
                })}
              </div>
            )
          })() : (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={fd.label}>
              {(fd.options || []).map((o) => {
                const active = val === o
                return (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={readOnly}
                    onClick={(e) => {
                      setField(fd.k, o)
                      popEl(e.currentTarget)
                    }}
                    className={`af-opt-pill big ${active ? 'on' : ''}`}
                  >
                    <span>
                      {active && '✓ '}
                      {o}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}

        {/* 7. checks */}
        {fd.type === 'checks' && (
          <div className="flex flex-wrap gap-2">
            {(fd.options || []).map((o) => {
              const cur = Array.isArray(val) ? (val as string[]) : []
              const active = cur.includes(o)
              return (
                <button
                  key={o}
                  type="button"
                  aria-pressed={active}
                  disabled={readOnly}
                  onClick={(e) => {
                    const next = active ? cur.filter((x) => x !== o) : [...cur, o]
                    setField(fd.k, next)
                    popEl(e.currentTarget)
                  }}
                  className={`af-opt-pill ${active ? 'on' : ''}`}
                >
                  <span>
                    {active && '✓ '}
                    {o}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {/* 8. staff */}
        {fd.type === 'staff' &&
          (fd.multi ? (
            <div className="flex flex-wrap gap-2">
              {staff.map((s) => {
                const cur = Array.isArray(val) ? (val as string[]) : []
                const active = cur.includes(s.name)
                return (
                  <button
                    key={s.name}
                    type="button"
                    aria-pressed={active}
                    disabled={readOnly}
                    onClick={(e) => {
                      const next = active ? cur.filter((x) => x !== s.name) : [...cur, s.name]
                      setField(fd.k, next)
                      popEl(e.currentTarget)
                    }}
                    className={`af-opt-pill ${active ? 'on' : ''}`}
                  >
                    <span>
                      {active && '✓ '}
                      {s.name}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <select
              disabled={readOnly}
              value={String(val ?? '')}
              onChange={(e) => setField(fd.k, e.target.value)}
              className="af-select"
            >
              <option value="" />
              {staff.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}（{s.title}）
                </option>
              ))}
            </select>
          ))}

        {/* 9. files */}
        {fd.type === 'files' && (
          <div className="flex flex-col gap-2">
            {Array.isArray(val) && val.length > 0 ? (
              (val as UploadedFile[]).map((f, i) => (
                <div key={`${f.url}-${i}`} className="flex items-center gap-3">
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
                  >
                    {f.name}
                  </a>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = (val as UploadedFile[]).filter((_, idx) => idx !== i)
                        setField(fd.k, next)
                      }}
                      className="af-btn af-btn-gray min-h-[2.25rem] px-3 py-1 text-[0.875rem]"
                    >
                      移除
                    </button>
                  )}
                </div>
              ))
            ) : (
              readOnly && <span className="text-[0.9375rem] text-[var(--mute)]">（無）</span>
            )}
            {!readOnly && onUploadFile && (
              <label className="af-btn af-btn-tinted w-fit cursor-pointer">
                <Upload className="size-4" />
                上傳照片或 PDF
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void onUploadFile(fd.k, e.target.files)
                      e.target.value = ''
                    }
                  }}
                />
              </label>
            )}
          </div>
        )}

        {/* 10. checklist */}
        {fd.type === 'checklist' && (() => {
          const map = ((val && typeof val === 'object' ? val : {}) as Record<
            string,
            { v?: string; note?: string }
          >)
          const opts = fd.options?.length ? fd.options : ['正常', '異常']
          const bad = badOptionOf(fd)
          const items = fd.items || []

          const setItem = (ik: string, patch: { v?: string; note?: string }) => {
            setField(fd.k, { ...map, [ik]: { ...(map[ik] || {}), ...patch } })
          }

          return (
            <div className="flex flex-col gap-3">
              {!readOnly && tickAllEnabled && items.length > 0 && (
                <div>
                  <ActionPill sm>
                    <ActionPillBtn
                      variant="primary"
                      defaultOpen
                      icon={<CheckCheck className="size-4" />}
                      label={`全部${opts[0]}`}
                      doneLabel="已全選"
                      doneTick={tickCounts[`cl:${fd.k}`]}
                      onClick={() => {
                        const next = { ...map }
                        items.forEach((it) => {
                          next[it.k] = { ...(next[it.k] || {}), v: opts[0] }
                        })
                        setField(fd.k, next)
                        bumpTick(`cl:${fd.k}`)
                      }}
                    />
                  </ActionPill>
                </div>
              )}

              <div className="divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--bg)]/50 px-4">
                {items.map((it, idx) => {
                  const prevG = idx > 0 ? items[idx - 1].g : ''
                  const entry = map[it.k] || {}
                  const rowBad = entry.v === bad
                  const rowMiss = missKeys?.has(`${fd.k}:${it.k}`)
                  const showNote = rowBad || !!entry.note || (entry.v && entry.v !== opts[0])
                  return (
                    <div key={it.k} data-field-key={`${fd.k}:${it.k}`}>
                      {it.g && it.g !== prevG && (
                        <div className="pt-4 pb-1 text-[0.875rem] font-bold text-[var(--mute)]">
                          {it.g}
                        </div>
                      )}
                      <div
                        className={`flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between ${
                          rowBad
                            ? '-mx-4 bg-[var(--coralbg)]/55 px-4'
                            : rowMiss
                              ? '-mx-4 border-l-4 border-[var(--coral)] px-3'
                              : ''
                        }`}
                      >
                        <div
                          className={`flex-1 text-[1rem] leading-snug ${
                            rowMiss ? 'font-semibold text-[var(--coral)]' : 'text-[var(--ink)]'
                          }`}
                        >
                          {it.label}
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-1.5">
                          {opts.length === 2 ? (() => {
                            const selIdx = opts.indexOf(entry.v || '')
                            const toneCls =
                              selIdx === 0 ? ' tone-ok' : selIdx >= 0 && opts[selIdx] === bad ? ' tone-bad' : ''
                            return (
                              <div
                                className={`af-sw sm${selIdx < 0 ? ' empty' : ''}${toneCls}`}
                                style={{ '--sw-i': Math.max(selIdx, 0) } as React.CSSProperties}
                                role="radiogroup"
                                aria-label={it.label}
                              >
                                {opts.map((o, oi) => {
                                  const active = selIdx === oi
                                  return (
                                    <button
                                      key={o}
                                      type="button"
                                      role="radio"
                                      aria-checked={active}
                                      disabled={readOnly}
                                      onClick={() => setItem(it.k, { v: o })}
                                      className={active ? 'on' : ''}
                                    >
                                      <span>{o}</span>
                                    </button>
                                  )
                                })}
                              </div>
                            )
                          })() : (
                            opts.map((o, oi) => {
                              const active = entry.v === o
                              const tone = oi === 0 ? 'ok' : o === bad ? 'bad' : 'brand'
                              return (
                                <button
                                  key={o}
                                  type="button"
                                  disabled={readOnly}
                                  aria-pressed={active}
                                  onClick={(e) => {
                                    setItem(it.k, { v: o })
                                    popEl(e.currentTarget)
                                  }}
                                  className={`min-h-[2.75rem] min-w-[4.75rem] cursor-pointer rounded-full border-0 px-3.5 text-[0.9375rem] font-semibold transition active:scale-95 disabled:cursor-default ${pillBtnCls(active, tone)}`}
                                >
                                  {active && oi === 0 && '✓ '}
                                  {active && o === bad && '✕ '}
                                  {o}
                                </button>
                              )
                            })
                          )}
                        </div>
                      </div>
                      {showNote && (
                        <div className="pb-3">
                          <input
                            type="text"
                            disabled={readOnly}
                            value={entry.note || ''}
                            onChange={(e) => setItem(it.k, { note: e.target.value })}
                            placeholder={fd.noteOn ? `${fd.noteOn}時請填寫說明` : '備註說明'}
                            className={`af-input ${
                              rowBad && !entry.note
                                ? 'border-[var(--coral)] bg-[var(--coralbg)]/40'
                                : ''
                            }`}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })()}

        {/* 11. table */}
        {fd.type === 'table' && (() => {
          const cols = fd.cols || []
          const symCol = cols.find(isSymCol)

          if (fd.rows && fd.rows.length > 0) {
            const obj = (val && typeof val === 'object' ? val : {}) as Record<
              number,
              Record<string, unknown>
            >
            const setCell = (ri: number, ck: string, nv: unknown) => {
              setField(fd.k, { ...obj, [ri]: { ...(obj[ri] || {}), [ck]: nv } })
            }
            return (
              <div className="flex flex-col gap-2.5">
                {!readOnly && tickAllEnabled && symCol && (
                  <div>
                    <ActionPill sm>
                      <ActionPillBtn
                        variant="primary"
                        defaultOpen
                        icon={<Check className="size-4" />}
                        label={`空白的全部打 ${symCol.options?.[0]}`}
                        doneLabel="已填滿"
                        doneTick={tickCounts[`mx:${fd.k}`]}
                        onClick={() => {
                          const next = { ...obj }
                          fd.rows?.forEach((_, ri) => {
                            const row = { ...(next[ri] || {}) }
                            cols.filter(isSymCol).forEach((c) => {
                              if (!row[c.k] && c.options?.[0]) row[c.k] = c.options[0]
                            })
                            next[ri] = row
                          })
                          setField(fd.k, next)
                          bumpTick(`mx:${fd.k}`)
                        }}
                      />
                    </ActionPill>
                  </div>
                )}
                <div className="af-tbl-scroll af-tbl-cards rounded-2xl border border-[var(--line)]">
                  <table className="w-full border-collapse text-left text-[0.9375rem]">
                    <thead>
                      <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] text-[var(--mute)]">
                        <th className="px-4 py-3" />
                        {cols.map((c) => (
                          <th key={c.k} className="px-3 py-3 whitespace-nowrap">
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {fd.rows.map((rn, ri) => (
                        <tr key={rn}>
                          <td className="card-head px-4 py-2.5 font-semibold whitespace-nowrap">{rn}</td>
                          {cols.map((c) => (
                            <td key={c.k} data-label={c.label} className={`px-2.5 py-2${cardSpan(c)}`}>
                              {renderTableCell(fd, c, (obj[ri] || {})[c.k], ri, (nv) =>
                                setCell(ri, c.k, nv),
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          }

          const arr = Array.isArray(val) && val.length ? (val as Record<string, unknown>[]) : [{}]
          const setCell = (ri: number, ck: string, nv: unknown) => {
            const next = arr.map((r, i) => (i === ri ? { ...r, [ck]: nv } : r))
            setField(fd.k, next)
          }
          return (
            <div className="flex flex-col gap-2.5">
              <div className="af-tbl-scroll af-tbl-cards rounded-2xl border border-[var(--line)]">
                <table className="w-full border-collapse text-left text-[0.9375rem]">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] text-[var(--mute)]">
                      {cols.map((c) => (
                        <th key={c.k} className="px-3 py-3 whitespace-nowrap">
                          {c.label}
                        </th>
                      ))}
                      {!readOnly && <th className="w-14 px-2 py-3" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {arr.map((row, ri) => (
                      <tr key={ri}>
                        {cols.map((c) => (
                          <td key={c.k} data-label={c.label} className={`px-2.5 py-2${cardSpan(c)}`}>
                            {renderTableCell(fd, c, row[c.k], ri, (nv) => setCell(ri, c.k, nv))}
                          </td>
                        ))}
                        {!readOnly && (
                          <td className="card-head px-2 py-2 text-right">
                            <span className="card-no">第 {ri + 1} 列</span>
                            <button
                              type="button"
                              aria-label="刪除這列"
                              onClick={() => {
                                const next = arr.filter((_, i) => i !== ri)
                                setField(fd.k, next.length ? next : [{}])
                              }}
                              className="grid size-10 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--mute)] hover:bg-[var(--coralbg)] hover:text-[var(--coral)]"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!readOnly && (
                <div>
                  <ActionPill sm>
                    <ActionPillBtn
                      defaultOpen
                      icon={<Plus className="size-4" />}
                      label="加一列"
                      onClick={() => setField(fd.k, [...arr, {}])}
                    />
                  </ActionPill>
                </div>
              )}
            </div>
          )
        })()}

        {/* 12. default text */}
        {(!fd.type || fd.type === 'text') && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode={fd.digits ? 'numeric' : undefined}
              maxLength={fd.maxLen}
              disabled={readOnly}
              value={String(val ?? '')}
              onChange={(e) => setField(fd.k, e.target.value)}
              className="af-input"
            />
            {fd.unit && <span className="shrink-0 text-[0.9375rem] text-[var(--mute)]">{fd.unit}</span>}
          </div>
        )}

        {ruleErr && (
          <div role="alert" className="text-[0.875rem] font-semibold text-[var(--coral)]">
            ！{ruleErr}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {schema.sections.map((sec, si) => {
        const visible = sec.fields.some((fd) => isFieldShown(fd, data))
        if (!visible) return null
        return (
          <section
            key={`${sec.title}-${si}`}
            className="rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm sm:p-6"
          >
            <h3 className="m-0 mb-5 text-[1.25rem] font-bold text-[var(--ink)]">{sec.title}</h3>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {sec.fields.map((fd) => renderField(fd))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
