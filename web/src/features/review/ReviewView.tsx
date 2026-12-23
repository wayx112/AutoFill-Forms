import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall } from '@/api/client'
import type { BootData, ReviewItem } from '@/api/types'
import { Empty, Fail, Loading, Pills, Row, Search, St } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { sendTimes } from '@/features/record/flow'
import { RecordView } from '@/features/record/RecordView'
import { periodText, stampText } from '@/lib/format'

interface ReviewViewProps {
  boot: BootData
  /** hist＝審過的紀錄；其他＝打開哪一份 */
  sub?: string
  onNavigate: (hash: string) => void
  onBack: (fallback: string) => void
  onReviewCount: (n: number) => void
}

/** 夠寬時左邊清單、右邊內容 */
function useSplit() {
  const mq = '(min-width: 1180px)'
  const [on, setOn] = useState(() => window.matchMedia(mq).matches)
  useEffect(() => {
    const m = window.matchMedia(mq)
    const f = () => setOn(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return on
}

export function ReviewView({ boot, sub, onNavigate, onBack, onReviewCount }: ReviewViewProps) {
  const split = useSplit()
  const hist = sub === 'hist'
  const hold = useRef(false)
  const { data: list, error, refetch } = useQuery({
    queryKey: ['reviewQueue'],
    queryFn: async () => {
      const x = await apiCall<ReviewItem[]>('reviewQueue')
      onReviewCount(x.length)
      return x
    },
  })

  if (!hist && sub && !split) {
    return <RecordView key={sub} boot={boot} target={{ id: sub }} onBack={onBack} />
  }

  // 清單裡沒有的（剛審完、別人先審了）就看第一份
  const cur = !hist && split ? (list?.find((r) => r.id === sub) || list?.[0])?.id : undefined
  const open = (id: string) => {
    if (id === cur) return
    if (hold.current) return toast.info('退回還沒送出。先按「取消」或「退回」，再看別份')
    onNavigate(`review/${id}`)
  }

  const rows = (
    <ul className="rows card">
      {(list || []).map((r) => (
        <Row
          key={r.id}
          title={r.name}
          current={r.id === cur}
          onClick={() => open(r.id)}
          info={
            <>
              <span>{periodText(r.label)}</span>
              <span>{r.byName}</span>
              {sendTimes(r.history) > 1 && <span className="st now">第 {sendTimes(r.history)} 次送審</span>}
              {r.status === '待複核' && <St s={r.status} />}
            </>
          }
        />
      ))}
    </ul>
  )

  return (
    <>
      <div className="head">
        <h1 className="t1" tabIndex={-1}>
          審核
        </h1>
      </div>
      <Pills
        label="待審核或審過的"
        value={hist ? 'hist' : 'queue'}
        options={[
          { v: 'queue', t: '等你審核', n: list?.length },
          { v: 'hist', t: '審過的' },
        ]}
        onChange={(v) => {
          if (hold.current) return toast.info('退回還沒送出。先按「取消」或「退回」')
          onNavigate(v === 'hist' ? 'review/hist' : 'review')
        }}
      />
      {hist ? (
        <History onNavigate={onNavigate} />
      ) : error && !list ? (
        <Fail error={error} onRetry={() => void refetch()} />
      ) : !list ? (
        <Loading />
      ) : !list.length ? (
        <Empty title="沒有等你審核的表單">同仁送審後會出現在這裡。</Empty>
      ) : cur ? (
        <div className="split">
          {rows}
          <article className="card detail">
            <RecordView
              key={cur}
              boot={boot}
              target={{ id: cur }}
              embedded
              onBack={onBack}
              onReviewed={() => void refetch()}
              onHold={(v) => {
                hold.current = v
              }}
            />
          </article>
        </div>
      ) : (
        rows
      )}
    </>
  )
}

function History({ onNavigate }: { onNavigate: (hash: string) => void }) {
  const [q, setQ] = useState('')
  const { data: list, error, refetch } = useQuery({
    queryKey: ['reviewHistory'],
    queryFn: () => apiCall<ReviewItem[]>('reviewHistory'),
  })
  if (error && !list) return <Fail error={error} onRetry={() => void refetch()} />
  if (!list) return <Loading />
  if (!list.length) return <Empty title="還沒有審過的紀錄">核可或退回的表單會出現在這裡。</Empty>
  const kw = q.trim().toLowerCase()
  const rows = list.filter(
    (r) =>
      !kw ||
      [r.name, r.label, periodText(r.label), r.status, r.byName, r.reviewer, r.comment].join(' ').toLowerCase().includes(kw),
  )
  return (
    <>
      <Search value={q} label="搜尋表單、填寫的人、審核的人或意見" onChange={setQ} />
      {!rows.length ? (
        <Empty title={`找不到「${q.trim()}」`}>換個關鍵字試試。</Empty>
      ) : (
        <>
          <ul className="rows card narrow">
            {rows.map((r) => (
              <Row
                key={r.id}
                title={r.name}
                onClick={() => onNavigate(`rec/${r.id}`)}
                info={
                  <>
                    <span>{periodText(r.label)}</span>
                    <span>{r.byName}</span>
                    <St s={r.status} />
                  </>
                }
              />
            ))}
          </ul>
          <div className="card">
            <table className="dt">
              <thead>
                <tr>
                  <th>表單</th>
                  <th>期別</th>
                  <th>結果</th>
                  <th>填寫</th>
                  <th>審核</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => onNavigate(`rec/${r.id}`)}>
                    <td>
                      <button type="button">{r.name}</button>
                      {r.comment && <div className="note">{r.comment}</div>}
                    </td>
                    <td className="q nw">{periodText(r.label)}</td>
                    <td className="nw">
                      <St s={r.status} />
                    </td>
                    <td className="q nw">{r.byName}</td>
                    <td className="q nw">
                      {r.reviewer}
                      <br />
                      {stampText(r.reviewed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}
