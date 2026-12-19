import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { apiCall } from '@/api/client'
import type { ReviewItem } from '@/api/types'
import {
  ActionBtn,
  AdaptiveInput,
  PageSkeleton,
  SegmentedTabs,
  StatusPill,
} from '@/components/ui/Adaptive'

interface ReviewViewProps {
  sub?: string
  onNavigate: (hash: string) => void
  onReviewCount: (n: number) => void
}

export function ReviewView({ sub, onNavigate, onReviewCount }: ReviewViewProps) {
  const mode = sub === 'hist' ? 'hist' : 'queue'
  const [q, setQ] = useState('')

  const queueQuery = useQuery({
    queryKey: ['reviewQueue'],
    queryFn: async () => {
      const list = await apiCall<ReviewItem[]>('reviewQueue')
      onReviewCount(list.length)
      return list
    },
  })

  const histQuery = useQuery({
    queryKey: ['reviewHistory'],
    queryFn: () => apiCall<ReviewItem[]>('reviewHistory'),
    enabled: mode === 'hist',
  })

  const pendingCount = queueQuery.data?.length ?? 0

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-[1.625rem] font-bold text-[var(--ink)]">審核</h2>
        <SegmentedTabs
          ariaLabel="審核分頁"
          size="md"
          value={mode}
          onChange={(v) => onNavigate(v === 'hist' ? 'review/hist' : 'review')}
          options={[
            { value: 'queue', label: `待審核 ${pendingCount}` },
            { value: 'hist', label: '已核准／已退回' },
          ]}
        />
      </div>

      {mode === 'queue' ? (
        queueQuery.isLoading ? (
          <PageSkeleton />
        ) : queueQuery.data && queueQuery.data.length > 0 ? (
          <div className="stack-tbl overflow-x-auto rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] shadow-sm">
            <table className="w-full border-collapse text-left text-[1rem]">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] font-semibold text-[var(--mute)]">
                  <th className="px-5 py-3.5">表單</th>
                  <th className="px-5 py-3.5">期別／日期</th>
                  <th className="px-5 py-3.5">摘要</th>
                  <th className="px-5 py-3.5">填寫人</th>
                  <th className="px-5 py-3.5">送審時間</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {queueQuery.data.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => onNavigate(`rec/${r.id}`)}
                    className="go cursor-pointer transition hover:bg-[var(--soft)]/60"
                  >
                    <td className="st-main px-5 py-4 font-semibold text-[var(--ink)]">{r.name}</td>
                    <td className="px-5 py-4 whitespace-nowrap tabular-nums">{r.label}</td>
                    <td className="px-5 py-4 text-[var(--mute)]">{r.summary || '—'}</td>
                    <td className="px-5 py-4">{r.byName}</td>
                    <td className="px-5 py-4 whitespace-nowrap tabular-nums text-[var(--mute)]">
                      {String(r.submitted || '').slice(0, 16)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-[1.375rem] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
            <b className="mb-1 block text-[1.25rem] text-[var(--ink)]">沒有待審核的表單</b>
            <p className="mt-0 mb-4">同仁送出表單後會顯示在這裡。</p>
            <ActionBtn variant="tinted" size="md" onClick={() => onNavigate('todo')}>
              前往我的待辦
            </ActionBtn>
          </div>
        )
      ) : (
        <>
          <AdaptiveInput
            size="lg"
            className="w-full sm:w-96"
            start={<Search className="size-4 opacity-60" />}
            value={q}
            onValueChange={setQ}
            placeholder="搜尋表單、填寫人、審核人或意見"
            clearLabel="清除搜尋"
          />

          {histQuery.isLoading ? (
            <PageSkeleton />
          ) : (() => {
            const kw = q.trim().toLowerCase()
            const rows = (histQuery.data || []).filter(
              (r) =>
                !kw ||
                [r.name, r.label, r.status, r.byName, r.reviewer, r.comment, r.reviewed]
                  .join(' ')
                  .toLowerCase()
                  .includes(kw),
            )
            if (!rows.length) {
              return (
                <div className="rounded-[1.375rem] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
                  <b className="mb-1 block text-[1.25rem] text-[var(--ink)]">
                    {histQuery.data?.length ? '沒有符合的紀錄' : '還沒有已核准或已退回的紀錄'}
                  </b>
                  {histQuery.data?.length ? '試試換個關鍵字。' : '審核過的表單會顯示在這裡。'}
                </div>
              )
            }
            return (
              <div className="stack-tbl overflow-x-auto rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] shadow-sm">
                <table className="w-full border-collapse text-left text-[1rem]">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] font-semibold text-[var(--mute)]">
                      <th className="px-5 py-3.5">表單</th>
                      <th className="px-5 py-3.5">期別</th>
                      <th className="px-5 py-3.5">結果</th>
                      <th className="px-5 py-3.5">填寫人</th>
                      <th className="px-5 py-3.5">審核人</th>
                      <th className="px-5 py-3.5">審核時間</th>
                      <th className="px-5 py-3.5">審核意見</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {rows.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => onNavigate(`rec/${r.id}`)}
                        className="go cursor-pointer transition hover:bg-[var(--soft)]/60"
                      >
                        <td className="st-main px-5 py-4 font-semibold">{r.name}</td>
                        <td className="px-5 py-4 whitespace-nowrap tabular-nums">{r.label}</td>
                        <td className="px-5 py-4 whitespace-nowrap">
                          <StatusPill status={r.status} />
                        </td>
                        <td className="px-5 py-4">{r.byName}</td>
                        <td className="px-5 py-4">{r.reviewer}</td>
                        <td className="px-5 py-4 whitespace-nowrap tabular-nums text-[var(--mute)]">
                          {String(r.reviewed || '').slice(0, 16)}
                        </td>
                        <td className="px-5 py-4 text-[var(--mute)]">{r.comment || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          })()}
        </>
      )}
    </div>
  )
}
