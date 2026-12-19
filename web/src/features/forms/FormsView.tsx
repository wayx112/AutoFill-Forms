import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { apiCall, storage } from '@/api/client'
import type { BootData, FormListItem } from '@/api/types'
import { AdaptiveInput, PageSkeleton, StatusPill } from '@/components/ui/Adaptive'

interface FormsViewProps {
  boot: BootData
  onNavigate: (hash: string) => void
}

interface FilterState {
  mine: boolean
  q: string
  ready: boolean
  evt: boolean
}

export function FormsView({ boot, onNavigate }: FormsViewProps) {
  const [st, setSt] = useState<FilterState>(() => {
    const saved = storage.get<Partial<FilterState>>('rf_formsf') || {}
    let evt = false
    try {
      if (sessionStorage.getItem('rf_quick') === '1') {
        sessionStorage.removeItem('rf_quick')
        evt = true
      }
    } catch {
      /* ignore */
    }
    return {
      mine: saved.mine ?? boot.who.level < 3,
      q: saved.q || '',
      ready: saved.ready ?? true,
      evt,
    }
  })

  useEffect(() => {
    storage.set('rf_formsf', { mine: st.mine, q: st.q, ready: st.ready })
  }, [st.mine, st.q, st.ready])

  const { data: list, isLoading } = useQuery({
    queryKey: ['listForms'],
    queryFn: () => apiCall<FormListItem[]>('listForms'),
  })

  if (isLoading || !list) return <PageSkeleton />

  const q = st.q.trim().toLowerCase()
  const rows = list.filter(
    (f) =>
      (!st.mine || f.mine) &&
      (!st.ready || f.ready) &&
      (!st.evt || f.event) &&
      (!q || (f.name + f.item + f.resp + f.assignees.join(' ')).toLowerCase().includes(q)),
  )

  const chipCls = (on: boolean) =>
    `inline-flex min-h-[2.75rem] cursor-pointer items-center gap-1.5 rounded-full border px-4 text-[0.9375rem] font-semibold transition ${
      on
        ? 'border-transparent bg-[var(--lime)] text-[var(--accent)]'
        : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--soft)]'
    }`

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0 text-[1.625rem] font-bold text-[var(--ink)]">表單</h2>
        <span className="text-[0.9375rem] text-[var(--mute)]">共 {rows.length} 張符合條件</span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <AdaptiveInput
          size="lg"
          className="w-full sm:w-80"
          start={<Search className="size-4 opacity-60" />}
          placeholder="搜尋表單名稱、項次或負責單位"
          value={st.q}
          onValueChange={(v) => setSt((p) => ({ ...p, q: v }))}
          clearLabel="清除搜尋"
        />

        <button
          type="button"
          aria-pressed={st.mine}
          onClick={() => setSt((p) => ({ ...p, mine: !p.mine }))}
          className={chipCls(st.mine)}
        >
          {st.mine && '✓ '}只看我負責的
        </button>
        <button
          type="button"
          aria-pressed={st.ready}
          onClick={() => setSt((p) => ({ ...p, ready: !p.ready }))}
          className={chipCls(st.ready)}
        >
          {st.ready && '✓ '}只看可填寫的
        </button>
        <button
          type="button"
          aria-pressed={st.evt}
          onClick={() => setSt((p) => ({ ...p, evt: !p.evt }))}
          className={chipCls(st.evt)}
        >
          {st.evt && '✓ '}事件型（新入住、有需求時）
        </button>
      </div>

      {rows.length ? (
        <div id="fl" className="overflow-x-auto rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] shadow-sm">
          <table className="w-full border-collapse text-left text-[1rem]">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] font-semibold text-[var(--mute)]">
                <th className="px-5 py-3.5">項次</th>
                <th className="px-5 py-3.5">表單名稱</th>
                <th className="px-5 py-3.5">週期</th>
                <th className="px-5 py-3.5">負責</th>
                <th className="px-5 py-3.5">狀態</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {rows.map((f) => {
                const disabled = f.sys === false && !f.ready
                return (
                  <tr
                    key={f.no}
                    onClick={() => {
                      if (!disabled) onNavigate(`${f.event ? 'new' : 'form'}/${f.no}`)
                    }}
                    className={
                      disabled
                        ? 'opacity-65'
                        : 'go cursor-pointer transition hover:bg-[var(--soft)]/60'
                    }
                  >
                    <td className="px-5 py-4 font-semibold whitespace-nowrap tabular-nums text-[var(--mute)]">
                      {f.item || '—'}
                    </td>
                    <td className="min-w-[10rem] px-5 py-4 font-semibold text-[var(--ink)]">
                      {f.name}
                      {f.sys === false && (
                        <span className="ml-1.5 text-[0.875rem] font-normal text-[var(--mute)]">
                          （凱琳已有）
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-[var(--mute)]">
                      {f.cycles.join('、')}
                    </td>
                    <td className="px-5 py-4 text-[var(--ink)]">
                      {f.assignees.length > 3 ? (
                        <span title={f.assignees.join('、')}>
                          {f.assignees.slice(0, 2).join('、')} 等 {f.assignees.length} 人
                        </span>
                      ) : f.assignees.length ? (
                        f.assignees.join('、')
                      ) : (
                        f.resp
                      )}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <StatusPill status={f.ready ? '可填寫' : '尚未建立填寫頁'} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-[1.375rem] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
          <b className="mb-1 block text-[1.25rem] text-[var(--ink)]">沒有符合的表單</b>
          試試清除關鍵字或調整篩選條件。
        </div>
      )}
    </div>
  )
}
