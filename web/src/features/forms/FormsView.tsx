import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall, storage } from '@/api/client'
import { myRecords } from '@/api/flow'
import type { BootData, FormListItem } from '@/api/types'
import { Empty, Fail, Ic, Loading, Pills, Row, Search, St } from '@/components/ui/kit'
import { Tips } from '@/components/ui/Tips'
import { names, periodText } from '@/lib/format'
import { OldForms } from './OldFiles'
import { countTags, Tags, TagSheet } from './Tags'

interface FormsViewProps {
  boot: BootData
  sub?: string
  onNavigate: (hash: string) => void
}

const CLOSED = '還沒開放'
/** 不是固定時間填的兩類；首頁的「快速入口」也直接開這兩類 */
export const NEWCOMER = '新入住'
export const ON_DEMAND = '有需要時'
const PICK_KEY = 'rf_formsf'
export const pickForms = (pick: string) => storage.set(PICK_KEY, { pick })

const isNewcomer = (f: FormListItem) => f.cycles.includes('新入住')
const verb = (f: FormListItem) => (f.tags?.length ? '改標籤' : '寫標籤')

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
      <Search value={q} label={{ mine: '搜尋表單名稱或期別', old: '搜尋表單名稱或項次', forms: '搜尋表單、項次、標籤或負責的人' }[tab]} onChange={setQ} />
      {tab === 'mine' ? (
        <Mine q={q} onNavigate={onNavigate} />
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
  const [tag, setTag] = useState('')
  const [editing, setEditing] = useState<FormListItem | null>(null)
  const box = useRef<HTMLTableElement>(null)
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
    [CLOSED]: (f) => !f.ready,
  }
  const tags = countTags(list)
  /** 選的標籤被拿掉了，就回到看全部 */
  const only = tags.find(([t]) => t.toLowerCase() === tag.toLowerCase())?.[0] || ''
  const hasTag = (f: FormListItem) => !only || !!f.tags?.some((t) => t.toLowerCase() === only.toLowerCase())
  const found = (f: FormListItem) =>
    !kw || [f.name, f.item, f.resp, ...f.assignees, ...f.cycles, ...(f.tags || [])].join(' ').toLowerCase().includes(kw)
  const hit = (f: FormListItem) => found(f) && hasTag(f)
  const options = Object.keys(kinds)
    .map((v) => ({ v, n: list.filter((f) => kinds[v](f) && hit(f)).length }))
    .filter((o) => o.v !== CLOSED || o.n || pick === CLOSED)
  const cur = kinds[pick] ? pick : '全部'
  const rows = list.filter((f) => kinds[cur](f) && hit(f))
  const open = (f: FormListItem) => onNavigate(`form/${boot.aliases?.[f.no] || f.no}`)
  const who = (f: FormListItem) => names(f.assignees, f.resp || '—')
  const canTag = !!boot.perms?.['forms.manage'] && list.some((f) => f.tags)
  const tagCol = canTag || tags.length > 0
  const nameOf = (f: FormListItem) => `${f.name}${f.sys === false ? '（凱琳已有）' : ''}`

  return (
    <>
      <div className="bar kinds">
        <Pills label="篩選表單" value={cur} options={options} onChange={setPick} />
        {tags.length > 0 && (
          <select className="in" aria-label="依標籤篩選" value={only} onChange={(e) => setTag(e.target.value)}>
            <option value="">所有標籤</option>
            {tags.map(([t]) => (
              <option key={t} value={t}>
                {t}（{list.filter((f) => kinds[cur](f) && found(f) && f.tags?.some((x) => x.toLowerCase() === t.toLowerCase())).length}）
              </option>
            ))}
          </select>
        )}
      </div>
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
                side={
                  canTag && (
                    <button type="button" className="btn step" aria-label={`${verb(f)}：${f.name}`} onClick={() => setEditing(f)}>
                      <Ic n="tag" />
                    </button>
                  )
                }
              >
                <Tags list={f.tags} />
              </Row>
            ))}
          </ul>
          <div className="card">
            <table ref={box} className="dt">
              <thead>
                <tr>
                  <th>項次</th>
                  <th>表單</th>
                  <th>週期</th>
                  <th>負責</th>
                  {tagCol && <th>標籤</th>}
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
                    {tagCol && (
                      <td onClick={canTag ? (e) => e.stopPropagation() : undefined}>
                        <span className="tagcell">
                          <Tags list={f.tags} />
                          {canTag && (
                            <button
                              type="button"
                              className="btn step"
                              data-tip={verb(f)}
                              aria-label={`${verb(f)}：${f.name}`}
                              onClick={() => setEditing(f)}
                            >
                              <Ic n="tag" />
                            </button>
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {canTag && <Tips box={box} />}
          </div>
        </>
      )}
      {editing && <TagSheet form={editing} used={tags.map(([t]) => t)} onClose={() => setEditing(null)} />}
    </>
  )
}

function Mine({ q, onNavigate }: { q: string; onNavigate: (hash: string) => void }) {
  const { data: list, error, refetch } = useQuery({ queryKey: ['myRecords'], queryFn: myRecords })
  if (error && !list) return <Fail error={error} onRetry={() => void refetch()} />
  if (!list) return <Loading />
  if (!list.length) return <Empty title="還沒有紀錄">送審過的表單會出現在這裡。</Empty>
  const kw = q.trim().toLowerCase()
  const rows = list.filter((r) => !kw || `${r.name} ${r.label} ${periodText(r.label)}`.toLowerCase().includes(kw))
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
