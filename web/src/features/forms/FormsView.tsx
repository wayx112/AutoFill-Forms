import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall, storage } from '@/api/client'
import { myRecords } from '@/api/flow'
import type { BootData, FormListItem } from '@/api/types'
import { Empty, Fail, Loading, Pills, Row, Search, St } from '@/components/ui/kit'
import { names, periodText } from '@/lib/format'
import { OldForms } from './OldFiles'

interface FormsViewProps {
  boot: BootData
  sub?: string
  onNavigate: (hash: string) => void
}

const CLOSED = '還沒開放'
/** 不是固定時間填的兩類；首頁的「快速入口」也直接開這兩類 */
export const NEWCOMER = '新入住'
export const ON_DEMAND = '有需要時'
const KAI = '凱琳'
const PICK_KEY = 'rf_formsf'
export const pickForms = (pick: string) => storage.set(PICK_KEY, { pick })

const isNewcomer = (f: FormListItem) => f.cycles.includes('新入住')

export function FormsView({ boot, sub, onNavigate }: FormsViewProps) {
  const [q, setQ] = useState('')
  const hasMine = !!boot.features?.myRecords
  const hasOld = !!boot.features?.old
  const tab = sub === 'mine' && hasMine ? 'mine' : sub === 'old' && hasOld ? 'old' : 'forms'
  return (
    <>
      <div className="head">
        <h1 className="t1" tabIndex={-1}>
          表單中心
        </h1>
      </div>
      {(hasMine || hasOld) && (
        <Pills
          label="看表單或紀錄"
          value={tab}
          options={[
            { v: 'forms', t: '表單' },
            ...(hasMine ? [{ v: 'mine', t: '我的紀錄' }] : []),
            ...(hasOld ? [{ v: 'old', t: '以前的紀錄' }] : []),
          ]}
          onChange={(v) => onNavigate(v === 'forms' ? v : `forms/${v}`)}
        />
      )}
      <Search value={q} label={{ mine: '搜尋表單名稱或期別', old: '搜尋表單名稱或項次', forms: '搜尋表單名稱、項次或負責的人' }[tab]} onChange={setQ} />
      {tab === 'mine' ? (
        <Mine q={q} many={!!boot.campuses} onNavigate={onNavigate} />
      ) : tab === 'old' ? (
        <OldForms q={q} onNavigate={onNavigate} />
      ) : (
        <Forms q={q} boot={boot} onNavigate={onNavigate} />
      )}
    </>
  )
}

const NotFound = ({ q }: { q: string }) => (
  <Empty title={q ? `找不到「${q}」` : '這一類沒有表單'}>{q ? '換個關鍵字，或改看「全部」。' : '點「全部」看其他表單。'}</Empty>
)

function Forms({ q, boot, onNavigate }: { q: string; boot: BootData; onNavigate: (hash: string) => void }) {
  const [pick, setPick] = useState<string>(
    () => storage.get<{ pick?: string }>(PICK_KEY)?.pick || (boot.who.level < 3 ? '我負責的' : '全部'),
  )
  useEffect(() => pickForms(pick), [pick])
  const { data: list, error, refetch } = useQuery({
    queryKey: ['listForms'],
    queryFn: () => apiCall<FormListItem[]>('listForms'),
  })
  if (error && !list) return <Fail error={error} onRetry={() => void refetch()} />
  if (!list) return <Loading />
  if (!list.length) return <Empty title="還沒有可以填的表單">請系統管理員先開放表單。</Empty>

  const kw = q.trim().toLowerCase()
  const kinds: Record<string, (f: FormListItem) => boolean> = {
    全部: (f) => f.ready,
    我負責的: (f) => f.ready && f.mine,
    [NEWCOMER]: (f) => f.ready && isNewcomer(f),
    [ON_DEMAND]: (f) => f.ready && f.event && !isNewcomer(f),
    [KAI]: (f) => f.ready && !!f.kai,
    [CLOSED]: (f) => !f.ready,
  }
  const hit = (f: FormListItem) =>
    !kw || [f.name, f.item, f.resp, ...f.assignees, ...f.cycles, f.kai ? `${KAI} ${f.kai.fn}` : ''].join(' ').toLowerCase().includes(kw)
  const options = Object.keys(kinds)
    .map((v) => ({ v, n: list.filter((f) => kinds[v](f) && hit(f)).length }))
    .filter((o) => ![KAI, CLOSED].includes(o.v) || o.n || pick === o.v)
  const cur = kinds[pick] ? pick : '全部'
  const rows = list.filter((f) => kinds[cur](f) && hit(f))
  const open = (f: FormListItem) => onNavigate(`form/${boot.aliases?.[f.no] || f.no}`)
  const who = (f: FormListItem) => names(f.assignees, f.resp || '—')
  const nameOf = (f: FormListItem) => `${f.name}${f.kai ? '（凱琳）' : ''}`

  return (
    <>
      <Pills label="篩選表單" value={cur} options={options} onChange={setPick} />
      {!rows.length ? (
        <NotFound q={q.trim()} />
      ) : (
        <>
          <ul className="rows card narrow">
            {rows.map((f) => (
              <Row
                key={f.no}
                title={nameOf(f)}
                onClick={() => open(f)}
                info={
                  <>
                    <span>{f.cycles.join('、')}</span>
                    {f.item && <span>項次 {f.item}</span>}
                    {!f.ready && <span>{CLOSED}</span>}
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
                  <th>週期</th>
                  <th>負責</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <tr key={f.no} onClick={() => open(f)}>
                    <td className="q nw">{f.item || '—'}</td>
                    <td>
                      <button type="button">{nameOf(f)}</button>
                    </td>
                    <td className="q nw">{f.cycles.join('、')}</td>
                    <td className="q" title={f.assignees.join('、')}>
                      {f.ready ? who(f) : CLOSED}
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

function Mine({ q, many, onNavigate }: { q: string; /** 填過不只一個院區的，要寫明 */ many: boolean; onNavigate: (hash: string) => void }) {
  const { data: list, error, refetch } = useQuery({ queryKey: ['myRecords'], queryFn: myRecords })
  if (error && !list) return <Fail error={error} onRetry={() => void refetch()} />
  if (!list) return <Loading />
  if (!list.length) return <Empty title="還沒有紀錄">送審過的表單會出現在這裡。</Empty>
  const kw = q.trim().toLowerCase()
  const rows = list.filter((r) => !kw || `${r.name} ${(many && r.campus) || ''} ${r.label} ${periodText(r.label)}`.toLowerCase().includes(kw))
  if (!rows.length) return <NotFound q={q.trim()} />
  return (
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
              <th>狀態</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => onNavigate(`rec/${r.id}`)}>
                <td>
                  <button type="button">{r.name}</button>
                </td>
                {many && <td className="q nw">{r.campus}</td>}
                <td className="q nw">{periodText(r.label)}</td>
                <td className="nw">
                  <St s={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
