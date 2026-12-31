import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { safeHref } from '@/api/client'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { Flip, Ic, Opt } from '@/components/ui/kit'
import { fullDay } from '@/lib/format'
import {
  badOptionOf,
  fieldRuleMessage,
  isBlankRow,
  isEmptyVal,
  isFieldRequired,
  isFieldShown,
  isSymCol,
  isTapCol,
  posId,
  tableRows,
  type FieldDef,
  type FormSchema,
  type RecordData,
  type TableCol,
  type TableRow,
} from '@/schemas/formSchema'
import { valueText } from './flow'

export interface UploadedFile {
  id?: string
  name: string
  url: string
}

/** 審核的人退回時，每一格旁邊有「要改這裡」 */
export interface Marking {
  marks: Record<string, string>
  showErr: boolean
  onToggle: (pos: string) => void
  onText: (pos: string, text: string) => void
}

interface DynamicFormRendererProps {
  schema: FormSchema
  data: RecordData
  readOnly: boolean
  today: string
  allReq?: boolean
  tickAllEnabled?: boolean
  staff?: { name: string; title: string }[]
  selectedFieldKey?: string | null
  /** 位置代號 → 錯誤訊息 */
  errs?: Map<string, string>
  /** 位置代號 → 退回的意見 */
  notes?: Map<string, { by: string; text: string }>
  /** 這次送審改過的位置 */
  changed?: Set<string>
  marking?: Marking
  /** 對話框裡和審核頁右側不用再包一層卡片 */
  flat?: boolean
  onChange: (next: RecordData) => void
  onUploadFile?: (fieldKey: string, files: FileList) => Promise<void>
}

type Entry = { v?: string; note?: string }

export function DynamicFormRenderer(props: DynamicFormRendererProps) {
  const { schema, data, flat } = props
  return (
    <div className="col">
      {schema.sections.map((sec, si) => {
        const list = sec.fields.filter((fd) => isFieldShown(fd, data))
        if (!list.length) return null
        // 只有一個欄位的區塊：欄位名稱和標題一樣就不再寫一次，不一樣的當成小字說明
        const solo = list.length > 1 ? undefined : list[0].label.trim() === sec.title.trim() ? 'twin' : 'one'
        return (
          <section key={`${sec.title}-${si}`} id={`sec-${si}`} className={`sec ${flat ? '' : 'card'} ${solo ? `solo ${solo}` : ''}`}>
            <h2 className="t2">{sec.title}</h2>
            <div className="fields">
              {list.map((fd) => (
                <Field key={fd.k} {...props} fd={fd} solo={solo} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

type FieldProps = DynamicFormRendererProps & { fd: FieldDef; solo?: 'twin' | 'one' }

/** 選項又少又短（是／否、男／女）就不用佔一整行 */
const shortOpts = (options: string[] = []) =>
  options.length <= 3 && options.reduce((n, o) => n + o.length * 1.0625 + 2.75, 0) <= 15

/* ---------- 每一格旁邊的東西：錯誤、退回意見、這次改過、要改這裡 ---------- */
function ErrLine({ id, msg }: { id?: string; msg?: string }) {
  if (!msg) return null
  return (
    <p className="err" id={id}>
      <Ic n="warn" />
      <span>{msg}</span>
    </p>
  )
}

function Note({ n, at }: { n?: { by: string; text: string }; at?: string }) {
  if (!n) return null
  return (
    <p className="cmt">
      <Ic n="undo" />
      <span>
        {at && `${at}，`}
        <b>{n.by}：</b>
        {n.text}
      </span>
    </p>
  )
}

function Changed({ on }: { on?: boolean }) {
  if (!on) return null
  return (
    <span className="chg">
      <Ic n="pen" />
      這次改過
    </span>
  )
}

function MarkHere({ marking, pos, label }: { marking?: Marking; pos: string; label: string }) {
  if (!marking) return null
  const on = pos in marking.marks
  const empty = on && marking.showErr && !marking.marks[pos].trim()
  return (
    <div className="mk">
      <button
        type="button"
        className="btn quiet"
        aria-pressed={on}
        aria-label={`${label}：要改這裡`}
        onClick={() => marking.onToggle(pos)}
      >
        <Ic n={on ? 'ok' : 'pen'} />
        要改這裡
      </button>
      {on && (
        <>
          <input
            className="in"
            data-mark={pos}
            value={marking.marks[pos]}
            maxLength={200}
            placeholder="寫要改什麼"
            aria-label={`${label}要改什麼`}
            aria-invalid={empty}
            onChange={(e) => marking.onText(pos, e.target.value)}
          />
          {empty && <ErrLine msg="請寫要改什麼" />}
        </>
      )}
    </div>
  )
}

/* ---------- 一般欄位 ---------- */
function Field(p: FieldProps) {
  const { fd, data, today, allReq, staff = [], readOnly, errs, notes, changed, marking, selectedFieldKey, onChange } = p
  if (fd.type === 'checklist') return <Checklist {...p} />
  if (fd.type === 'table') return <TableField {...p} />

  const val = data[fd.k]
  const set = (v: unknown) => onChange({ ...data, [fd.k]: v })
  const live = readOnly ? '' : fieldRuleMessage(fd, val, today)
  const msg = errs?.get(fd.k) || live
  const id = `f-${fd.k}`
  const errId = msg ? `e-${fd.k}` : undefined
  const wide =
    fd.wide ||
    ['textarea', 'files', 'note', 'checks'].includes(fd.type || 'text') ||
    (fd.type === 'radio' && !shortOpts(fd.options)) ||
    (fd.type === 'staff' && fd.multi)
  const cls = `f ${wide ? 'wide' : fd.type === 'radio' ? 'mid' : ''} ${msg ? 'has-err' : ''} ${selectedFieldKey === fd.k ? 'sel' : ''}`
  const at = { 'data-field-key': fd.k, 'data-pos': fd.k }
  const tag = isFieldRequired(fd, allReq) && !readOnly && <small>必填</small>
  const hintId = fd.hint && !readOnly ? `h-${fd.k}` : undefined
  const hint = hintId && (
    <p className="hint" id={hintId}>
      {fd.hint}
    </p>
  )
  const descId = [hintId, errId].filter(Boolean).join(' ') || undefined
  const note = !readOnly && <Note n={notes?.get(fd.k)} />

  if (fd.type === 'note') {
    return (
      <div className={cls} {...at}>
        {fd.label && <p className="lab">{fd.label}</p>}
        <p className="hint" style={{ margin: 0 }}>
          {fd.text || ''}
        </p>
      </div>
    )
  }

  if (readOnly) {
    return (
      <div className={cls} {...at}>
        <div className="note">
          <span className="name">{fd.label}</span>
          <Changed on={changed?.has(fd.k)} />
        </div>
        {fd.type === 'files' && !isEmptyVal(val) ? (
          <FileList files={val as UploadedFile[]} />
        ) : (
          <div className="val">{valueText(val, fd)}</div>
        )}
        <MarkHere marking={marking} pos={fd.k} label={fd.label} />
      </div>
    )
  }

  const group = (inner: ReactNode) => (
    <fieldset className={cls} aria-describedby={descId} {...at}>
      <legend className="lab">
        <span className="name">{fd.label}</span>
        {tag}
      </legend>
      {note}
      {inner}
      {hint}
      <ErrLine id={errId} msg={msg} />
    </fieldset>
  )
  const picks = (options: string[]) => {
    const cur = Array.isArray(val) ? (val as string[]) : []
    return (
      <div className="opts">
        {options.map((o) => (
          <Opt
            key={o}
            type="checkbox"
            name={id}
            value={o}
            checked={cur.includes(o)}
            onChange={(on) => set(options.filter((x) => (x === o ? on : cur.includes(x))))}
          />
        ))}
      </div>
    )
  }

  if (fd.type === 'radio') {
    if (fd.options?.length === 2) return group(<Flip name={id} value={val} options={fd.options} onChange={set} />)
    return group(
      <div className="opts">
        {(fd.options || []).map((o) => (
          <Opt key={o} type="radio" name={id} value={o} checked={val === o} onChange={() => set(o)} />
        ))}
      </div>,
    )
  }
  if (fd.type === 'checks') return group(picks(fd.options || []))
  if (fd.type === 'staff' && fd.multi) return group(picks(staff.map((s) => s.name)))

  if (fd.type === 'files') {
    const list = Array.isArray(val) ? (val as UploadedFile[]) : []
    return group(
      <>
        {list.length > 0 && <FileList files={list} onRemove={(i) => set(list.filter((_, x) => x !== i))} />}
        {p.onUploadFile && (
          <label className="btn" style={{ width: 'max-content' }}>
            <Ic n="plus" />
            加照片或 PDF
            <input
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp,application/pdf"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) void p.onUploadFile?.(fd.k, e.target.files)
                e.target.value = ''
              }}
            />
          </label>
        )}
        <p className="hint">每個檔案 10 MB 以內</p>
      </>,
    )
  }

  const a11y = { id, 'aria-invalid': !!msg, 'aria-describedby': descId }
  let control: ReactNode
  if (fd.type === 'textarea') {
    control = (
      <textarea {...a11y} className="in" maxLength={fd.maxLen} value={String(val ?? '')} onChange={(e) => set(e.target.value)} />
    )
  } else if (fd.type === 'date' || fd.type === 'time') {
    control = <DateTimePicker id={id} kind={fd.type} value={String(val ?? '')} onChange={set} ariaLabel={fd.label} />
  } else if (fd.type === 'select' || fd.type === 'staff') {
    const options =
      fd.type === 'staff'
        ? staff.map((s) => [s.name, s.title ? `${s.name}（${s.title}）` : s.name])
        : (fd.options || []).map((o) => [o, o])
    const cur = String(val ?? '')
    // 已離職或改過的選項也要看得到，不能默默變成空白
    if (cur && !options.some(([v]) => v === cur)) options.unshift([cur, cur])
    control = (
      <select {...a11y} className="in" value={cur} onChange={(e) => set(e.target.value)}>
        <option value="">請選</option>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    )
  } else if (fd.type === 'number') {
    control = (
      <input
        {...a11y}
        className="in tabular-nums"
        type="number"
        inputMode={fd.int ? 'numeric' : 'decimal'}
        step={fd.int ? '1' : 'any'}
        value={val == null ? '' : String(val)}
        onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))}
      />
    )
  } else {
    control = (
      <input
        {...a11y}
        className="in"
        type="text"
        inputMode={fd.digits ? 'numeric' : undefined}
        maxLength={fd.maxLen}
        autoComplete="off"
        value={String(val ?? '')}
        onChange={(e) => set(e.target.value)}
      />
    )
  }
  return (
    <div className={cls} {...at}>
      <label className="lab" htmlFor={id}>
        <span className="name">{fd.label}</span>
        {tag}
      </label>
      {note}
      {fd.unit ? (
        <div className="unit">
          {control}
          <span>{fd.unit}</span>
        </div>
      ) : (
        control
      )}
      {hint}
      <ErrLine id={errId} msg={msg} />
    </div>
  )
}

function FileList({ files, onRemove }: { files: UploadedFile[]; onRemove?: (i: number) => void }) {
  return (
    <ul className="files">
      {files.map((f, i) => {
        const href = safeHref(f.url)
        return (
          <li key={`${f.url}-${i}`}>
            {href ? (
              <a className="link" href={href} target="_blank" rel="noopener noreferrer">
                {f.name}
              </a>
            ) : (
              <span>{f.name}</span>
            )}
            {onRemove && (
              <button type="button" className="btn quiet" aria-label={`移除 ${f.name}`} onClick={() => onRemove(i)}>
                移除
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/* ---------- 檢查表 ---------- */
function Checklist({
  fd,
  data,
  readOnly,
  allReq,
  tickAllEnabled = true,
  errs,
  notes,
  changed,
  marking,
  selectedFieldKey,
  onChange,
}: FieldProps) {
  const val = data[fd.k]
  const map = (val && typeof val === 'object' ? val : {}) as Record<string, Entry>
  const opts = fd.options?.length ? fd.options : ['正常', '異常']
  const bad = badOptionOf(fd)
  const items = fd.items || []
  const setItem = (k: string, patch: Entry) => onChange({ ...data, [fd.k]: { ...map, [k]: { ...map[k], ...patch } } })
  const left = items.some((it) => !map[it.k]?.v)
  // 好幾項連著同一個分類，分類只在最上面寫一次
  const grouped = items.some((it, i) => it.g && it.g === items[i + 1]?.g)

  return (
    <div
      className={`f wide ${selectedFieldKey === fd.k ? 'sel' : ''}`}
      data-field-key={fd.k}
      data-pos={fd.k}
      role="group"
      aria-label={fd.label}
    >
      <div className="ckhead">
        <p className="lab">
          <span className="name">{fd.label}</span>
          {isFieldRequired(fd, allReq) && !readOnly && <small>必填</small>}
        </p>
        {!readOnly && tickAllEnabled && left && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              onChange({
                ...data,
                [fd.k]: Object.fromEntries([
                  ...Object.entries(map),
                  ...items.map((it) => [it.k, { ...map[it.k], v: map[it.k]?.v || opts[0] }]),
                ]),
              })
            }
          >
            沒選的都填「{opts[0]}」
          </button>
        )}
      </div>
      {fd.hint && !readOnly && <p className="hint lead">{fd.hint}</p>}
      {items.map((it, i) => {
        const pos = posId(fd.k, it.k)
        const x = map[it.k] || {}
        const isBad = x.v === bad
        const msg = errs?.get(pos)
        const n = readOnly ? undefined : notes?.get(pos)
        const name = [it.g, it.label].filter(Boolean).join(' ')
        const askNote = !readOnly && (isBad || !!x.note)
        const item = (
          <div
            key={it.k}
            className={`ck ${msg ? 'has-err' : ''}`}
            data-pos={pos}
            role={readOnly ? undefined : 'radiogroup'}
            aria-label={readOnly ? undefined : name}
          >
            <div>
              {it.g && !grouped ? (
                <>
                  <b>
                    {it.g}
                    <Changed on={changed?.has(pos)} />
                  </b>
                  {it.label}
                </>
              ) : (
                <>
                  {it.label}
                  <Changed on={changed?.has(pos)} />
                </>
              )}
            </div>
            {readOnly ? (
              <span className={`st ${isBad ? 'bad' : x.v === opts[0] ? 'ok' : ''}`}>
                {x.v && (isBad || x.v === opts[0]) && <Ic n={isBad ? 'warn' : 'ok'} />}
                {x.v || '沒有填'}
              </span>
            ) : opts.length === 2 ? (
              <Flip name={`f-${pos}`} value={x.v} options={opts} bad={bad} onChange={(v) => setItem(it.k, { v })} />
            ) : (
              <div className="opts">
                {opts.map((o) => (
                  <Opt
                    key={o}
                    type="radio"
                    name={`f-${pos}`}
                    value={o}
                    checked={x.v === o}
                    tone={o === bad ? 'no' : undefined}
                    onChange={() => setItem(it.k, { v: o })}
                  />
                ))}
              </div>
            )}
            {readOnly && x.note && <div className="more val">{x.note}</div>}
            {askNote && (
              <div className="more">
                <label className="lab" htmlFor={`n-${pos}`}>
                  {isBad ? `${bad}的原因` : '說明'}
                  {isBad && fd.noteOn && <small>必填</small>}
                </label>
                <input
                  id={`n-${pos}`}
                  className="in"
                  type="text"
                  autoComplete="off"
                  value={x.note || ''}
                  aria-invalid={!!msg}
                  aria-describedby={msg ? `e-${pos}` : undefined}
                  onChange={(e) => setItem(it.k, { note: e.target.value })}
                />
              </div>
            )}
            {msg && (
              <div className="more">
                <ErrLine id={`e-${pos}`} msg={msg} />
              </div>
            )}
            {n && (
              <div className="more">
                <Note n={n} />
              </div>
            )}
            {marking && (
              <div className="more">
                <MarkHere marking={marking} pos={pos} label={name} />
              </div>
            )}
          </div>
        )
        if (!grouped || !it.g || it.g === items[i - 1]?.g) return item
        return (
          <Fragment key={it.k}>
            <p className="ckg" aria-hidden="true">
              {it.g}
            </p>
            {item}
          </Fragment>
        )
      })}
    </div>
  )
}

/* ---------- 表格 ---------- */
const NO_MARK = /^[×✕✗Xx]$/
const YES_MARK = /^[✓✔Vv]$/
const markIcon = (v: string) => (YES_MARK.test(v) ? <Ic n="ok" /> : NO_MARK.test(v) ? <Ic n="x" /> : v)

/** 手機的卡片一行分成 6 份：每一欄要佔幾份 */
function phoneSpans(cols: TableCol[], allNum: boolean): number[] {
  const kind = (c: TableCol) => {
    if (isTapCol(c) || allNum) return 'tap'
    return c.type === 'number' || c.type === 'time' ? 'short' : 'long'
  }
  const out: number[] = []
  for (let i = 0; i < cols.length; ) {
    const k = kind(cols[i])
    let n = 1
    while (i + n < cols.length && kind(cols[i + n]) === k) n++
    for (let x = 0; x < n; x++) {
      if (k === 'tap') out.push(n === 1 ? 6 : n === 2 || n === 4 ? 3 : 2)
      else out.push(k === 'short' && n % 2 === 0 ? 3 : 6)
    }
    i += n
  }
  return out
}

/** 寬螢幕的卡片一行放幾格：行數最少，最後一行也盡量排滿 */
const perLine = (n: number, max: number) => Math.ceil(n / Math.ceil(n / max))

/** 放不下就改成一列一張卡：先估寬度，畫出來還是太寬就換 */
function useCards(need: number, force: boolean) {
  const ref = useRef<HTMLTableElement>(null)
  const [tooWide, setTooWide] = useState(0)
  useLayoutEffect(() => {
    const table = ref.current
    const box = table?.parentElement
    if (!table || !box) return
    const fit = () => {
      const w = box.clientWidth
      setTooWide((prev) => {
        if (prev) return w > prev + 8 ? 0 : prev
        return table.offsetWidth > w + 1 ? w : 0
      })
    }
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    return () => ro.disconnect()
  }, [])
  return { ref, cards: force || need > 670 || tooWide > 0 }
}

function TableField({
  fd,
  data,
  readOnly,
  allReq,
  tickAllEnabled = true,
  errs,
  notes,
  changed,
  marking,
  selectedFieldKey,
  onChange,
}: FieldProps) {
  const cols = fd.cols || []
  const fixed = !!fd.rows?.length
  const taps = cols.filter(isTapCol)
  const syms = cols.filter(isSymCol)
  const allNum = cols.length > 0 && cols.every((c) => c.type === 'number')
  const need = cols.reduce(
    (n, c) => n + (isTapCol(c) ? 66 : c.type === 'date' ? 170 : c.type === 'number' ? 80 : 130),
    fixed ? 90 : 160,
  )
  const { ref, cards } = useCards(need, !!marking)
  const spans = phoneSpans(cols, allNum)
  const hasDate = cols.some((c) => c.type === 'date')
  const n = cols.length
  const [c1, c2, c3] = (allNum ? [4, 5, 6] : [hasDate ? 2 : 3, 3, 4]).map((max) => perLine(n, max))
  /** 最後一格是文字（多半是備註）就把那一行剩下的位置補滿 */
  const fill = (c: number) => c - ((n - 1) % c)
  const grid = { '--n': n, '--c1': c1, '--c2': c2, '--c3': c3, '--e1': fill(c1), '--e2': fill(c2), '--e3': fill(c3) } as CSSProperties

  const val = data[fd.k]
  const real = tableRows(fd, val)
  const rows = real.length || fixed || readOnly ? real : [{ id: '0', name: '第 1 筆', row: {} as TableRow }]
  const write = (next: TableRow[]) => onChange({ ...data, [fd.k]: next })
  const setRow = (i: number, row: TableRow) =>
    fixed
      ? onChange({ ...data, [fd.k]: { ...((val as object) || {}), [i]: row } })
      : write(rows.map((r, x) => (x === i ? row : r.row)))
  const fillRow = (row: TableRow): TableRow => ({
    ...row,
    ...Object.fromEntries(syms.filter((c) => isEmptyVal(row[c.k])).map((c) => [c.k, c.options![0]])),
  })
  const filled = rows.reduce((n, r) => n + taps.filter((c) => !isEmptyVal(r.row[c.k])).length, 0)
  const total = rows.length * taps.length
  const first = syms[0]?.options?.[0] || '✓'
  const canFill = !readOnly && fixed && tickAllEnabled && syms.length > 0
  const msg = errs?.get(fd.k)

  const cell = (c: TableCol, ci: number, i: number, name: string, row: TableRow) => {
    const span = { '--s': spans[ci] } as CSSProperties
    const v = row[c.k] == null ? '' : String(row[c.k])
    const label = `${name}，${c.label}`
    const put = (nv: unknown) => setRow(i, { ...row, [c.k]: nv })
    if (isTapCol(c)) {
      const opts = c.options || []
      const at = opts.indexOf(v)
      const sym = isSymCol(c)
      const tone = at < 0 && !v ? '' : sym && (NO_MARK.test(v) || at > 0) ? 'n' : 'y'
      if (readOnly) {
        return (
          <td key={c.k} className="tap" style={span}>
            <span className={`tick ${tone === 'n' ? 'n' : ''}`}>
              <span className="cl">{c.label}</span>
              {v ? markIcon(v) : '—'}
              <span className="sr-only">{v || '沒有填'}</span>
            </span>
          </td>
        )
      }
      return (
        <td key={c.k} className="tap" style={span}>
          <button
            type="button"
            className={`tick ${tone}`}
            aria-label={`${label}：${v || '還沒填'}`}
            onClick={() => put(at + 1 < opts.length ? opts[at + 1] : '')}
          >
            <span className="cl">{c.label}</span>
            {markIcon(v)}
          </button>
        </td>
      )
    }
    const cls = allNum
      ? 'num'
      : `wide ${c.type === 'date' ? 'day' : ''} ${ci === n - 1 && (c.type || 'text') === 'text' ? 'last' : ''}`
    const cl = (
      <span className="cl" aria-hidden="true">
        {c.label}
      </span>
    )
    if (readOnly) {
      return (
        <td key={c.k} className={`${cls} ${v ? '' : 'blank'}`} style={span}>
          {v && cl}
          {c.type === 'date' ? fullDay(v) : v}
        </td>
      )
    }
    return (
      <td key={c.k} className={cls} style={span}>
        {cl}
        {c.type === 'select' ? (
          <select className="in" aria-label={label} value={v} onChange={(e) => put(e.target.value)}>
            <option value="">請選</option>
            {(c.options || []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ) : c.type === 'date' || c.type === 'time' ? (
          <DateTimePicker kind={c.type} value={v} onChange={put} ariaLabel={label} />
        ) : (
          <input
            className="in"
            type={c.type === 'number' ? 'number' : 'text'}
            inputMode={c.type === 'number' ? (c.int ? 'numeric' : 'decimal') : c.digits ? 'numeric' : undefined}
            step={c.type === 'number' ? (c.int ? '1' : 'any') : undefined}
            maxLength={c.maxLen}
            autoComplete="off"
            aria-label={label}
            value={v}
            onChange={(e) => put(e.target.value)}
          />
        )}
      </td>
    )
  }

  const twoWay = syms.some((c) => (c.options?.length || 0) > 1)
  return (
    <div
      className={`f wide ${cards ? 'cards' : ''} ${taps.length ? 'tapy' : ''} ${selectedFieldKey === fd.k ? 'sel' : ''}`}
      data-field-key={fd.k}
      data-pos={fd.k}
      role="group"
      aria-label={fd.label}
    >
      <div className="ckhead">
        <p className="lab">
          <span className="name">{fd.label}</span>
          <Changed on={changed?.has(fd.k)} />
          {isFieldRequired(fd, allReq) && !readOnly && <small>必填</small>}
        </p>
        {canFill && filled < total && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              onChange({ ...data, [fd.k]: Object.fromEntries(rows.map((r, i) => [i, fillRow(r.row)])) })
            }
          >
            空白的都填 {first}
          </button>
        )}
      </div>
      {!readOnly && (taps.length > 0 || fd.hint) && (
        <p className="hint lead">
          {fd.hint}
          {syms.length > 0 &&
            (twoWay ? '點一下是 ✓，再點一下是 ×，第三下清掉。' : `點一下打 ${first}，再點一下清掉。`)}
          {fixed && taps.length > 0 && `已填 ${filled}／${total} 格`}
        </p>
      )}
      {!readOnly && <Note n={notes?.get(fd.k)} />}
      {!readOnly && (
        <div className="rownotes">
          {rows.map((r) => (
            <Note key={r.id} n={notes?.get(posId(fd.k, r.id))} at={r.name} />
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="val">沒有填</p>
      ) : (
        <table className="tbl" ref={ref} style={grid}>
          <thead>
            <tr>
              <th className="l">
                <span className="sr-only">列</span>
              </th>
              {cols.map((c) => (
                <th key={c.k} className={isTapCol(c) ? '' : 'l'}>
                  {c.label}
                </th>
              ))}
              {!fixed && !readOnly && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const pos = posId(fd.k, r.id)
              const bad = errs?.get(pos)
              return (
                // 用順序當 key：存檔時補上列代號，正在打字的那一格不會被換掉
                <tr key={i} data-pos={pos} className={bad ? 'has-err' : ''}>
                  <th scope="row">
                    <span>
                      {r.name}
                      <Changed on={changed?.has(pos)} />
                      {bad && <ErrLine msg={bad} />}
                      {!readOnly && <Note n={notes?.get(pos)} />}
                    </span>
                    {canFill && syms.some((c) => isEmptyVal(r.row[c.k])) && (
                      <button
                        type="button"
                        className="btn quiet"
                        aria-label={`${r.name}空白的都填 ${first}`}
                        onClick={() => setRow(i, fillRow(r.row))}
                      >
                        空白填 {first}
                      </button>
                    )}
                  </th>
                  {cols.map((c, ci) => cell(c, ci, i, r.name, r.row))}
                  {!fixed && !readOnly && (
                    <td className="del">
                      {(rows.length > 1 || !isBlankRow(fd, r.row)) && (
                        <button
                          type="button"
                          className="btn quiet"
                          aria-label={`刪掉${r.name}`}
                          onClick={() => write(rows.filter((_, x) => x !== i).map((x) => x.row))}
                        >
                          刪掉
                        </button>
                      )}
                    </td>
                  )}
                  {marking && (
                    <td className="rm">
                      <MarkHere marking={marking} pos={pos} label={r.name} />
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {!fixed && !readOnly && (
        <button
          type="button"
          className="btn"
          style={{ marginTop: 12 }}
          onClick={() => write([...rows.map((r) => r.row), {}])}
        >
          <Ic n="plus" />
          加一筆
        </button>
      )}
      <ErrLine msg={msg} />
      {rows.length === 0 && <MarkHere marking={marking} pos={fd.k} label={fd.label} />}
    </div>
  )
}
