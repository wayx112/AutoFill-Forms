import { useState, type ReactNode } from 'react'
import type { RecordHistoryItem } from '@/api/types'
import { Ask, Err, Ic } from '@/components/ui/kit'
import { stampText } from '@/lib/format'
import type { FormSchema, RecordData } from '@/schemas/formSchema'
import { diffCount, isGone, isResend, lastSend, markLabel, parseDiff, pendingBack, posOf, whatOf, type Diff } from './flow'

function DiffItem({ d, words, onJump }: { d: Diff | string; words: [string, string]; onJump?: (pos: string) => void }) {
  if (typeof d === 'string') return <div className="item">{d}</div>
  const inner = (
    <>
      <b>{d.label}</b>
      <span className="was">
        {words[0]}：{d.from}
      </span>
      <span>
        {words[1]}：{d.to}
      </span>
      {d.note && <span className="st bad">{d.note}</span>}
    </>
  )
  if (!onJump || !d.pos) return <div className="item">{inner}</div>
  return (
    <button type="button" className="item" onClick={() => onJump(d.pos!)}>
      {inner}
      <span className="chev">
        <Ic n="go" />
      </span>
    </button>
  )
}

/** 改了哪些地方：先列三處，其他收起來 */
export function DiffList({
  list,
  words = ['原本', '改成'],
  onJump,
}: {
  list: (Diff | string)[]
  words?: [string, string]
  onJump?: (pos: string) => void
}) {
  const li = (d: Diff | string, i: number) => (
    <li key={i}>
      <DiffItem d={d} words={words} onJump={onJump} />
    </li>
  )
  return (
    <ul className="its">
      {list.slice(0, 3).map(li)}
      {list.length > 3 && (
        <li>
          <details>
            <summary className="btn">再看 {diffCount(list) - 3} 處</summary>
            <ul className="its">{list.slice(3).map(li)}</ul>
          </details>
        </li>
      )}
    </ul>
  )
}

interface RecordFlowProps {
  title: string
  schema: FormSchema
  data: RecordData
  hist: RecordHistoryItem[]
  /** 現在等誰做什麼；結束的紀錄不給 */
  wait?: string
  /** 最後一次送審改了哪裡（前端比對出來的，可以直接跳過去） */
  sentDiffs?: Diff[]
  /** 填寫中：每個要改的地方現在的狀態 */
  markState?: (pos: string) => { done: boolean; text: string } | null
  onJump: (pos: string) => void
  onTalk?: () => void
}

/** 處理過程：由舊到新的一條線，最後一個空心圈是現在等誰 */
export function RecordFlow({ title, schema, data, hist, wait, sentDiffs, markState, onJump, onTalk }: RecordFlowProps) {
  const back = pendingBack(hist)
  const send = lastSend(hist)
  const lastBackAt = hist.reduce((at, h, i) => (h.act?.endsWith('退回') ? i : at), -1)
  // 來回很多次時，只攤開最近一次退回之後的
  const cut = wait && lastBackAt > 1 ? lastBackAt : 0

  // 打開時已經有的不動；之後多出來的（剛送出的留言）才有動畫
  const [had] = useState(hist.length)
  const li = (h: RecordHistoryItem, i: number) => {
    const [icon, word, tone = ''] = whatOf(h.act)
    const diffs = h === send && sentDiffs?.length ? sentDiffs : (h.diffs || []).map(parseDiff)
    return (
      <li key={`${h.at}-${i}`} className={hist.indexOf(h) >= had ? 'new' : undefined}>
        <span className={`dot ${tone}`}>
          <Ic n={icon} />
        </span>
        <p>
          <b>{h.by}</b>
          <span className="act-name">{isResend(hist, h) ? '修改後重新送審' : word}</span>
        </p>
        <p className="note">{[h.role, stampText(h.at), h.bulk && '一鍵審核'].filter(Boolean).join('，')}</p>
        {h.msg && <p className="say">{h.msg}</p>}
        {!!h.marks?.length && (
          <ul className="its">
            {h.marks.map((m) => {
              const pos = posOf(m)
              const s = h === back ? markState?.(pos) : null
              const inner = (
                <>
                  <b>{markLabel(schema, m, data)}</b>
                  <span>{m.text}</span>
                  {s && (
                    <span className={`st ${s.done ? 'ok' : ''}`}>
                      {s.done && <Ic n="ok" />}
                      {s.text}
                    </span>
                  )}
                </>
              )
              return (
                <li key={pos}>
                  {/* 那一格已經不在畫面上，就沒有地方可以跳 */}
                  {isGone(schema, pos, data) ? (
                    <div className="item">{inner}</div>
                  ) : (
                    <button type="button" className="item" onClick={() => onJump(pos)}>
                      {inner}
                      <span className="chev">
                        <Ic n="go" />
                      </span>
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {diffs.length > 0 && (
          <>
            <p className="note" style={{ marginTop: 6 }}>
              改了 {diffCount(diffs)} 處
            </p>
            <DiffList list={diffs} onJump={onJump} />
          </>
        )}
      </li>
    )
  }

  return (
    <section className="card flow" aria-label="處理過程">
      <h2 className="t2">{title}</h2>
      {cut > 0 && (
        <details className="old">
          <summary className="btn">看前面 {cut} 筆</summary>
          <ol className="tl">{hist.slice(0, cut).map(li)}</ol>
        </details>
      )}
      <ol className="tl end">
        {hist.slice(cut).map(li)}
        {wait && (
          <li className="now">
            <span className="dot" />
            <p>{wait}</p>
          </li>
        )}
      </ol>
      {onTalk && (
        <button type="button" className="btn" onClick={onTalk} style={{ marginTop: 12 }}>
          <Ic n="chat" />
          留言
        </button>
      )}
    </section>
  )
}

/** 要寫一段話的對話框：留言、代為修改的說明、重新送審的說明共用 */
export function NoteAsk({
  title,
  label,
  tag,
  must,
  max,
  ok,
  cancel = '取消',
  busy,
  children,
  hint,
  onClose,
  onOk,
}: {
  title: string
  label: string
  tag: string
  /** 沒寫時的提醒；不給就是可以不填 */
  must?: string
  max: number
  ok: string
  cancel?: string
  busy: boolean
  children?: ReactNode
  hint?: string
  onClose: () => void
  onOk: (text: string) => void
}) {
  const [text, setText] = useState('')
  const [err, setErr] = useState(false)
  return (
    <Ask
      title={title}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {cancel}
          </button>
          <button
            type="button"
            className="btn go"
            disabled={busy}
            onClick={() => (must && !text.trim() ? setErr(true) : onOk(text.trim()))}
          >
            {busy ? '傳送中…' : ok}
          </button>
        </>
      }
    >
      {children}
      <label className="lab" htmlFor="note-text" style={{ marginTop: children ? 16 : 0 }}>
        {label}
        <small>{tag}</small>
      </label>
      <textarea
        id="note-text"
        data-first
        className="in low"
        maxLength={max}
        value={text}
        aria-invalid={err && !text.trim()}
        aria-describedby="note-err"
        onChange={(e) => setText(e.target.value)}
      />
      {err && !text.trim() && <Err id="note-err">{must}</Err>}
      {hint && (
        <p className="sub" style={{ marginTop: 8 }}>
          {hint}
        </p>
      )}
    </Ask>
  )
}
