import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, Clock, Cloud, Filter, RefreshCw, Save, Search, X } from 'lucide-react'
import { apiCall, formatError } from '@/api/client'
import type { DutiesPageData, DutyItem, SettingsPageData } from '@/api/types'
import { AdaptiveInput, ModalShell, PageSkeleton, StatusPill } from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { toast } from '@/components/ui/toast'

/* ==================== 職務負責人 ==================== */
export function AdminDutiesTab() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [onlyEmpty, setOnlyEmpty] = useState(false)
  const [editing, setEditing] = useState<DutyItem | null>(null)

  const { data: pg, isLoading } = useQuery({
    queryKey: ['listDuties'],
    queryFn: () => apiCall<DutiesPageData>('listDuties'),
  })

  if (isLoading || !pg) return <PageSkeleton />

  const staffMap = new Map(pg.staff.map((s) => [s.row, s]))
  const kw = q.trim()
  const list = pg.duties.filter(
    (d) =>
      (!onlyEmpty || d.people.length === 0) &&
      (!kw ||
        d.title.includes(kw) ||
        d.people.some((r) => staffMap.get(r)?.name.includes(kw))),
  )

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-[15px] text-[var(--mute)]">
        指定每個表單「負責單位」職稱由誰負責，對應的表就會出現在該同仁的待辦裡。
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <AdaptiveInput
          size="md"
          className="w-full sm:w-72"
          start={<Search className="size-4 opacity-60" />}
          placeholder="搜尋職務或姓名…"
          value={q}
          onValueChange={setQ}
          clearLabel="清除搜尋"
        />
        <ActionPill sm>
          <ActionPillBtn
            defaultOpen
            pressed={onlyEmpty}
            variant={onlyEmpty ? 'primary' : 'default'}
            icon={<Filter className="size-4" />}
            label={onlyEmpty ? '✓ 只看沒人負責' : '只看沒人負責'}
            onClick={() => setOnlyEmpty((v) => !v)}
          />
        </ActionPill>
      </div>

      <div className="flex flex-col gap-2.5">
        {list.map((d) => (
          <button
            key={d.title}
            type="button"
            onClick={() => setEditing(d)}
            className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-5 py-4 text-left shadow-sm transition hover:shadow-md ${
              !d.people.length && d.resp ? 'border-l-4 border-l-[var(--coral)]' : ''
            }`}
          >
            <div className="min-w-[200px]">
              <b className="block text-[17px] text-[var(--ink)]">{d.title}</b>
              <span className="text-[14px] text-[var(--mute)]">
                {[d.resp && `負責 ${d.resp} 張表`, d.sup && `督促 ${d.sup} 張`]
                  .filter(Boolean)
                  .join('、') || '總表沒有用到'}
              </span>
            </div>
            <div className="flex flex-1 flex-wrap gap-1.5">
              {d.people.length ? (
                d.people
                  .map((r) => staffMap.get(r))
                  .filter(Boolean)
                  .map((a) => (
                    <span
                      key={a!.row}
                      className="rounded-full bg-[var(--lime)] px-3 py-0.5 text-[14px] font-semibold text-[var(--ink)]"
                    >
                      {a!.name}
                    </span>
                  ))
              ) : (
                <StatusPill status="還沒有人" late />
              )}
            </div>
            <span className="text-[15px] font-bold text-[var(--accent)]">變更 ›</span>
          </button>
        ))}
      </div>

      {editing && (
        <DutyEditModal
          duty={editing}
          staff={pg.staff}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            qc.setQueryData(['listDuties'], next)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function DutyEditModal({
  duty,
  staff,
  onClose,
  onSaved,
}: {
  duty: DutyItem
  staff: DutiesPageData['staff']
  onClose: () => void
  onSaved: (next: DutiesPageData) => void
}) {
  const [name, setName] = useState(duty.title)
  const [sel, setSel] = useState<Set<number>>(() => new Set(duty.people))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const toggle = (row: number) => {
    setSel((prev) => {
      const next = new Set(prev)
      if (next.has(row)) next.delete(row)
      else next.add(row)
      return next
    })
  }

  async function handleSave() {
    setBusy(true)
    setErr('')
    try {
      let next = await apiCall<DutiesPageData>('saveDuty', {
        title: duty.title,
        rows: [...sel],
      })
      const nm = name.trim()
      if (nm && nm !== duty.title) {
        next = await apiCall<DutiesPageData>('renameDuty', { from: duty.title, to: nm })
      }
      toast.success('已儲存職務負責人')
      onSaved(next)
    } catch (er) {
      setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalShell title={duty.title} wide onClose={onClose}>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold">職務名稱</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className="af-input" />
        </label>
        <div className="max-h-72 overflow-y-auto rounded-2xl border border-[var(--line)] p-3">
          {staff.map((a) => (
            <label
              key={a.row}
              className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-[var(--soft)]"
            >
              <input
                type="checkbox"
                checked={sel.has(a.row)}
                onChange={() => toggle(a.row)}
                className="size-5 accent-[var(--accent)]"
              />
              <b>{a.name}</b>
              <span className="text-[14px] text-[var(--mute)]">{a.title}</span>
            </label>
          ))}
        </div>
        {err && <p className="m-0 text-[15px] font-semibold text-[var(--coral)]">{err}</p>}
        <div className="flex justify-end">
          <ActionPill>
            <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={onClose} />
            <ActionPillBtn
              variant="primary"
              defaultOpen
              disabled={busy}
              icon={<Save className="size-4" />}
              label={busy ? '儲存中…' : '儲存'}
              onClick={() => void handleSave()}
            />
          </ActionPill>
        </div>
      </div>
    </ModalShell>
  )
}

/* ==================== 系統設定 ==================== */
const BOOL_GROUPS = [
  {
    title: '表單填寫選項',
    items: [
      ['按鈕留白', '按鈕文字與邊緣留空白', '按鈕和選項的文字兩側留空'],
      ['凱琳表單也提醒', '凱琳的表單也提醒', '凱琳已有的表也發日曆與待辦提醒'],
      ['表單頁顯示凱琳表單', '表單頁顯示凱琳的表單', '凱琳已有的表也能在表單頁填寫'],
      ['顯示全部打勾按鈕', '顯示快速勾選按鈕', '檢查表與打勾表格顯示快速勾選按鈕'],
      ['全部欄位必填', '全部欄位必填（備註除外）', '送審時，除備註欄外都要填'],
    ],
  },
  {
    title: '通知與審核規則',
    items: [
      ['日曆通知', 'Google 日曆提醒', '關閉後不發 Google 日曆提醒'],
      ['關閉審核', '關閉審核（送出即定案）', '送出後直接定案，不需審核'],
      ['管理者審核需他人複核', '管理者審核需他人複核', '管理員核可後，需另一位管理員複核'],
    ],
  },
] as const

const SETTING_KEYS = [
  '機構名稱',
  '院區清單',
  '通知方式',
  '提前提醒天數',
  '逾期通知主管天數',
  '每日提醒時間',
  '啟用日期',
  '輸出資料夾ID',
  '附件資料夾ID',
  '範本資料夾ID',
]

export function AdminSettingsTab({ onOptsChanged }: { onOptsChanged: () => void }) {
  const qc = useQueryClient()
  const { data: s, isLoading } = useQuery({
    queryKey: ['getSettings'],
    queryFn: () => apiCall<SettingsPageData>('getSettings'),
  })
  const [vals, setVals] = useState<Record<string, string> | null>(null)
  const [workerUrl, setWorkerUrl] = useState('')
  const [workerKey, setWorkerKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [doneTicks, setDoneTicks] = useState<Record<string, number>>({})
  const bumpDone = (k: string) => setDoneTicks((p) => ({ ...p, [k]: (p[k] || 0) + 1 }))

  if (isLoading || !s) return <PageSkeleton />
  const curVals = vals || s.values

  async function toggleOpt(k: string, nextVal: string) {
    try {
      const updated = await apiCall<SettingsPageData>('saveSettings', { [k]: nextVal })
      qc.setQueryData(['getSettings'], updated)
      setVals(updated.values)
      onOptsChanged()
      toast.success('已儲存')
    } catch (e) {
      toast.error(formatError(e))
    }
  }

  async function saveAllValues(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const patch: Record<string, string> = {}
      SETTING_KEYS.forEach((k) => {
        patch[k] = curVals[k] || ''
      })
      const updated = await apiCall<SettingsPageData>('saveSettings', patch)
      qc.setQueryData(['getSettings'], updated)
      setVals(updated.values)
      bumpDone('saveAll')
      toast.success('設定值已儲存')
    } catch (er) {
      toast.error(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {BOOL_GROUPS.map((grp) => (
        <section
          key={grp.title}
          className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm"
        >
          <h3 className="m-0 mb-4 text-[19px] font-bold">{grp.title}</h3>
          <div className="divide-y divide-[var(--line)]">
            {grp.items.map(([k, label, hint]) => {
              const on = (curVals[k] || '否') === '是'
              return (
                <div key={k} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <div className="text-[16px] font-semibold text-[var(--ink)]">{label}</div>
                    <div className="text-[14px] text-[var(--mute)]">{hint}</div>
                  </div>
                  <div className="inline-flex shrink-0 rounded-full bg-[var(--fill)] p-1">
                    {['是', '否'].map((o) => {
                      const active = (on ? '是' : '否') === o
                      return (
                        <button
                          key={o}
                          type="button"
                          onClick={() => void toggleOpt(k, o)}
                          className={`min-h-[38px] min-w-[52px] cursor-pointer rounded-full border-0 text-[14px] font-semibold ${
                            active ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm' : 'bg-transparent text-[var(--mute)]'
                          }`}
                        >
                          {o}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}

      <section className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm">
        <h3 className="m-0 mb-4 text-[19px] font-bold">通知與排程</h3>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--soft)] p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-xl bg-[var(--coralbg)] text-[var(--accent)]">
                <Calendar className="size-5" />
              </span>
              <div>
                <b className="block text-[16px]">Google 日曆提醒</b>
                <span className="text-[14px] text-[var(--mute)]">
                  每日排程：
                  <StatusPill status={s.trigger ? '已安裝' : '尚未安裝'} />
                  {' · '}Email 剩餘額度：{s.quota < 0 ? '—' : `${s.quota} 封`}
                </span>
              </div>
            </div>
            <ActionPill sm>
              <ActionPillBtn
                doneTick={doneTicks.trigger}
                doneLabel="已安裝"
                icon={<Clock className="size-4" />}
                label={s.trigger ? '重新安裝每日排程' : '安裝每日排程'}
                onClick={async () => {
                  try {
                    const x = await apiCall<{ hour: number }>('installTriggers')
                    bumpDone('trigger')
                    toast.success(`已安裝：每天 ${x.hour} 點檢查`)
                    void qc.invalidateQueries({ queryKey: ['getSettings'] })
                  } catch (e) {
                    toast.error(formatError(e))
                  }
                }}
              />
              <ActionPillBtn
                variant="primary"
                defaultOpen
                doneTick={doneTicks.cal}
                doneLabel="已同步"
                icon={<RefreshCw className="size-4" />}
                label="同步日曆"
                onClick={async () => {
                  try {
                    const x = await apiCall<{ created?: number; updated?: number; removed?: number }>(
                      'syncCalendar',
                    )
                    bumpDone('cal')
                    toast.success(
                      `日曆已同步：新增 ${x.created || 0}、更新 ${x.updated || 0}、移除 ${x.removed || 0}`,
                    )
                    void qc.invalidateQueries({ queryKey: ['getSettings'] })
                  } catch (e) {
                    toast.error(formatError(e))
                  }
                }}
              />
            </ActionPill>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault()
              try {
                await apiCall('connectWorker', {
                  url: workerUrl || s.worker || '',
                  key: workerKey,
                })
                bumpDone('worker')
                toast.success('已同步到 Cloudflare')
                void qc.invalidateQueries({ queryKey: ['getSettings'] })
              } catch (er) {
                toast.error(formatError(er))
              }
            }}
            className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--line)] p-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <b className="text-[16px]">Cloudflare 快速後端</b>
              <p className="m-0 text-[14px] text-[var(--mute)]">
                {s.worker ? `已連接：${s.worker}` : '尚未連接'}
              </p>
            </div>
            <input
              value={workerUrl || s.worker || ''}
              onChange={(e) => setWorkerUrl(e.target.value)}
              placeholder="https://autofill-forms-api.xxx.workers.dev"
              className="af-input"
            />
            <input
              type="password"
              value={workerKey}
              onChange={(e) => setWorkerKey(e.target.value)}
              placeholder="SYNC_KEY（重新同步可留空）"
              className="af-input"
            />
            <div className="sm:col-span-2">
              <ActionPill sm>
                <ActionPillBtn
                  type="submit"
                  variant="primary"
                  defaultOpen
                  doneTick={doneTicks.worker}
                  doneLabel="已同步"
                  icon={<Cloud className="size-4" />}
                  label={s.worker ? '重新同步' : '連接並同步'}
                />
              </ActionPill>
            </div>
          </form>
        </div>
      </section>

      <form
        onSubmit={saveAllValues}
        className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm"
      >
        <h3 className="m-0 mb-4 text-[19px] font-bold">機構與資料夾設定值</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SETTING_KEYS.map((k) => (
            <label key={k} className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold">{k}</span>
              {k === '通知方式' ? (
                <select
                  value={curVals[k] || '日曆'}
                  onChange={(e) => setVals({ ...curVals, [k]: e.target.value })}
                  className="af-select"
                >
                  {['日曆', 'Email', '兩者', '關閉'].map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={k === '啟用日期' ? 'date' : 'text'}
                  value={curVals[k] || ''}
                  onChange={(e) => setVals({ ...curVals, [k]: e.target.value })}
                  className="af-input"
                />
              )}
              {s.notes[k] && <span className="text-[13px] text-[var(--mute)]">{s.notes[k]}</span>}
            </label>
          ))}
        </div>
        <div className="mt-5">
          <ActionPill>
            <ActionPillBtn
              type="submit"
              variant="primary"
              defaultOpen
              disabled={busy}
              doneTick={doneTicks.saveAll}
              doneLabel="已儲存"
              icon={<Save className="size-4" />}
              label={busy ? '儲存中…' : '儲存設定'}
            />
          </ActionPill>
        </div>
      </form>
    </div>
  )
}

/* ==================== 修改紀錄 ==================== */
export function AdminLogTab() {
  const [q, setQ] = useState('')
  const [act, setAct] = useState('')
  const [expanded, setExpanded] = useState<number | null>(null)

  const { data: logs, isLoading } = useQuery({
    queryKey: ['getLog'],
    queryFn: () => apiCall<string[][]>('getLog', 300),
  })

  if (isLoading || !logs) return <PageSkeleton />
  if (!logs.length) {
    return (
      <div className="rounded-[22px] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
        <b className="mb-1 block text-[20px] text-[var(--ink)]">目前還沒有修改紀錄</b>
        人員、表單設定或紀錄異動時會記在這裡。
      </div>
    )
  }

  const acts = [...new Set(logs.map((r) => r[3]).filter(Boolean))]
  const kw = q.trim().toLowerCase()
  const rows = logs.filter(
    (r) => (!act || r[3] === act) && (!kw || r.join(' ').toLowerCase().includes(kw)),
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <AdaptiveInput
          size="md"
          className="w-full sm:w-80"
          start={<Search className="size-4 opacity-60" />}
          placeholder="搜尋人員、動作或內容"
          value={q}
          onValueChange={setQ}
          clearLabel="清除搜尋"
        />
        <select
          aria-label="動作類型"
          value={act}
          onChange={(e) => setAct(e.target.value)}
          className="af-select w-auto min-w-[160px]"
        >
          <option value="">所有動作</option>
          {acts.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--surface)]">
        {rows.map((r, i) => {
          const open = expanded === i
          return (
            <button
              key={i}
              type="button"
              onClick={() => setExpanded(open ? null : i)}
              className="flex w-full cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 border-0 bg-transparent px-4 py-3 text-left text-[15px] hover:bg-[var(--soft)]/60"
            >
              <span className="shrink-0 tabular-nums text-[var(--mute)]">{r[0]}</span>
              <span className="shrink-0 font-semibold text-[var(--ink)]">{r[2] || r[1]}</span>
              <span className="shrink-0 font-semibold text-[var(--accent)]">{r[3]}</span>
              <span className="shrink-0 text-[var(--mute)]">{r[4]}</span>
              <span className={open ? 'w-full break-all text-[var(--ink)]' : 'min-w-0 flex-1 truncate text-[var(--mute)]'}>
                {r[5]}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
