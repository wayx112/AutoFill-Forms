import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall, formatError } from '@/api/client'
import type { BootData, ExportFileItem, OpenFormData } from '@/api/types'
import { Empty, Fail, Ic, Loading, Row, St } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { KAI_DONE, KaiBox } from '@/features/record/KaiBox'
import { BackBar, FilesAsk } from '@/features/record/RecordView'
import { dayText, names, periodText } from '@/lib/format'
import { FolderLink, oldPeriods, useOldFiles, useOldForms } from './OldFiles'
import { TagPick } from './Tags'

/** 以前的檔案先列幾期，其他的按「看全部」才出現 */
const OLD_FIRST = 12

interface FormRow {
  key: string
  title: string
  info: string
  state?: string
  by?: string
  /** 站內的頁面，或開新分頁的檔案 */
  go?: string
  href?: string
  /** 排順序用的最後一天 */
  end: string
}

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
  const [allOld, setAllOld] = useState(false)
  const { data: x, error, refetch } = useQuery({
    queryKey: ['openForm', formNo],
    queryFn: () => apiCall<OpenFormData>('openForm', formNo),
  })
  const old = useOldForms(!!boot.features?.old).data?.find((f) => f.no === x?.form.no)
  const oldFiles = useOldFiles(old?.alias).data?.files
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
  const past = oldPeriods(oldFiles)
  const pastLabels = new Set(past.map((p) => p.label))
  const own: FormRow[] = f.event
    ? x.records.map((r) => ({
        key: r.id,
        title: r.summary || periodText(r.label),
        info: r.summary ? periodText(r.label) : '',
        state: r.status,
        by: r.byName,
        go: `rec/${r.id}`,
        end: '9',
      }))
    : x.periods
        // 以前的檔案已經有這一期，網站上那一期又還沒填：只留有檔案的那一列
        .filter((p, i) => !i || p.id || p.late || !pastLabels.has(p.label))
        .map((p) => ({
          key: `${p.cycle}-${p.label}`,
          title: periodText(p.label),
          info: `${dayText(p.due)}到期`,
          state: p.late && !p.status ? '逾期' : p.status || (f.kai ? '還沒確認' : ''),
          by: p.by,
          go: p.id ? `rec/${p.id}` : `fill/${alias}/${p.pa || `${p.cycle}/${p.label}`}`,
          end: p.due,
        }))
  const olds: FormRow[] = (allOld ? past : past.slice(0, OLD_FIRST)).map((p) => {
    const n = p.files.length
    const name = p.files[0].name.replace(/\.\w{2,4}$/, '')
    return {
      key: `old-${p.label}`,
      title: !f.event ? periodText(p.label) : n > 1 ? `${name} 等 ${n} 個檔案` : name,
      info: f.event ? periodText(p.label) : '',
      state: n > 1 && !f.event ? `以前的檔案 ${n} 個` : '以前的檔案',
      ...(n > 1 ? { go: `old/${old?.alias}/${p.label}` } : { href: p.files[0].url }),
      end: p.end,
    }
  })
  const rows = [...own, ...olds]
  if (olds.length) rows.sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : 0))
  const cur = x.periods[0]
  // 在凱琳做的表：這一期直接在這裡打開、確認，不用再點進去一頁
  const kaiRec = f.kai && (f.event ? {} : cur && ['', KAI_DONE].includes(cur.status || '') ? { ...cur, byName: cur.by } : null)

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
          {names(f.assignees, `${f.resp || '還沒有人'}（還沒對應到同仁）`)}
          {f.kai ? '負責' : `填寫，${names(f.reviewers, f.sup || '主管')}審核`}
        </p>
        {f.note && <p className="note">{f.note}</p>}
        {f.tag && (
          <p className="tagline">
            標籤
            <TagPick form={f} can={!!boot.perms?.['forms.manage']} />
          </p>
        )}
        <div className="acts">
          {x.canFill && !kaiRec && (f.event || cur) && (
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

      {f.kai && kaiRec && (
        <KaiBox
          title={!f.event ? periodText(cur.label) : x.canFill ? '新的一筆' : undefined}
          form={f}
          kai={f.kai}
          rec={kaiRec}
          canFill={x.canFill}
          onDone={() => void refetch()}
        />
      )}

      {!rows.length ? (
        <Empty title="還沒有紀錄">
          {f.kai ? '按過「確認完成」會出現在這裡。' : f.event ? '有發生時按「新增一筆」。' : '開始填寫後會出現在這裡。'}
        </Empty>
      ) : (
        <>
          <ul className="rows card narrow">
            {rows.map((r) => (
              <Row
                key={r.key}
                title={r.title}
                href={r.href}
                onClick={() => r.go && onNavigate(r.go)}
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
                  <th>{f.kai ? '確認的人' : '填寫的人'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} onClick={() => r.go && onNavigate(r.go)}>
                    <td>
                      {r.href ? (
                        <a href={r.href} target="_blank" rel="noopener noreferrer">
                          {r.title}
                        </a>
                      ) : (
                        <button type="button">{r.title}</button>
                      )}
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
          {!allOld && past.length > OLD_FIRST && (
            <div className="acts" style={{ marginTop: 14 }}>
              <button type="button" className="btn" onClick={() => setAllOld(true)}>
                看以前的全部 {past.length} {f.event ? '筆' : '期'}
              </button>
            </div>
          )}
        </>
      )}
      {files && <FilesAsk files={files} onClose={() => setFiles(null)} />}
    </>
  )
}
