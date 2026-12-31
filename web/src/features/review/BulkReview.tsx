import { useRef, useState } from 'react'
import { formatError } from '@/api/client'
import type { ApproveManyResult } from '@/api/flow'
import type { ReviewItem } from '@/api/types'
import { Ask, Err, Ic, St } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { periodText } from '@/lib/format'

/** 內容裡有幾處異常 */
export function Bad({ list }: { list?: string[] }) {
  if (!list?.length) return null
  return (
    <span className="st bad">
      <Ic n="warn" />
      異常 {list.length} 處
    </span>
  )
}

/** 一鍵審核：勾好的一次核可。有異常的先不勾，要自己決定 */
export function BulkReview({
  list,
  many,
  approve,
  onClose,
}: {
  list: ReviewItem[]
  /** 看得到不只一個院區，要寫明每一份是哪個院區的 */
  many: boolean
  approve: (items: ReviewItem[], onStep: (n: number) => void) => Promise<ApproveManyResult>
  onClose: () => void
}) {
  // 打開之後清單不跟著變：中間有人改過的那一份，後端會擋下來
  const [rows, setRows] = useState(list)
  const [picked, setPicked] = useState(() => new Set(list.filter((r) => !r.bad?.length).map((r) => r.id)))
  /** 送到第幾份；null＝還沒開始 */
  const [at, setAt] = useState<number | null>(null)
  /** 沒有核可的是哪幾份、為什麼 */
  const [skip, setSkip] = useState<ApproveManyResult['skip'] | null>(null)
  const [err, setErr] = useState('')
  const busy = useRef(false)

  const chosen = rows.filter((r) => picked.has(r.id))
  const nBad = rows.filter((r) => r.bad?.length).length
  const close = () => {
    if (!busy.current) onClose()
  }

  async function go() {
    if (busy.current || !chosen.length) return
    busy.current = true
    setErr('')
    let sent = 0
    try {
      const out = await approve(chosen, (n) => {
        sent = n
        setAt(n)
      })
      const wait = out.done.filter((x) => x.status === '待複核').length
      const ok = out.done.length - wait
      const said = [ok && `已核可 ${ok} 份`, wait && `已審核 ${wait} 份，等另一位管理員複核`].filter(Boolean).join('；')
      if (said) toast.success(said)
      if (!out.skip.length) return onClose()
      setSkip(out.skip)
    } catch (e) {
      // 前面幾批已經核可了：拿掉，剩下的還可以再按一次
      setRows(rows.filter((r) => !chosen.slice(0, sent).includes(r)))
      setErr(`${sent ? `前 ${sent} 份已經送出，後面的沒有。` : ''}${formatError(e)}`)
    } finally {
      busy.current = false
      setAt(null)
    }
  }

  if (skip) {
    return (
      <Ask
        title={`有 ${skip.length} 份沒有核可`}
        onClose={onClose}
        foot={
          <button type="button" className="btn go" onClick={onClose}>
            知道了
          </button>
        }
      >
        <ul className="plist bulk">
          {skip.map((x) => {
            const r = rows.find((y) => y.id === x.id)
            return (
              <li key={x.id}>
                <b>{r?.name}</b>
                <span className="sub">
                  {r && [many && r.campus, periodText(r.label), r.byName].filter(Boolean).join('，')}
                </span>
                <span>{x.code === 'conflict' ? '剛剛有人改過或審過，這次先不核可。' : x.msg}</span>
              </li>
            )
          })}
        </ul>
      </Ask>
    )
  }

  return (
    <Ask
      title="一鍵審核"
      onClose={close}
      foot={
        <>
          <button type="button" className="btn" disabled={at != null} onClick={close}>
            取消
          </button>
          <button type="button" className="btn go" disabled={at != null || !chosen.length} onClick={() => void go()}>
            {at != null
              ? chosen.length > 1
                ? `核可中 ${at}／${chosen.length}`
                : '核可中…'
              : chosen.length
                ? `核可 ${chosen.length} 份`
                : '還沒勾選'}
          </button>
        </>
      }
    >
      <p className="sub">{nBad ? '有異常的先不勾，建議打開看過再核可。' : '勾選的會直接核可，不用一份一份打開。'}</p>
      <label className="prow all">
        <input
          type="checkbox"
          checked={chosen.length === rows.length}
          disabled={at != null}
          ref={(el) => {
            if (el) el.indeterminate = !!chosen.length && chosen.length < rows.length
          }}
          onChange={(e) => setPicked(new Set(e.target.checked ? rows.map((r) => r.id) : []))}
        />
        <b>全選</b>
        <span className="sub">
          {chosen.length}／{rows.length} 份
        </span>
      </label>
      <ul className="plist bulk">
        {rows.map((r) => (
          <li key={r.id}>
            <label className="prow">
              <input
                type="checkbox"
                checked={picked.has(r.id)}
                disabled={at != null}
                onChange={(e) => {
                  const now = new Set(picked)
                  if (e.target.checked) now.add(r.id)
                  else now.delete(r.id)
                  setPicked(now)
                }}
              />
              <span>
                <b>{r.name}</b>
                <span className="sub">
                  {many && <span>{r.campus}</span>}
                  <span>{periodText(r.label)}</span>
                  <span>{r.byName}</span>
                  {r.status === '待複核' && <St s={r.status} />}
                  <Bad list={r.bad} />
                </span>
                {!!r.bad?.length && (
                  <span className="why">
                    {r.bad.slice(0, 2).join('；')}
                    {r.bad.length > 2 && '…'}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {err && <Err>{err}</Err>}
    </Ask>
  )
}
