import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiCall, errorCode, formatError } from '@/api/client'
import type { CampusSettings } from '@/api/types'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { Err, Fail, Foot, Loading } from '@/components/ui/kit'
import { ModalShell } from '@/components/ui/Sheet'
import { toast } from '@/components/ui/toast'
import { dayText } from '@/lib/format'

type Campus = CampusSettings['list'][number]

/** 系統設定的「院區」：每個院區各自的名稱和啟用日期。存在網站自己的資料庫，不經過 Google，馬上就好 */
export function CampusSection({ onSaved }: { onSaved: () => void }) {
  const [edit, setEdit] = useState<Campus | null>(null)
  const { data, error, refetch } = useQuery({
    queryKey: ['getCampuses'],
    queryFn: () => apiCall<CampusSettings>('getCampuses'),
  })
  const list = data?.list.filter((c) => c.name) || []
  return (
    <section className="rounded-[1.375rem] bg-[var(--card)] p-5">
      <h3 className="m-0 mb-1 text-[1.1875rem] font-bold">院區</h3>
      <p className="m-0 mb-3 text-[0.875rem] text-[var(--mute)]">
        紀錄、待辦和審核照院區分開，只看得到自己院區的；院區是「總部」的人全部都看得到。下面其他的設定，每個院區共用。
      </p>
      {!data ? (
        error ? (
          <Fail error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <div className="mt-2 divide-y divide-[var(--line)]">
          {list.map((c) => (
            <div key={c.name} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <div className="text-[1rem] font-semibold text-[var(--ink)]">{c.name}</div>
                <div className="text-[0.875rem] text-[var(--mute)]">
                  {[c.start ? `${dayText(c.start)}啟用` : '還沒啟用', `${c.people} 人`, c.org].filter(Boolean).join('，')}
                </div>
              </div>
              <button type="button" className="btn sm" aria-label={`設定${c.name}`} onClick={() => setEdit(c)}>
                設定
              </button>
            </div>
          ))}
          <div className="py-3">
            <div className="text-[1rem] font-semibold text-[var(--ink)]">總部</div>
            <div className="text-[0.875rem] text-[var(--mute)]">
              {data.hq ? `${data.hq} 人` : '還沒有人，到「人員」把院區改成總部'}
            </div>
          </div>
        </div>
      )}
      {edit && data && (
        <CampusAsk
          campus={edit}
          data={data}
          onClose={() => setEdit(null)}
          onDone={() => {
            setEdit(null)
            onSaved()
          }}
        />
      )}
    </section>
  )
}

function CampusAsk({ campus: c, data, onClose, onDone }: { campus: Campus; data: CampusSettings; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient()
  const [org, setOrg] = useState(c.org)
  const [start, setStart] = useState(c.start)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  /** 第一個院區本來就在用，一定要有日期 */
  const first = data.list[0]?.name === c.name
  const same = org.trim() === c.org && start === c.start

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (same) return onClose()
    if (first && !start) return setErr('請選一個日期')
    setBusy(true)
    setErr('')
    try {
      const next = await apiCall<CampusSettings>('saveCampus', {
        campus: c.name,
        ...(org.trim() !== c.org && { org: org.trim() }),
        ...(start !== c.start && { start }),
        rev: data.rev,
      })
      qc.setQueryData(['getCampuses'], next)
      for (const k of ['myTodo', 'overview', 'openForm', 'getLog']) void qc.invalidateQueries({ queryKey: [k] })
      toast.success(`已儲存${c.name}的設定`)
      onDone()
    } catch (e) {
      setErr(formatError(e))
      if (errorCode(e) === 'conflict') void qc.invalidateQueries({ queryKey: ['getCampuses'] })
      setBusy(false)
    }
  }

  return (
    <ModalShell title={`${c.name}的設定`} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1">
          <label htmlFor="campus-start" className="text-[0.9375rem] font-semibold">
            啟用日期
          </label>
          <DateTimePicker id="campus-start" kind="date" value={start} onChange={setStart} ariaLabel="啟用日期" />
          <span className="text-[0.875rem] text-[var(--mute)]">
            從這一天開始算待辦和逾期。{!first && '還沒選之前可以先試填，不會提醒，也不會算逾期。'}
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="campus-org" className="text-[0.9375rem] font-semibold">
            機構名稱
          </label>
          <input id="campus-org" className="af-input" maxLength={60} value={org} placeholder={data.org} onChange={(e) => setOrg(e.target.value)} />
          <span className="text-[0.875rem] text-[var(--mute)]">印在{c.name}的表單和信件上。空白就用共用的名稱。</span>
        </div>
        {err && <Err>{err}</Err>}
        <Foot>
          <button type="button" className="btn big" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn go big" disabled={busy}>
            {busy ? '儲存中…' : '儲存'}
          </button>
        </Foot>
      </form>
    </ModalShell>
  )
}
