import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiCall, errorCode, formatError } from '@/api/client'
import type { DutiesPageData, FormConfigItem } from '@/api/types'
import { Ask, Err, Search, Seg } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { names } from '@/lib/format'
import { useWide } from '@/lib/useRoute'
import { parseUnitList } from './units'

/** 誰審：照職務（換人當就跟著換），或直接指定同仁。兩邊勾的都留著，存的時候只算 by 那一邊 */
export interface Who {
  by: 'duty' | 'staff'
  duties: string[]
  /** 員工列號 */
  rows: number[]
}
export const NOBODY: Who = { by: 'duty', duties: [], rows: [] }

/** 這張表現在怎麼設定 */
export function whoOf(f: FormConfigItem, data?: DutiesPageData): Who {
  const staff = !!f.assign?.review.trim()
  return {
    by: staff ? 'staff' : 'duty',
    duties: parseUnitList(f.sup),
    rows: staff ? (data?.staff || []).filter((a) => f.reviewers.includes(a.name)).map((a) => a.row) : [],
  }
}
/** 存進「督促協助單位」和「指派」的文字；指定同仁時督促單位照原本的 */
export function whoText(w: Who, sup: string, tokens: (row: number) => string) {
  return w.by === 'duty' ? { sup: w.duties.join('、'), review: '' } : { sup, review: w.rows.map(tokens).filter(Boolean).join('、') }
}
const picks = (w: Who) => (w.by === 'duty' ? w.duties : w.rows)
const keyOf = (w: Who) => JSON.stringify([w.by, [...picks(w)].sort()])

/** 選好之後實際會是誰審；沒有審核權的人，後端不會算 */
function peopleOf(w: Who, data?: DutiesPageData): string[] {
  const rows = w.by === 'staff' ? w.rows : (data?.duties || []).filter((d) => w.duties.includes(d.title)).flatMap((d) => d.people)
  return (data?.staff || []).filter((a) => a.canReview && rows.includes(a.row)).map((a) => a.name)
}

/** 勾職務或勾人。只列有審核權的，勾了才有用 */
function WhoPick({ who, data, disabled, onChange }: { who: Who; data?: DutiesPageData; disabled?: boolean; onChange: (w: Who) => void }) {
  const can = (data?.staff || []).filter((a) => a.canReview)
  const duty = who.by === 'duty'
  // 有好幾個院區時，每個院區各由自己的人審，要看得出是哪一院區的
  const many = new Set(can.map((a) => a.campus)).size > 1
  const holders = (rows: number[]) => can.filter((a) => rows.includes(a.row)).map((a) => (many && a.campus ? `${a.name}（${a.campus}）` : a.name))
  const list = duty
    ? (data?.duties || [])
        .map((d) => ({ key: d.title, name: d.title, sub: holders(d.people).join('、') }))
        .filter((d) => d.sub || who.duties.includes(d.name))
        .map((d) => ({ ...d, on: who.duties.includes(d.name), sub: d.sub || '現在沒有人能審' }))
    : can.map((a) => ({ key: String(a.row), name: a.name, sub: [a.title, a.campus].filter(Boolean).join('・'), on: who.rows.includes(a.row) }))
  const flip = <T,>(l: T[], x: T, on: boolean) => (on ? [...l, x] : l.filter((y) => y !== x))

  return (
    <>
      <Seg
        label="審核人怎麼選"
        value={who.by}
        options={[
          ['duty', '照職務'],
          ['staff', '指定同仁'],
        ]}
        onChange={(v) => onChange({ ...who, by: v as Who['by'] })}
      />
      <p className="sub">{duty ? '職務換人時，審核人會跟著換。' : '不管職務換誰，都由勾選的人審核。'}</p>
      <ul className="plist bulk who-list" aria-label={duty ? '職務' : '同仁'}>
        {list.map((x) => (
          <li key={x.key}>
            <label className="prow">
              <input
                type="checkbox"
                checked={x.on}
                disabled={disabled}
                onChange={(e) =>
                  onChange(
                    duty
                      ? { ...who, duties: flip(who.duties, x.key, e.target.checked) }
                      : { ...who, rows: flip(who.rows, Number(x.key), e.target.checked) },
                  )
                }
              />
              <span>
                <b>{x.name}</b>
                <span className="sub">{x.sub}</span>
              </span>
            </label>
          </li>
        ))}
        {!list.length && <li>{data ? '目前沒有人有審核權。' : '讀取名單中…'}</li>}
      </ul>
      <p className="sub">沒列出的人還沒有審核權，要到「職位權限」開。</p>
    </>
  )
}

/** 表單設定、新增項次視窗裡的「審核人」：寫出現在是誰，按「更改」再選。跟著那個視窗一起儲存 */
export function ReviewerField({
  now,
  mine,
  reviewers,
  data,
  onChange,
}: {
  /** 原本的設定 */
  now: Who
  /** 這次改成的；還沒改是 null */
  mine: Who | null
  /** 原本實際的審核人（後端算好的） */
  reviewers: string[]
  data?: DutiesPageData
  onChange: (w: Who) => void
}) {
  const [draft, setDraft] = useState<Who | null>(null)
  const who = mine ?? now
  const list = mine ? peopleOf(mine, data) : reviewers
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <b className="block text-[0.9375rem]">審核人</b>
        <span className="text-[0.9375rem] text-[var(--mute)]">
          {list.length ? list.join('、') : '還沒選，會由主任審核'}
          {list.length > 0 && (who.by === 'staff' ? '（指定）' : who.duties.length > 0 && `（${who.duties.join('、')}）`)}
        </span>
      </div>
      <button type="button" className="btn shrink-0" onClick={() => setDraft(who)}>
        更改
      </button>
      {draft &&
        createPortal(
          // data-find：在這裡面勾選不算改過外面那個視窗，按「好」才算
          <div data-find="">
            <Ask
              title="改審核人"
              onClose={() => setDraft(null)}
              foot={
                <>
                  <button type="button" className="btn" onClick={() => setDraft(null)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn go"
                    data-edit=""
                    disabled={!peopleOf(draft, data).length}
                    onClick={() => {
                      onChange(draft)
                      setDraft(null)
                    }}
                  >
                    好
                  </button>
                </>
              }
            >
              <WhoPick who={draft} data={data} onChange={setDraft} />
            </Ask>
          </div>,
          document.body,
        )}
    </div>
  )
}

const letterOf = (f: FormConfigItem) => f.item.trim().charAt(0).toUpperCase()

/** 改審核人：一張（從清單點審核人）或勾好很多張，一次換掉 */
export function ReviewersWindow({
  forms,
  start,
  q: q0,
  data,
  onStale,
  onSaved,
  onClose,
}: {
  /** 可以選的表。存的時候別人先改過，這份會換成最新的 */
  forms: FormConfigItem[]
  /** 從哪一張點進來的；沒有就先勾表單 */
  start?: string
  /** 清單上正在搜尋的字 */
  q: string
  data?: DutiesPageData
  onStale: () => Promise<void>
  onSaved: (next: FormConfigItem[]) => void
  onClose: () => void
}) {
  const wide = useWide()
  const [step, setStep] = useState<'forms' | 'who'>(start ? 'who' : 'forms')
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(start ? [start] : []))
  const [q, setQ] = useState(start ? '' : q0)
  const [letter, setLetter] = useState('')
  const [by, setBy] = useState('')
  /** 自己選的；還沒動過就跟著勾的表單 */
  const [mine, setMine] = useState<Who | null>(null)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)

  // 試算表可能有兩列序號相同：只認第一列，和後端一樣
  const all = useMemo(() => [...new Map([...forms].reverse().map((f) => [f.no, f])).values()].reverse(), [forms])
  const chosen = all.filter((f) => picked.has(f.no))
  const nows = chosen.map((f) => whoOf(f, data))
  const mixed = new Set(nows.map(keyOf)).size > 1
  const now = !mixed && nows[0] ? nows[0] : NOBODY
  const who = mine ?? now
  const next = peopleOf(who, data)
  const changed = mixed || keyOf(who) !== keyOf(now)
  const n = chosen.length

  const kw = q.trim().toLowerCase()
  const shown = all.filter(
    (f) =>
      (!letter || letterOf(f) === letter) &&
      (!by || f.reviewers.includes(by)) &&
      (!kw || [f.no, f.item, f.name, ...f.cycles, ...f.assignees, ...f.reviewers].join(' ').toLowerCase().includes(kw)),
  )
  const shownOn = shown.filter((f) => picked.has(f.no)).length
  const count = (of: (f: FormConfigItem) => string[]) => {
    const m = new Map<string, number>()
    all.forEach((f) => of(f).forEach((x) => m.set(x, (m.get(x) || 0) + 1)))
    return [...m]
  }
  const letters = count((f) => (letterOf(f) ? [letterOf(f)] : [])).sort((a, b) => a[0].localeCompare(b[0]))
  const people = count((f) => f.reviewers).sort((a, b) => b[1] - a[1])
  const tick = (list: FormConfigItem[], on: boolean) => {
    const to = new Set(picked)
    list.forEach((f) => (on ? to.add(f.no) : to.delete(f.no)))
    setPicked(to)
  }

  const close = () => {
    if (!busy.current) onClose()
  }
  async function save() {
    if (busy.current || !n || !next.length || !changed) return
    busy.current = true
    setSaving(true)
    setErr('')
    try {
      const list = await apiCall<FormConfigItem[]>('saveReviewers', {
        forms: chosen.map((f) => ({ no: f.no, rev: f.rev })),
        ...(who.by === 'duty' ? { duties: who.duties } : { rows: who.rows }),
      })
      toast.success(n > 1 ? `${n} 張表的審核人已改成${names(next)}` : `審核人已改成${names(next)}`)
      onSaved(list)
    } catch (e) {
      if (errorCode(e) === 'conflict') {
        // 自己選的留著，按下去的時候用的是最新的版本
        setMine(who)
        await onStale().catch(() => {})
        setErr('別人剛剛也改了其中的表，所以還沒有儲存。請再按一次。')
      } else setErr(formatError(e))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  if (step === 'forms') {
    return (
      <Ask
        key="forms"
        title="要改哪幾張表的審核人？"
        onClose={close}
        foot={
          <>
            <button type="button" className="btn" onClick={close}>
              取消
            </button>
            <button type="button" className="btn go" disabled={!n} onClick={() => setStep('who')}>
              {n ? `下一步（${n} 張）` : '還沒勾選'}
            </button>
          </>
        }
      >
        <div className="who-find" data-first={wide ? undefined : ''} tabIndex={-1}>
          <Search value={q} label="搜尋表單、人員、項次" onChange={setQ} />
          <select className="in" aria-label="項次" value={letter} onChange={(e) => setLetter(e.target.value)}>
            <option value="">全部項次</option>
            {letters.map(([x, c]) => (
              <option key={x} value={x}>
                {x} 開頭 {c} 張
              </option>
            ))}
          </select>
          <select className="in" aria-label="現在的審核人" value={by} onChange={(e) => setBy(e.target.value)}>
            <option value="">全部審核人</option>
            {people.map(([x, c]) => (
              <option key={x} value={x}>
                {x} {c} 張
              </option>
            ))}
          </select>
        </div>
        <label className="prow all">
          <input
            type="checkbox"
            checked={shownOn > 0 && shownOn === shown.length}
            disabled={!shown.length}
            ref={(el) => {
              if (el) el.indeterminate = shownOn > 0 && shownOn < shown.length
            }}
            onChange={(e) => tick(shown, e.target.checked)}
          />
          <b>{shown.length < all.length ? '全選找到的' : '全選'}</b>
          <span className="sub">
            {shownOn}／{shown.length} 張
          </span>
        </label>
        <ul className="plist bulk who-forms">
          {shown.map((f) => (
            <li key={f.no}>
              <label className="prow">
                <input type="checkbox" checked={picked.has(f.no)} onChange={(e) => tick([f], e.target.checked)} />
                <span>
                  <b>{f.name}</b>
                  <span className="sub">
                    <span>{[f.item, f.no].filter(Boolean).join('・')}</span>
                    <span>審核：{names(f.reviewers, '沒有人')}</span>
                  </span>
                </span>
              </label>
            </li>
          ))}
          {!shown.length && <li>沒有符合的表單。</li>}
        </ul>
      </Ask>
    )
  }

  return (
    <Ask
      key="who"
      title="改審核人"
      onClose={close}
      foot={
        <>
          <button type="button" className="btn" disabled={saving} onClick={() => (start ? close() : setStep('forms'))}>
            {start ? '取消' : '上一步'}
          </button>
          <button type="button" className="btn go" disabled={saving || !n || !next.length || !changed} onClick={() => void save()}>
            {saving ? '儲存中…' : n > 1 ? `改 ${n} 張` : '儲存'}
          </button>
        </>
      }
    >
      <p className="who-of" data-first="" tabIndex={-1}>
        <span>{n === 1 ? chosen[0].name : `${n} 張表單${mixed ? '（現在的審核人不一樣，會全部換掉）' : ''}`}</span>
        {start && (
          <button type="button" className="btn sm" disabled={saving} onClick={() => setStep('forms')}>
            {n > 1 ? '改勾選' : '一起改別張'}
          </button>
        )}
      </p>
      <WhoPick who={who} data={data} disabled={saving} onChange={setMine} />
      {changed && next.length > 0 && <p className="who-next">改好後由 {next.join('、')} 審核，已送審還沒審的也一樣。</p>}
      {err && <Err>{err}</Err>}
    </Ask>
  )
}
