import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall, safeHref } from '@/api/client'
import type { OldFile, OldForm, OldFormFiles } from '@/api/types'
import { Empty, Fail, Ic, Loading, Row, Search } from '@/components/ui/kit'
import { BackBar } from '@/features/record/RecordView'
import { fullDay, periodText } from '@/lib/format'

/** 網站啟用前就填好的檔案：哪些表單有、各有幾個 */
export const useOldForms = (on = true) =>
  useQuery({ queryKey: ['oldForms'], queryFn: () => apiCall<OldForm[]>('oldForms'), enabled: on })

const years = (a: number, b: number) => (a === b ? `${a} 年` : `${a} 到 ${b} 年`)
const byName = new Intl.Collator('zh-Hant', { numeric: true }).compare
const sizeText = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

export function OldForms({ q, onNavigate }: { q: string; onNavigate: (hash: string) => void }) {
  const { data: list, error, refetch } = useOldForms()
  if (error && !list) return <Fail error={error} onRetry={() => void refetch()} />
  if (!list) return <Loading />
  const kw = q.trim().toLowerCase()
  const rows = list.filter((f) => !kw || `${f.name} ${f.item}`.toLowerCase().includes(kw))
  if (!rows.length) return <Empty title={kw ? `找不到「${q.trim()}」` : '沒有你可以看的紀錄'}>{kw ? '換個關鍵字試試。' : null}</Empty>
  return (
    <>
      <ul className="rows card narrow">
        {rows.map((f) => (
          <Row
            key={f.no}
            title={f.name}
            onClick={() => onNavigate(`old/${f.alias}`)}
            info={
              <>
                <span>{f.n} 個檔案</span>
                <span>{years(f.from, f.to)}</span>
                {f.item && <span>項次 {f.item}</span>}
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
              <th>年度</th>
              <th>檔案</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.no} onClick={() => onNavigate(`old/${f.alias}`)}>
                <td className="q nw">{f.item || '—'}</td>
                <td>
                  <button type="button" title={f.name}>
                    {f.name}
                  </button>
                </td>
                <td className="q nw">{years(f.from, f.to)}</td>
                <td className="q nw">{f.n} 個</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** 直接打開這張表單的雲端資料夾。沒有權限（職位權限的「打開表單的雲端資料夾」）就沒有網址，也不顯示 */
export const FolderLink = ({ url }: { url?: string }) => {
  const href = safeHref(url)
  return href ? (
    <a className="btn" href={href} target="_blank" rel="noopener noreferrer">
      <Ic n="folder" />
      雲端資料夾
    </a>
  ) : null
}

/** 一張表單以前的檔案。連結十分鐘就失效，所以停在頁面上時每五分鐘換一次新的 */
export const useOldFiles = (formNo = '') =>
  useQuery({
    queryKey: ['oldFiles', formNo],
    queryFn: () => apiCall<OldFormFiles>('oldFiles', formNo),
    enabled: !!formNo,
    staleTime: 0,
    gcTime: 60_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: 'always',
  })

export interface OldPeriod {
  label: string
  end: string
  files: OldFile[]
}
/** 看得出是哪一期的檔案，同一期放在一起，新的在前面 */
export function oldPeriods(files: OldFile[] = []): OldPeriod[] {
  const by = new Map<string, OldPeriod>()
  for (const f of files) {
    if (!f.at) continue
    const p = by.get(f.at.label)
    if (p) p.files.push(f)
    else by.set(f.at.label, { ...f.at, files: [f] })
  }
  const list = [...by.values()].sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : 0))
  for (const p of list) p.files.sort((a, b) => byName(a.name, b.name))
  return list
}

interface OldFilesViewProps {
  formNo: string
  /** 只看這一期；沒有就是全部 */
  at?: string
  onNavigate: (hash: string) => void
  onBack: (fallback: string) => void
}

export function OldFilesView({ formNo, at, onNavigate, onBack }: OldFilesViewProps) {
  const [q, setQ] = useState('')
  const [year, setYear] = useState('')
  const { data: x, error, refetch } = useOldFiles(formNo)
  const back = <BackBar onClick={() => onBack(at ? `form/${formNo}` : 'forms/old')} />
  if (error && !x) {
    return (
      <>
        {back}
        <Fail error={error} onRetry={() => void refetch()} />
      </>
    )
  }
  if (!x) return <>{back}<Loading title /></>

  const kw = q.trim().toLowerCase()
  const files = at ? x.files.filter((f) => f.at?.label === at) : x.files
  const list = [...new Set(files.map((f) => f.year))]
  // 同一個資料夾的放在一起，檔名照數字排（2 在 10 前面）
  const rows = files
    .filter((f) => (!year || String(f.year) === year) && (!kw || `${f.name} ${f.dir}`.toLowerCase().includes(kw)))
    .sort((a, b) => b.year - a.year || byName(a.dir, b.dir) || byName(a.name, b.name))
  return (
    <>
      {back}
      <div className="head">
        <h1 className="t1" tabIndex={-1}>
          {x.name}
        </h1>
        <p className="sub">以前的紀錄，{at && `${periodText(at)}，`}共 {files.length} 個檔案，打開要等幾秒。</p>
        {(at || x.folder) && (
          <div className="acts">
            {at && (
              <button type="button" className="btn" onClick={() => onNavigate(`old/${formNo}`)}>
                看全部 {x.files.length} 個
              </button>
            )}
            <FolderLink url={x.folder} />
          </div>
        )}
      </div>
      {files.length > 1 && (
        <div className="bar">
          <Search value={q} label="搜尋檔名或資料夾" onChange={setQ} />
          {list.length > 1 && (
            <select className="in" aria-label="年度" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">全部年度</option>
              {list.map((y) => (
                <option key={y} value={y}>
                  {y} 年
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {!rows.length ? (
        <Empty title={kw ? `找不到「${q.trim()}」` : '沒有檔案'}>{kw ? '換個關鍵字，或改看「全部年度」。' : null}</Empty>
      ) : (
        <>
          <ul className="rows card narrow">
            {rows.map((f) => (
              <Row
                key={f.url}
                title={f.name}
                href={f.url}
                info={
                  <>
                    <span>{f.year} 年</span>
                    <span>{f.dir}</span>
                  </>
                }
              />
            ))}
          </ul>
          <div className="card">
            <table className="dt">
              <thead>
                <tr>
                  <th>檔案</th>
                  <th>原本的資料夾</th>
                  <th>年度</th>
                  <th>大小</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <tr key={f.url} title={`最後修改：${fullDay(f.date)}`}>
                    <td>
                      <a href={f.url} target="_blank" rel="noopener noreferrer">
                        {f.name}
                      </a>
                    </td>
                    <td className="q">{f.dir}</td>
                    <td className="q nw">{f.year} 年</td>
                    <td className="q nw">{sizeText(f.size)}</td>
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
