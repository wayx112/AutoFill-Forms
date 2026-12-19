import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Eye, KeyRound, Plus, Save, Search, X } from 'lucide-react'
import { apiCall, formatError } from '@/api/client'
import type { FirstCodeResult, StaffMember, StaffPageData } from '@/api/types'
import { AdaptiveInput, ModalShell, PageSkeleton } from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { toast } from '@/components/ui/toast'

const ROLES = ['系統管理員', '管理員', '主任', '副主任', '填寫者']
const NOC = '未設定院區'

export function AdminStaffTab() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [campFilter, setCampFilter] = useState('')
  const [showOff, setShowOff] = useState(false)
  const [figFilter, setFigFilter] = useState<'' | 'login' | 'nopw' | 'noemail'>('')
  const [editing, setEditing] = useState<Partial<StaffMember> | null>(null)
  const [codeModal, setCodeModal] = useState<{ fc: FirstCodeResult; head?: string } | null>(null)
  const [copyDone, setCopyDone] = useState(0)

  const { data: pg, isLoading } = useQuery({
    queryKey: ['listStaffPage'],
    queryFn: () => apiCall<StaffPageData>('listStaffPage'),
  })

  if (isLoading || !pg) return <PageSkeleton />

  const list = pg.list
  const camps = pg.campuses || []
  const campOf = (a: StaffMember) => a.campus || NOC
  const allC = [...camps, ...(list.some((a) => !a.campus) ? [NOC] : [])]
  const ri = (r: string) => (ROLES.indexOf(r) < 0 ? 5 : ROLES.indexOf(r))

  const kw = q.trim().toLowerCase()
  const baseRows = list.filter(
    (a) =>
      (showOff || a.on) &&
      (!campFilter || campOf(a) === campFilter) &&
      (!roleFilter || (roleFilter === 'none' ? !a.role : a.role === roleFilter)) &&
      (!kw || [a.name, a.title, a.id, a.titles, a.dept, a.email].join(' ').toLowerCase().includes(kw)),
  )

  const onList = baseRows.filter((a) => a.on && a.dept !== '管理員')
  const loginList = onList.filter((a) => a.role)
  const figOk = (a: StaffMember) =>
    figFilter === 'login'
      ? !!a.role
      : figFilter === 'nopw'
        ? !!(a.role && !a.hasPw)
        : figFilter === 'noemail'
          ? !a.email
          : true

  const roleBadgeCls = (r: string) => {
    const i = ri(r)
    if (i === 0) return 'bg-[#a8464c] text-white'
    if (i === 1) return 'bg-[#e07b7f] text-[#1a1716]'
    if (i === 2) return 'bg-[#f5a65b] text-[#1a1716]'
    if (i === 3) return 'bg-[var(--lime)] text-[var(--ink)]'
    if (i === 4) return 'bg-[var(--okbg)] text-[var(--ok)]'
    return 'bg-[var(--soft)] text-[var(--mute)]'
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <ActionPill>
          <ActionPillBtn
            variant="primary"
            defaultOpen
            icon={<Plus className="size-4" />}
            label="新增人員"
            onClick={() => setEditing({ on: true, campus: campFilter && campFilter !== NOC ? campFilter : '' })}
          />
          <ActionPillBtn
            pressed={showOff}
            icon={<Eye className="size-4" />}
            label={showOff ? '隱藏離職' : '顯示離職'}
            onClick={() => setShowOff((v) => !v)}
          />
        </ActionPill>

        <AdaptiveInput
          size="md"
          className="w-full sm:w-64"
          start={<Search className="size-4 opacity-60" />}
          placeholder="搜尋姓名、職稱、帳號…"
          value={q}
          onValueChange={setQ}
          clearLabel="清除搜尋"
        />

        <select
          aria-label="篩選系統職位"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="af-select w-auto min-w-[140px]"
        >
          <option value="">所有職位</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
          <option value="none">不能登入</option>
        </select>
      </div>

      {/* 院區篩選 */}
      <div className="flex flex-wrap gap-2">
        {['', ...allC].map((c) => {
          const cnt = list.filter((a) => a.on && (!c || campOf(a) === c)).length
          const active = campFilter === c
          return (
            <button
              key={c || 'all'}
              type="button"
              onClick={() => setCampFilter(c)}
              className={`min-h-[40px] cursor-pointer rounded-full border px-3.5 text-[14px] font-semibold ${
                active
                  ? 'border-transparent bg-[var(--lime)] text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              {c || '全部院區'} <span className="opacity-70">{cnt}</span>
            </button>
          )
        })}
      </div>

      {/* 統計快篩 */}
      <div className="af-fig-strip">
        {[
          { k: '' as const, n: onList.length, l: '在職人員', warn: false },
          { k: 'login' as const, n: loginList.length, l: '可以登入', warn: false },
          {
            k: 'nopw' as const,
            n: loginList.filter((a) => !a.hasPw).length,
            l: '還沒設密碼',
            warn: loginList.some((a) => !a.hasPw),
          },
          {
            k: 'noemail' as const,
            n: loginList.filter((a) => !a.email).length,
            l: '沒有 Email',
            warn: loginList.some((a) => !a.email),
          },
        ].map((f) => (
          <button
            key={f.l}
            type="button"
            aria-pressed={figFilter === f.k}
            onClick={() => setFigFilter(f.k)}
            className={`af-fig-btn${figFilter === f.k ? ' on' : ''}`}
          >
            <b className={`block tabular-nums text-[28px] leading-tight ${f.warn ? 'text-[var(--coral)]' : ''}`}>
              {f.n}
            </b>
            <span className="text-[14px] text-[var(--mute)]">{f.l}</span>
          </button>
        ))}
      </div>

      {/* 依院區與部門分組 */}
      {allC
        .filter((c) => !campFilter || c === campFilter)
        .map((c) => {
          const ps = baseRows.filter((a) => figOk(a) && campOf(a) === c)
          if (!ps.length) return null
          const depts: Record<string, StaffMember[]> = {}
          ps.forEach((a) => {
            const d = a.dept || '未分部門'
            ;(depts[d] = depts[d] || []).push(a)
          })
          return (
            <section key={c} className="mt-2 flex flex-col gap-3">
              <h3 className="m-0 flex items-baseline gap-2 text-[20px] font-bold text-[var(--ink)]">
                {c}
                <span className="text-[14px] font-normal text-[var(--mute)]">{ps.length} 人</span>
              </h3>
              {Object.keys(depts)
                .sort((x, y) => Number(x === '未分部門') - Number(y === '未分部門') || x.localeCompare(y, 'zh-Hant'))
                .map((d) => (
                  <div key={d} className="flex flex-col gap-2">
                    <h4 className="m-0 text-[15px] font-semibold text-[var(--mute)]">
                      {d} ({depts[d].length})
                    </h4>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {depts[d]
                        .sort((x, y) => ri(x.role) - ri(y.role) || x.name.localeCompare(y.name, 'zh-Hant'))
                        .map((a) => (
                          <button
                            key={a.row}
                            type="button"
                            onClick={() => setEditing(a)}
                            className={`flex cursor-pointer items-start gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 text-left shadow-sm transition hover:shadow-md ${
                              a.on ? '' : 'opacity-55'
                            }`}
                          >
                            <span
                              className={`grid size-11 shrink-0 place-items-center rounded-full text-[15px] font-bold ${roleBadgeCls(a.role)}`}
                            >
                              {String(a.name || '?').trim().slice(-2)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <b className="block text-[17px] text-[var(--ink)]">{a.name}</b>
                              <span className="block text-[14px] text-[var(--mute)]">
                                {a.title || '（未填職稱）'}
                              </span>
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${roleBadgeCls(a.role)}`}>
                                  {a.role || '不能登入'}
                                </span>
                                {!a.on && (
                                  <span className="rounded-full bg-[var(--soft)] px-2 py-0.5 text-[12px] text-[var(--mute)]">
                                    離職
                                  </span>
                                )}
                                {a.role && !a.hasPw && (
                                  <span className="rounded-full bg-[var(--coralbg)] px-2 py-0.5 text-[12px] font-semibold text-[var(--coral)]">
                                    {a.hasCode ? '已發首次代碼' : '未設密碼'}
                                  </span>
                                )}
                                {a.titles && (
                                  <span className="max-w-full truncate rounded-full bg-[var(--soft)] px-2 py-0.5 text-[12px] text-[var(--mute)]">
                                    負責：{a.titles}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
            </section>
          )
        })}

      {editing && (
        <StaffEditModal
          member={editing}
          campuses={camps}
          onClose={() => setEditing(null)}
          onSaved={(nextList, fc) => {
            qc.setQueryData(['listStaffPage'], { ...pg, list: nextList })
            setEditing(null)
            if (fc) setCodeModal(fc)
          }}
        />
      )}

      {codeModal && (
        <ModalShell
          title={codeModal.head ? `${codeModal.head}：首次登入代碼` : '首次登入代碼'}
          onClose={() => setCodeModal(null)}
        >
          <p className="mt-0 text-[15px] text-[var(--mute)]">
            請把以下 4 位數字代碼交給 <b>{codeModal.fc.name}</b>（帳號 <code>{codeModal.fc.id}</code>）。
            <b>代碼只顯示這一次</b>，7 天內有效（至 {codeModal.fc.expires.slice(0, 16)}）。
          </p>
          <div className="my-4 rounded-2xl bg-[var(--soft)] py-4 text-center font-mono text-[40px] font-black tracking-[10px] text-[var(--accent)]">
            {codeModal.fc.code}
          </div>
          <div className="flex justify-end">
            <ActionPill>
              <ActionPillBtn
                doneTick={copyDone}
                doneLabel="已複製"
                icon={<Copy className="size-4" />}
                label="複製代碼"
                onClick={() => {
                  void navigator.clipboard?.writeText(codeModal.fc.code)
                  setCopyDone((n) => n + 1)
                  toast.success(`已複製代碼 ${codeModal.fc.code}`)
                }}
              />
              <ActionPillBtn
                variant="primary"
                defaultOpen
                icon={<Check className="size-4" />}
                label="知道了"
                onClick={() => setCodeModal(null)}
              />
            </ActionPill>
          </div>
        </ModalShell>
      )}
    </div>
  )
}

function StaffEditModal({
  member,
  campuses,
  onClose,
  onSaved,
}: {
  member: Partial<StaffMember>
  campuses: string[]
  onClose: () => void
  onSaved: (nextList: StaffMember[], fc?: { fc: FirstCodeResult; head?: string }) => void
}) {
  const [name, setName] = useState(member.name || '')
  const [title, setTitle] = useState(member.title || '')
  const [campus, setCampus] = useState(member.campus || '')
  const [dept, setDept] = useState(member.dept || '')
  const [id, setId] = useState(member.id || '')
  const [pw, setPw] = useState('')
  const [role, setRole] = useState(member.role || '')
  const [email, setEmail] = useState(member.email || '')
  const [titles, setTitles] = useState(member.titles || '')
  const [on, setOn] = useState(member.on !== false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const idv = id.trim().toLowerCase().split('@')[0]
      const isNewNoPw = !member.row && !pw && !!idv && !!role && on
      let nextList = await apiCall<StaffMember[]>('saveAccount', {
        row: member.row,
        name,
        title,
        campus,
        dept,
        id,
        pw,
        role,
        titles,
        email,
        on,
      })
      toast.success('已儲存人員資料')
      if (isNewNoPw) {
        const created = nextList.find((x) => x.id === idv && !x.hasPw)
        if (created) {
          const fc = await apiCall<FirstCodeResult>('issueFirstCode', created.row)
          nextList = await apiCall<StaffMember[]>('listAccounts')
          onSaved(nextList, { fc })
          return
        }
      }
      onSaved(nextList)
    } catch (er) {
      setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  async function handleIssueCode() {
    if (!member.row) return
    setBusy(true)
    try {
      const fc = await apiCall<FirstCodeResult>('issueFirstCode', member.row)
      const nextList = await apiCall<StaffMember[]>('listAccounts')
      toast.success('已產生首次登入代碼')
      onSaved(nextList, { fc })
    } catch (er) {
      setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  async function handleResetToFirst() {
    if (!member.row) return
    if (!window.confirm(`確定要重設 ${member.name} 的密碼並產生新的 4 位首次登入代碼嗎？`)) return
    setBusy(true)
    try {
      const fc = await apiCall<FirstCodeResult>('resetToFirstLogin', member.row)
      const nextList = await apiCall<StaffMember[]>('listAccounts')
      toast.success('已重設密碼')
      onSaved(nextList, { fc, head: '已重設密碼' })
    } catch (er) {
      setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalShell title={member.row ? '編輯人員' : '新增人員'} wide onClose={onClose}>
      <form onSubmit={handleSave} className="flex flex-col gap-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">姓名</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="af-input" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">職稱</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="af-input" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">院區</span>
            <select value={campus} onChange={(e) => setCampus(e.target.value)} className="af-select">
              <option value="">（未設定）</option>
              {campuses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">部門</span>
            <input value={dept} onChange={(e) => setDept(e.target.value)} className="af-input" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">帳號</span>
            <input value={id} onChange={(e) => setId(e.target.value)} className="af-input" />
          </label>
          {!member.hasPw && (
            <label className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold">密碼（留白＝首次代碼自設）</span>
              <input
                type="password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                autoComplete="new-password"
                className="af-input"
              />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">系統職位</span>
            <select value={role} onChange={(e) => setRole(e.target.value)} className="af-select">
              <option value="">（不能登入）</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="af-input" />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold">對應總表職稱（多位用「、」分隔）</span>
          <input value={titles} onChange={(e) => setTitles(e.target.value)} className="af-input" />
        </label>

        <label className="flex cursor-pointer items-center gap-2 text-[16px] font-semibold">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => setOn(e.target.checked)}
            className="size-5 accent-[var(--accent)]"
          />
          在職（可以登入）
        </label>

        {err && <p className="m-0 text-[15px] font-semibold text-[var(--coral)]">{err}</p>}

        <div className="mt-2 flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--line)] pt-4">
          <ActionPill>
            {member.row && !member.hasPw && member.id && member.role && member.on && (
              <ActionPillBtn
                disabled={busy}
                icon={<KeyRound className="size-4" />}
                label={member.hasCode ? '重新產生首次代碼' : '產生首次登入代碼'}
                onClick={() => void handleIssueCode()}
              />
            )}
            {member.row && member.hasPw && member.id && member.role && member.on && (
              <ActionPillBtn
                disabled={busy}
                icon={<KeyRound className="size-4" />}
                label="重設密碼（產生代碼）"
                onClick={() => void handleResetToFirst()}
              />
            )}
            <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={onClose} />
            <ActionPillBtn
              type="submit"
              variant="primary"
              defaultOpen
              disabled={busy}
              icon={<Save className="size-4" />}
              label={busy ? '儲存中…' : '儲存'}
            />
          </ActionPill>
        </div>
      </form>
    </ModalShell>
  )
}
