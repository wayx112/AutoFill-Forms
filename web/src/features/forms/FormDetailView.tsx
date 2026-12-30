import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall, formatError } from '@/api/client'
import type { BootData, ExportFileItem, FormListItem, OpenFormData } from '@/api/types'
import { Empty, Fail, Ic, Loading, Row, St } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { BackBar, FilesAsk } from '@/features/record/RecordView'
import { dayText, names, periodText } from '@/lib/format'
import { FolderLink, useOldForms } from './OldFiles'
import { countTags, Tags, TagSheet } from './Tags'

interface FormDetailViewProps {
  boot: BootData
  formNo: string
  onNavigate: (hash: string) => void
  onBack: (fallback: string) => void
}

/** 一張表的首頁：各期狀態，或（有需要時填的表）所有紀錄 */
export function FormDetailView({ boot, formNo, onNavigate, onBack }: FormDetailViewProps) {
  const [month, setMonth] = useState(boot.today.slice(0, 7))
  const [exporting, setExporting] = useState(false)
  const [files, setFiles] = useState<ExportFileItem[] | null>(null)
  const { data: x, error, refetch } = useQuery({
    queryKey: ['openForm', formNo],
    queryFn: () => apiCall<OpenFormData>('openForm', formNo),
  })
  const [tagging, setTagging] = useState(false)
  // 按下去才讀：別張表用過的標籤，讓人直接點
  const { data: forms } = useQuery({ queryKey: ['listForms'], queryFn: () => apiCall<FormListItem[]>('listForms'), enabled: tagging })
  const old = useOldForms(!!boot.features?.old).data?.find((f) => f.no === x?.form.no)
  const back = <BackBar onClick={() => onBack('forms')} />

  if (error && !x) {
    return (
      <>
        {back}
        <Fail error={error} onRetry={() => void refetch()} />
      </>
    )
  }
  if (!x) return <>{back}<Loading title /></>

  const f = x.form
  const alias = boot.aliases?.[f.no] || f.no
  const rows = f.event
    ? x.records.map((r) => ({
        key: r.id,
        title: r.summary || periodText(r.label),
        info: r.summary ? periodText(r.label) : '',
        state: r.status,
        by: r.byName,
        go: `rec/${r.id}`,
      }))
    : x.periods.map((p) => ({
        key: `${p.cycle}-${p.label}`,
        title: periodText(p.label),
        info: `${dayText(p.due)}到期`,
        state: p.late && !p.status ? '逾期' : p.status,
        by: p.by,
        go: p.id ? `rec/${p.id}` : `fill/${alias}/${p.pa || `${p.cycle}/${p.label}`}`,
      }))
  const cur = x.periods[0]

  async function exportMonth() {
    setExporting(true)
    try {
      setFiles(await apiCall<ExportFileItem[]>('exportMonth', f.no, month))
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      {back}
      <div className="head">
        <h1 className="t1" tabIndex={-1}>
          {f.name}
        </h1>
        <p className="sub">
          {[f.cycles.join('、'), f.item && `項次 ${f.item}`].filter(Boolean).join('，')}
          <br />
          {names(f.assignees, `${f.resp || '還沒有人'}（還沒對應到同仁）`)}填寫，{names(f.reviewers, f.sup || '主管')}
          審核
        </p>
        {f.note && <p className="note">{f.note}</p>}
        <Tags list={f.tags} />
        <div className="acts">
          {x.canFill && (f.event || cur) && (
            <button
              type="button"
              className="btn go"
              onClick={() => onNavigate(f.event ? `new/${alias}` : cur.id ? `rec/${cur.id}` : `fill/${alias}/${cur.pa || ''}`)}
            >
              <Ic n={f.event ? 'plus' : 'pen'} />
              {f.event ? '新增一筆' : cur.status ? '打開這一期' : '填寫這一期'}
            </button>
          )}
          {old && (
            <button type="button" className="btn" onClick={() => onNavigate(`old/${old.alias}`)}>
              以前的紀錄 {old.n} 個
            </button>
          )}
          <FolderLink url={x.folder} />
          {f.tags && boot.perms?.['forms.manage'] && (
            <button type="button" className="btn" onClick={() => setTagging(true)}>
              <Ic n="tag" />
              {f.tags.length ? '改標籤' : '寫標籤'}
            </button>
          )}
          {f.monthExport && (!boot.perms || boot.perms['records.export']) && (
            <>
              <input
                type="month"
                className="in"
                style={{ width: 'auto' }}
                aria-label="要彙整的月份"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
              <button type="button" className="btn" disabled={exporting} onClick={() => void exportMonth()}>
                <Ic n="down" />
                {exporting ? '輸出中…' : '輸出月彙整'}
              </button>
            </>
          )}
        </div>
      </div>

      {!rows.length ? (
        <Empty title="還沒有紀錄">{f.event ? '有發生時按「新增一筆」。' : '開始填寫後會出現在這裡。'}</Empty>
      ) : (
        <>
          <ul className="rows card narrow">
            {rows.map((r) => (
              <Row
                key={r.key}
                title={r.title}
                onClick={() => onNavigate(r.go)}
                info={
                  <>
                    {r.info && <span>{r.info}</span>}
                    {r.by && <span>{r.by}</span>}
                    <St s={r.state} />
                  </>
                }
              />
            ))}
          </ul>
          <div className="card">
            <table className="dt">
              <thead>
                <tr>
                  <th>{f.event ? '摘要' : '期別'}</th>
                  <th>{f.event ? '日期' : '到期'}</th>
                  <th>狀態</th>
                  <th>填寫的人</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} onClick={() => onNavigate(r.go)}>
                    <td>
                      <button type="button">{r.title}</button>
                    </td>
                    <td className="q nw">{r.info.replace('到期', '') || '—'}</td>
                    <td className="nw">
                      <St s={r.state} />
                    </td>
                    <td className="q">{r.by || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tagging && <TagSheet form={f} used={countTags(forms || []).map(([t]) => t)} onClose={() => setTagging(false)} />}
      {files && <FilesAsk files={files} onClose={() => setFiles(null)} />}
    </>
  )
}
