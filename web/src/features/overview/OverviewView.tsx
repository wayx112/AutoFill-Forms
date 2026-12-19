import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall, storage } from '@/api/client'
import type { BootData, OverviewData } from '@/api/types'
import { PageSkeleton, StatusPill } from '@/components/ui/Adaptive'

interface OverviewViewProps {
  boot: BootData
  onNavigate: (hash: string, fromOverview?: boolean) => void
}

interface OvFilter {
  g: string
  late: boolean
  fk: '' | 'done' | 'un'
}

export function OverviewView({ boot, onNavigate }: OverviewViewProps) {
  const [st, setSt] = useState<OvFilter>(() => {
    const saved = storage.get<Partial<OvFilter>>('rf_ovf') || {}
    return { g: saved.g || '', late: !!saved.late, fk: saved.fk || '' }
  })

  useEffect(() => {
    storage.set('rf_ovf', st)
  }, [st])

  const { data: o, isLoading } = useQuery({
    queryKey: ['overview'],
    queryFn: () => apiCall<OverviewData>('overview'),
  })

  if (isLoading || !o) return <PageSkeleton />

  const aliasOf = (no: string) => boot.aliases?.[no] || no
  const rows = o.rows.filter(
    (r) =>
      r.ready &&
      (!st.g || String(r.item).startsWith(st.g)) &&
      (!st.late || r.late > 0) &&
      (st.fk !== 'un' || r.assignees.length === 0) &&
      (st.fk !== 'done' ||
        (r.cur.length > 0 &&
          r.cur.every((c) => ['送審', '待複核', '核可'].includes(c.status)))),
  )

  const t = o.tot
  const isOn = (k: 'forms' | 'done' | 'late' | 'un') =>
    k === 'forms' ? !st.fk && !st.late && !st.g : k === 'late' ? st.late : st.fk === k

  const clickKpi = (k: 'forms' | 'done' | 'late' | 'un' | 'review') => {
    if (k === 'review') {
      onNavigate('review')
      return
    }
    if (k === 'forms') setSt({ g: '', late: false, fk: '' })
    else if (k === 'late') setSt({ g: '', late: true, fk: '' })
    else setSt((p) => ({ g: '', late: false, fk: p.fk === k ? '' : k }))
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0 text-[26px] font-bold text-[var(--ink)]">總覽</h2>
        <span className="text-[15px] text-[var(--mute)]">
          全機構例行表單執行進度與評鑑項次覆蓋率
        </span>
      </div>

      {/* 摘要數字卡：使用 .af-fig-strip.five 確保手機橫滑時 2px 選中邊框完整不裁切 */}
      <div className="af-fig-strip five">
        {(
          [
            { k: 'forms', n: t.forms, lab: '可填寫表單', warn: false },
            { k: 'done', n: t.done, lab: '本期已完成', warn: false },
            { k: 'late', n: t.late, lab: '逾期期數', warn: t.late > 0 },
            { k: 'un', n: t.unassigned, lab: '未指派', warn: t.unassigned > 0 },
            { k: 'review', n: t.review, lab: '待審核 ›', warn: false },
          ] as const
        ).map((item) => {
          const active = item.k !== 'review' && isOn(item.k)
          return (
            <button
              key={item.k}
              type="button"
              aria-pressed={active}
              onClick={() => clickKpi(item.k)}
              className={`af-fig-btn${active ? ' on' : ''}`}
            >
              <b
                className={`block tabular-nums text-[32px] leading-tight font-bold ${
                  item.warn ? 'text-[var(--coral)]' : 'text-[var(--ink)]'
                }`}
              >
                {item.n}
              </b>
              <span className="text-[15px] text-[var(--mute)]">{item.lab}</span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {['', 'A', 'B', 'C', 'D'].map((g) => {
          const active = st.g === g
          return (
            <button
              key={g || 'all'}
              type="button"
              aria-pressed={active}
              onClick={() => setSt((p) => ({ ...p, g }))}
              className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1 rounded-full border px-4 text-[16px] transition ${
                active
                  ? 'border-transparent bg-[var(--lime)] font-semibold text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--soft)]'
              }`}
            >
              {active && '✓ '}
              {g || '全部'}
            </button>
          )
        })}
        <button
          type="button"
          aria-pressed={st.late}
          onClick={() => setSt((p) => ({ ...p, late: !p.late }))}
          className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-full border px-4 text-[16px] transition ${
            st.late
              ? 'border-transparent bg-[var(--lime)] font-semibold text-[var(--accent)]'
              : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--soft)]'
          }`}
        >
          {st.late && '✓ '}只看逾期
        </button>
      </div>

      {rows.length ? (
        <div className="overflow-x-auto rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-sm">
          <table className="w-full border-collapse text-left text-[16px]">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[14px] font-semibold text-[var(--mute)]">
                <th className="px-5 py-3.5">項次</th>
                <th className="px-5 py-3.5">表單</th>
                <th className="px-5 py-3.5">週期</th>
                <th className="px-5 py-3.5">本期</th>
                <th className="px-5 py-3.5">逾期</th>
                <th className="px-5 py-3.5">負責</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {rows.map((r) => (
                <tr
                  key={r.no}
                  onClick={() => onNavigate(`form/${aliasOf(r.no)}`, true)}
                  className={`cursor-pointer transition hover:bg-[var(--soft)]/60 ${
                    r.late ? 'shadow-[inset_4px_0_0_var(--coral)]' : ''
                  }`}
                >
                  <td className="px-5 py-4 font-semibold whitespace-nowrap tabular-nums text-[var(--mute)]">
                    {r.item || '—'}
                  </td>
                  <td className="min-w-[150px] px-5 py-4 font-semibold text-[var(--ink)]">{r.name}</td>
                  <td className="px-5 py-4 whitespace-nowrap text-[var(--mute)]">
                    {r.cycles.join('、')}
                  </td>
                  <td className="px-5 py-4">
                    {r.event ? (
                      <span className="text-[14px] text-[var(--mute)]">
                        事件型，共 {r.count || 0} 筆
                      </span>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {r.cur.map((c) => (
                          <div key={c.label} className="flex items-center gap-2 whitespace-nowrap">
                            <span className="tabular-nums text-[15px] text-[var(--mute)]">
                              {c.label}
                            </span>
                            <StatusPill status={c.status} />
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 whitespace-nowrap">
                    {r.late > 0 ? <StatusPill status={`逾期 ${r.late} 期`} /> : '—'}
                  </td>
                  <td className="px-5 py-4">
                    {r.assignees.length ? (
                      r.assignees.join('、')
                    ) : (
                      <StatusPill status="未指派" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-[22px] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
          <b className="mb-1 block text-[20px] text-[var(--ink)]">沒有符合條件的表單</b>
          調整上方篩選條件即可查看全部表單。
        </div>
      )}
    </div>
  )
}
