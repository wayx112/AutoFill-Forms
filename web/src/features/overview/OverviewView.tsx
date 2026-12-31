import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiCall, storage } from '@/api/client'
import type { BootData, FormListItem, OverviewData } from '@/api/types'
import { Empty, Fail, Loading, Meter, Pills, Row, Search, St } from '@/components/ui/kit'
import { names, periodText } from '@/lib/format'

interface OverviewViewProps {
  boot: BootData
  onNavigate: (hash: string) => void
}

type OvRow = OverviewData['rows'][number]
const isDone = (r: OvRow) => r.cur.length > 0 && r.cur.every((c) => ['送審', '待複核', '核可', '確認'].includes(c.status))

export function OverviewView({ boot, onNavigate }: OverviewViewProps) {
  const [pick, setPick] = useState(() => storage.get<{ pick?: string }>('rf_ovf')?.pick || '全部')
  const [q, setQ] = useState('')
  /** 看哪個院區的；空白＝自己的院區 */
  const [campus, setCampus] = useState(() => (boot.campuses && storage.get<{ campus?: string }>('rf_ovf')?.campus) || '')
  const asked = campus && boot.campuses?.includes(campus) ? campus : ''
  useEffect(() => storage.set('rf_ovf', { pick, campus }), [pick, campus])
  const {
    data: o,
    error,
    refetch,
    isPlaceholderData: stale,
  } = useQuery({
    queryKey: ['overview', asked],
    queryFn: () => apiCall<OverviewData>('overview', asked || undefined),
    // 換院區時先留著原本的畫面（不能按），下面的才不會跳
    placeholderData: keepPreviousData,
  })
  // 看得到總覽、但不能看全部表單的人：打不開的那幾張只顯示進度，不能點
  const some = !!boot.perms && !boot.perms['forms.viewAll']
  const { data: seen } = useQuery({
    queryKey: ['listForms'],
    queryFn: () => apiCall<FormListItem[]>('listForms'),
    enabled: some,
  })
  const canOpen = (no: string) => !some || !!seen?.some((f) => f.no === no)

  const head = (
    <div className="head">
      <h1 className="t1" tabIndex={-1}>
        總覽
      </h1>
      <p className="sub">{(!boot.campuses && o?.campus) || '全機構'}各表單這一期的完成情形</p>
    </div>
  )
  if (error && (!o || stale)) {
    return (
      <>
        {head}
        <Fail error={error} onRetry={() => void refetch()} />
      </>
    )
  }
  if (!o) return <>{head}<Loading /></>

  const all = o.rows.filter((r) => r.ready)
  const regular = all.filter((r) => !r.event)
  const done = regular.filter(isDone).length
  const kinds: Record<string, OvRow[]> = {
    全部: all,
    逾期: all.filter((r) => r.late > 0),
    還沒完成: regular.filter((r) => !isDone(r)),
    未指派: all.filter((r) => !r.assignees.length),
  }
  const cur = kinds[pick] ? pick : '全部'
  const kw = q.trim().toLowerCase()
  const rows = kinds[cur].filter(
    (r) => !kw || [r.name, r.item, ...r.cycles, ...r.assignees].join(' ').toLowerCase().includes(kw),
  )
  const here = asked || o.campus || ''
  const go = (r: OvRow) => onNavigate(`form/${boot.aliases?.[r.no] || r.no}${o.places ? `/${here}` : ''}`)
  const period = (r: OvRow) => (r.event ? r.cycles.join('、') : r.cur.map((c) => periodText(c.label)).join('、'))
  const state = (r: OvRow) => (
    <>
      {r.event ? <span className="st">共 {r.count || 0} 筆</span> : r.cur.map((c) => <St key={c.label} s={c.status || (r.kai ? '還沒確認' : '')} />)}
      {r.late > 0 && <St s={`逾期 ${r.late} 期`} />}
    </>
  )

  if (!all.length) {
    return (
      <>
        {head}
        <Empty title="還沒有資料">表單開放填寫後，完成情形會出現在這裡。</Empty>
      </>
    )
  }
  return (
    <>
      {head}
      {o.places ? (
        <ul className="rows card places" aria-label="各院區這一期的完成情形">
          {o.places.map((p) => (
            <Row
              key={p.campus}
              title={p.campus}
              current={p.campus === here}
              onClick={() => setCampus(p.campus)}
              info={
                p.tot ? (
                  <>
                    <span>
                      完成 {p.tot.done}／{p.tot.regular} 張
                    </span>
                    {p.tot.late > 0 && <St s={`逾期 ${p.tot.late} 期`} />}
                    {p.tot.review > 0 && <span>待審核 {p.tot.review} 份</span>}
                  </>
                ) : (
                  <span>還沒啟用</span>
                )
              }
            >
              {p.tot && <Meter done={p.tot.done} total={p.tot.regular || 0} full />}
            </Row>
          ))}
        </ul>
      ) : (
        <div className="card see">
          <b>
            {regular.length} 張定期表單，{done} 張已送審{all.some((r) => r.kai) ? '、核可或確認' : '或核可'}
          </b>
          <Meter done={done} total={regular.length} full />
        </div>
      )}
      <div inert={stale} className={stale ? 'stale' : undefined}>
        {o.places && <h2 className="t2 of">{here}的表單</h2>}
        <Pills
          label="篩選總覽"
          value={cur}
          options={Object.keys(kinds).map((v) => ({ v, n: kinds[v].length }))}
          onChange={setPick}
        />
        <Search value={q} label="搜尋表單、項次或負責的人" onChange={setQ} />
        {!rows.length ? (
          <Empty title={kw ? `找不到「${q.trim()}」` : '這一類沒有表單'}>點「全部」看其他表單。</Empty>
        ) : (
          <>
            <ul className="rows card narrow">
              {rows.map((r) => (
                <Row
                  key={r.no}
                  title={r.name}
                  onClick={canOpen(r.no) ? () => go(r) : undefined}
                  info={
                    <>
                      <span>{period(r)}</span>
                      {state(r)}
                      {!r.assignees.length && <St s="未指派" />}
                    </>
                  }
                />
              ))}
            </ul>
            <div className="card">
              <table className="dt">
                <thead>
                  <tr>
                    <th>項次</th>
                    <th>表單</th>
                    <th>這一期</th>
                    <th>狀態</th>
                    <th>負責</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.no} className={canOpen(r.no) ? '' : 'still'} onClick={canOpen(r.no) ? () => go(r) : undefined}>
                      <td className="q nw">{r.item || '—'}</td>
                      <td>
                        {canOpen(r.no) ? <button type="button">{r.name}</button> : <b>{r.name}</b>}
                      </td>
                      <td className="q nw">{period(r)}</td>
                      <td className="nw">
                        <span style={{ display: 'grid', justifyItems: 'start' }}>{state(r)}</span>
                      </td>
                      <td className="q" title={r.assignees.join('、')}>
                        {r.assignees.length ? names(r.assignees) : <St s="未指派" />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </>
  )
}
