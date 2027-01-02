import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiCall, formatError } from '@/api/client'
import { approveMany, type ApproveManyResult } from '@/api/flow'
import type { BootData, ReviewItem } from '@/api/types'
import { Empty, Fail, Loading, Pills, Row, Search, St } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { CampusPills, inCampus } from '@/features/campus'
import { sendTimes } from '@/features/record/flow'
import { RecordView } from '@/features/record/RecordView'
import { periodText, stampText } from '@/lib/format'
import { Bad, BulkReview } from './BulkReview'

interface ReviewViewProps {
  boot: BootData
  /** hist＝審過的紀錄；其他＝打開哪一份 */
  sub?: string
  onNavigate: (hash: string) => void
  /** 換到別份，但按返回時不用一份一份退回去 */
  onReplace: (hash: string) => void
  onBack: (fallback: string) => void
  onReviewCount: (n: number) => void
}

/** 一次送幾份：分批送，才看得到進度，網路斷掉也只差最後那一批 */
const BATCH = 10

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

export function ReviewView({ boot, sub, onNavigate, onReplace, onBack, onReviewCount }: ReviewViewProps) {
  const qc = useQueryClient()
  const split = useSplit()
  /** 「一鍵審核」的權限：可以不打開就核可 */
  const quick = !!boot.perms?.['review.bulk']
  const [bulk, setBulk] = useState(false)
  const [campus, setCampus] = useState('')
  /** 在清單上直接核可的：'…'＝送出中，其他＝核可後的狀態。那一列先留在原位，下面的才不會往上跑、讓人按錯 */
  const [passed, setPassed] = useState<Record<string, string>>({})
  const line = useRef<Promise<unknown>>(Promise.resolve())
  const hist = sub === 'hist'
  const hold = useRef(false)
  const { data: all, error, refetch } = useQuery({
    queryKey: ['reviewQueue'],
    queryFn: () => apiCall<ReviewItem[]>('reviewQueue'),
  })
  /** 選了一個院區，就只看、只審那個院區的 */
  const list = all && inCampus(all, campus)
  const keyOf = (r: ReviewItem) => `${r.id} ${r.rev}`
  /** 真的還在等我的 */
  const todo = list?.filter((r) => !passed[keyOf(r)])
  const sending = Object.values(passed).includes('…')
  const n = all?.filter((r) => !passed[keyOf(r)]).length
  const over = !!all?.length && !n && !sending
  useEffect(() => {
    if (n != null) onReviewCount(n)
  }, [n, onReviewCount])
  // 都按完了，重新讀一次（這段時間可能又有人送審）
  useEffect(() => {
    if (over) void refetch()
  }, [over, refetch])

  const refresh = (...keys: string[]) =>
    ['reviewHistory', 'myTodo', 'overview', 'openForm', 'myRecords', ...keys].forEach(
      (k) => void qc.invalidateQueries({ queryKey: [k] }),
    )

  /** 接著看下一份；後面沒有了就看前面的。都審完回 false */
  const next = (id?: string) => {
    const at = todo?.findIndex((r) => r.id === id) ?? -1
    const to = at < 0 ? undefined : todo![at + 1] || todo![at - 1]
    if (to) onReplace(`review/${to.id}`)
    return !!to
  }
  /** 審完的從清單拿掉 */
  const drop = (ids: string[]) =>
    qc.setQueryData<ReviewItem[]>(['reviewQueue'], (x) => x?.filter((r) => !ids.includes(r.id)))

  if (!hist && sub && !split) {
    const at = todo?.findIndex((r) => r.id === sub) ?? -1
    return (
      <RecordView
        key={sub}
        boot={boot}
        target={{ id: sub }}
        onBack={onBack}
        onReviewed={() => {
          if (!next(sub)) onBack('review')
          drop([sub])
        }}
        step={at < 0 ? undefined : { at, n: todo!.length, go: (to) => onReplace(`review/${todo![to].id}`) }}
      />
    )
  }

  /** 一次核可多份。onStep＝送到第幾份了 */
  async function approve(items: ReviewItem[], onStep: (n: number) => void) {
    const out: ApproveManyResult = { done: [], skip: [] }
    try {
      for (let i = 0; i < items.length; i += BATCH) {
        onStep(i)
        const r = await approveMany(items.slice(i, i + BATCH))
        out.done.push(...r.done)
        out.skip.push(...r.skip)
      }
    } finally {
      // 中途斷線時，前面幾批已經核可了，清單也要跟著更新
      drop(out.done.map((x) => x.id))
      refresh('reviewQueue')
    }
    return out
  }

  /** 清單上的「核可」。連按好幾份時排隊送，前一份存好才送下一份；成功的那一列會直接寫「已核可」，不另外跳提示擋住清單 */
  async function approveOne(r: ReviewItem) {
    const mark = (v: string) => setPassed((p) => ({ ...p, [keyOf(r)]: v }))
    mark('…')
    if (r.id === cur) next(cur)
    const job = line.current.then(() => approveMany([r]))
    line.current = job.catch(() => {})
    try {
      const { done, skip } = await job
      if (skip.length) throw new Error(skip[0].msg)
      mark(done[0].status)
      refresh()
    } catch (e) {
      mark('')
      toast.error(formatError(e))
      void refetch()
    }
  }

  // 清單裡沒有的（剛審完、別人先審了）就看第一份
  const cur = !hist && split ? (list?.find((r) => r.id === sub) || todo?.[0])?.id : undefined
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
          side={
            passed[keyOf(r)] && passed[keyOf(r)] !== '…' ? (
              <St s={passed[keyOf(r)]} />
            ) : quick && !r.bad?.length ? (
              // 有異常的一定要打開看，所以沒有這顆
              <button
                type="button"
                className="btn sm"
                aria-label={`核可 ${r.name} ${periodText(r.label)}`}
                disabled={!!passed[keyOf(r)]}
                onClick={() => {
                  if (hold.current && r.id === cur) return toast.info('退回還沒送出。先按「取消」或「退回」')
                  void approveOne(r)
                }}
              >
                核可
              </button>
            ) : undefined
          }
          info={
            <>
              {boot.campuses && <span>{r.campus}</span>}
              <span>{periodText(r.label)}</span>
              <span>{r.byName}</span>
              {sendTimes(r.history) > 1 && <span className="st now">第 {sendTimes(r.history)} 次送審</span>}
              {r.status === '待複核' && <St s={r.status} />}
              <Bad list={r.bad} />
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
      <div className="bar">
        <Pills
          label="待審核或審過的"
          value={hist ? 'hist' : 'queue'}
          options={[
            { v: 'queue', t: '等你審核', n },
            { v: 'hist', t: '審過的' },
          ]}
          onChange={(v) => {
            if (hold.current) return toast.info('退回還沒送出。先按「取消」或「退回」')
            onNavigate(v === 'hist' ? 'review/hist' : 'review')
          }}
        />
        {quick && !hist && !!todo?.length && (
          <button
            type="button"
            className="btn go"
            disabled={sending}
            onClick={() => {
              if (hold.current) return toast.info('退回還沒送出。先按「取消」或「退回」')
              setBulk(true)
            }}
          >
            一鍵審核
          </button>
        )}
      </div>
      {!hist && (
        <CampusPills
          list={(all || []).filter((r) => !passed[keyOf(r)])}
          order={boot.campuses}
          value={campus}
          onChange={(c) => {
            if (hold.current) return toast.info('退回還沒送出。先按「取消」或「退回」')
            setCampus(c)
          }}
        />
      )}
      {hist ? (
        <History many={!!boot.campuses} onNavigate={onNavigate} />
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
              onReviewed={() => {
                next(cur)
                drop([cur])
              }}
              onHold={(v) => {
                hold.current = v
              }}
            />
          </article>
        </div>
      ) : (
        rows
      )}
      {bulk && <BulkReview list={todo || []} many={!!boot.campuses} approve={approve} onClose={() => setBulk(false)} />}
    </>
  )
}

function History({ many, onNavigate }: { /** 有不只一個院區的，要寫明 */ many: boolean; onNavigate: (hash: string) => void }) {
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
      [r.name, r.campus, r.label, periodText(r.label), r.status, r.byName, r.reviewer, r.comment].join(' ').toLowerCase().includes(kw),
  )
  return (
    <>
      <Search value={q} label={many ? '搜尋表單、院區、填寫或審核的人' : '搜尋表單、填寫的人、審核的人或意見'} onChange={setQ} />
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
                    {many && <span>{r.campus}</span>}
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
                  {many && <th>院區</th>}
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
                    {many && <td className="q nw">{r.campus}</td>}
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
