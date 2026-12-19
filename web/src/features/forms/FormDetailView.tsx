import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Download, PenLine, Plus } from 'lucide-react'
import { apiCall, formatError } from '@/api/client'
import type { BootData, ExportFileItem, OpenFormData } from '@/api/types'
import { ActionBtn, ModalShell, PageSkeleton, StatusPill } from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { toast } from '@/components/ui/toast'

interface FormDetailViewProps {
  boot: BootData
  formNo: string
  fromOverview: boolean
  onNavigate: (hash: string) => void
}

export function FormDetailView({
  boot,
  formNo,
  fromOverview,
  onNavigate,
}: FormDetailViewProps) {
  const [month, setMonth] = useState(boot.today.slice(0, 7))
  const [exporting, setExporting] = useState(false)
  const [exportDone, setExportDone] = useState(0)
  const [filesModal, setFilesModal] = useState<ExportFileItem[] | null>(null)

  const { data: x, isLoading, error } = useQuery({
    queryKey: ['openForm', formNo],
    queryFn: () => apiCall<OpenFormData>('openForm', formNo),
  })

  if (isLoading) return <PageSkeleton />
  if (error || !x) {
    return (
      <div className="rounded-2xl bg-[var(--coralbg)] p-5 text-[var(--coral)]">
        {formatError(error)}
      </div>
    )
  }

  const f = x.form
  const alias = boot.aliases?.[f.no] || f.no

  async function handleExportMonth() {
    setExporting(true)
    try {
      const files = await apiCall<ExportFileItem[]>('exportMonth', f.no, month)
      setExportDone((n) => n + 1)
      setFilesModal(files)
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      setExporting(false)
    }
  }

  const metaParts = [
    f.item && `評鑑項次 ${f.item}`,
    f.cycles.length && `週期 ${f.cycles.join('、')}`,
    `負責 ${f.assignees.join('、') || `${f.resp}（尚未對應到同仁）`}`,
    `審核 ${f.reviewers.join('、') || f.sup || '—'}`,
  ].filter(Boolean)

  return (
    <div className="flex flex-col gap-5">
      <div>
        <ActionBtn
          variant="clear"
          size="md"
          icon={<ArrowLeft className="size-4" />}
          iconPosition="start"
          onClick={() => onNavigate(fromOverview ? 'overview' : 'forms')}
        >
          {fromOverview ? '返回總覽' : '表單列表'}
        </ActionBtn>
      </div>

      <div>
        <h2 className="m-0 text-[1.625rem] font-bold text-[var(--ink)]">{f.name}</h2>
        <p className="mt-1.5 mb-0 text-[0.9375rem] text-[var(--mute)]">{metaParts.join('｜')}</p>
        {f.note && <p className="mt-1 mb-0 text-[0.875rem] text-[var(--mute)]">備註：{f.note}</p>}
      </div>

      {!f.event ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {x.canFill && (
              <ActionPill>
                <ActionPillBtn
                  variant="primary"
                  defaultOpen
                  icon={<PenLine className="size-4" />}
                  label="填寫本期"
                  onClick={() => onNavigate(`fill/${alias}/${x.periods[0]?.pa || ''}`)}
                />
              </ActionPill>
            )}
            {f.monthExport && (
              <div className="ml-auto flex flex-wrap items-center gap-2.5">
                <input
                  type="month"
                  aria-label="選擇彙整月份"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="af-input w-auto min-w-[10.5rem]"
                />
                <ActionPill>
                  <ActionPillBtn
                    defaultOpen
                    loading={exporting}
                    doneTick={exportDone}
                    doneLabel="已輸出"
                    icon={<Download className="size-4" />}
                    label={exporting ? '輸出中…' : '輸出月彙整'}
                    onClick={() => void handleExportMonth()}
                  />
                </ActionPill>
              </div>
            )}
          </div>

          <div className="stack-tbl overflow-x-auto rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] shadow-sm">
            <table className="w-full border-collapse text-left text-[1rem]">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] font-semibold text-[var(--mute)]">
                  <th className="px-5 py-3.5">期別</th>
                  <th className="px-5 py-3.5">應完成日</th>
                  <th className="px-5 py-3.5">狀態</th>
                  <th className="px-5 py-3.5">填寫人</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {x.periods.map((p) => (
                  <tr
                    key={`${p.cycle}-${p.label}`}
                    onClick={() =>
                      onNavigate(
                        p.id ? `rec/${p.id}` : `fill/${f.no}/${p.cycle}/${p.label}`,
                      )
                    }
                    className={`go cursor-pointer transition hover:bg-[var(--soft)]/60 ${
                      p.late ? 'late shadow-[inset_4px_0_0_var(--coral)]' : ''
                    }`}
                  >
                    <td className="st-main px-5 py-4 font-semibold whitespace-nowrap tabular-nums">
                      {p.label}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap tabular-nums text-[var(--mute)]">
                      {p.due} 到期
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <StatusPill status={p.status} late={p.late} />
                    </td>
                    <td className="px-5 py-4 text-[var(--ink)]">{p.by || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          {x.canFill && (
            <div>
              <ActionPill>
                <ActionPillBtn
                  variant="primary"
                  defaultOpen
                  icon={<Plus className="size-4" />}
                  label="新增一筆"
                  onClick={() => onNavigate(`new/${alias}`)}
                />
              </ActionPill>
            </div>
          )}

          {x.records.length ? (
            <div className="stack-tbl overflow-x-auto rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] shadow-sm">
              <table className="w-full border-collapse text-left text-[1rem]">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] font-semibold text-[var(--mute)]">
                    <th className="px-5 py-3.5">日期</th>
                    <th className="px-5 py-3.5">摘要</th>
                    <th className="px-5 py-3.5">狀態</th>
                    <th className="px-5 py-3.5">填寫人</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {x.records.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => onNavigate(`rec/${r.id}`)}
                      className="go cursor-pointer transition hover:bg-[var(--soft)]/60"
                    >
                      <td className="px-5 py-4 whitespace-nowrap tabular-nums text-[var(--mute)]">
                        {r.label}
                      </td>
                      <td className="st-main px-5 py-4 font-semibold text-[var(--ink)]">
                        {r.summary || r.label}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <StatusPill status={r.status} />
                      </td>
                      <td className="px-5 py-4 text-[var(--ink)]">{r.byName || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-[1.375rem] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
              <b className="mb-1 block text-[1.25rem] text-[var(--ink)]">還沒有紀錄</b>
              有發生時按「新增一筆」。
            </div>
          )}
        </>
      )}

      {filesModal && (
        <ModalShell title="已輸出" onClose={() => setFilesModal(null)}>
          <p className="mt-0 text-[0.9375rem] text-[var(--mute)]">
            檔案已存到雲端「例行表單輸出」資料夾。
          </p>
          <div className="my-4 flex flex-col gap-2">
            {filesModal.map((file) => (
              <a
                key={file.url}
                href={file.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
              >
                {file.name}
              </a>
            ))}
          </div>
          <div className="flex justify-end">
            <ActionBtn variant="primary" size="md" onClick={() => setFilesModal(null)}>
              關閉
            </ActionBtn>
          </div>
        </ModalShell>
      )}
    </div>
  )
}
