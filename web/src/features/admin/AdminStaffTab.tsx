import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Eye, EyeOff, KeyRound } from 'lucide-react'
import { apiCall, errorCode, formatError } from '@/api/client'
import type { FirstCodeResult, StaffMember, StaffPageData } from '@/api/types'
import { ActionBtn, AdaptiveInput } from '@/components/ui/Adaptive'
import { ModalShell } from '@/components/ui/Sheet'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { toast } from '@/components/ui/toast'
import { dayText, stampText } from '@/lib/format'
import { useRebase } from '@/lib/useRebase'
import { Empty, Fail, Foot, Ic, Loading, Pills, Search as Find } from '@/components/ui/kit'
import { isGmail, noWayIn, StaffPhone, type StaffFig } from './StaffPhone'

const ROLES = ['系統管理員', '管理員', '主任', '副主任', '填寫者']
const NOC = '未設定院區'
const STALE = '別人剛剛也改了這位同仁的資料。你沒動的欄位已換成最新的，你改的還在，看過再按一次儲存。'

/** 這個人能不能新增修改人員、重設別人的密碼、改職務 */
interface StaffCan {
  edit: boolean
  pw: boolean
  titles: boolean
  /** 登入的人自己的帳號：不能刪除自己 */
  me: string
}

/** 剛產生的代碼。head＝重設過密碼；keepPw＝本來就有密碼，代碼只能拿來接上 Google */
interface NewCode {
  fc: FirstCodeResult
  head?: string
  keepPw?: boolean
}

/** adding：手機的「新增」按鍵在頁面最上面，由 AdminView 按下後傳進來 */
export function AdminStaffTab({ can, adding, onAdded }: { can: StaffCan; adding: boolean; onAdded: () => void }) {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [campFilter, setCampFilter] = useState('')
  const [showOff, setShowOff] = useState(false)
  const [figFilter, setFigFilter] = useState<StaffFig>('')
  const [editing, setEditing] = useState<Partial<StaffMember> | null>(null)
  const [codeModal, setCodeModal] = useState<NewCode | null>(null)
  const [copyDone, setCopyDone] = useState(0)

  const { data: pg, error, refetch } = useQuery({
    queryKey: ['listStaffPage'],
    queryFn: () => apiCall<StaffPageData>('listStaffPage'),
  })

  const deptsAll = useMemo(() => {
    const list = pg?.list || []
    return [...new Set(['管理員', ...list.map((a) => a.dept).filter(Boolean)])]
  }, [pg?.list])

  if (!pg) return error ? <Fail error={error} onRetry={() => void refetch()} /> : <Loading />

  const list = pg.list
  const camps = pg.campuses || []
  const campOf = (a: StaffMember) => a.campus || NOC
  const allC = [...camps, ...(list.some((a) => !a.campus) ? [NOC] : [])]
  const ri = (r: string) => (ROLES.indexOf(r) < 0 ? 5 : ROLES.indexOf(r))

  const kw = q.trim().toLowerCase()
  const roleOk = (a: StaffMember, r: string) => !r || (r === 'none' ? !a.role : a.role === r)
  const baseRows = list.filter(
    (a) =>
      (showOff || a.on) &&
      (!campFilter || campOf(a) === campFilter) &&
      roleOk(a, roleFilter) &&
      (!kw || [a.name, a.title, a.id, a.titles, a.dept, a.email].join(' ').toLowerCase().includes(kw)),
  )

  const figOk = (a: StaffMember, fig = figFilter) =>
    fig === 'login'
      ? !!a.role
      : fig === 'nopw'
        ? noWayIn(a)
        : fig === 'noemail'
          ? !!(a.role && !a.email)
          : true

  const roleBadgeCls = (r: string) => {
    const i = ri(r)
    if (i === 0) return 'bg-[var(--accent)] text-[var(--onaccent)]'
    if (i >= 1 && i <= 3) return 'bg-[var(--fill2)] text-[var(--ink)]'
    if (i === 4) return 'bg-[var(--fill)] text-[var(--ink)]'
    return 'bg-[var(--soft)] text-[var(--mute)]'
  }

  const shownCampuses = allC.filter((c) => !campFilter || c === campFilter)
  const emptyCampuses = campFilter
    ? []
    : shownCampuses.filter((c) => !baseRows.some((a) => campOf(a) === c))

  const shownNow = list.filter((a) => showOff || a.on)
  const blank = { on: true, campus: campFilter && campFilter !== NOC ? campFilter : '' }
  const member = editing || (adding ? blank : null)
  const closeEdit = () => {
    setEditing(null)
    onAdded()
  }

  return (
    <div>
      <div className="m-only">
        <StaffPhone
          rows={baseRows}
          q={q}
          onQ={setQ}
          fig={figFilter}
          figOk={figOk}
          onFig={setFigFilter}
          camps={allC.map((c) => ({ v: c, t: c, n: shownNow.filter((a) => campOf(a) === c).length }))}
          camp={campFilter}
          onCamp={setCampFilter}
          roles={[...ROLES.map((x) => ({ v: x, t: x })), { v: 'none', t: '不能登入' }].map((x) => ({
            ...x,
            n: shownNow.filter((a) => roleOk(a, x.v)).length,
          }))}
          role={roleFilter}
          onRole={setRoleFilter}
          showOff={showOff}
          onShowOff={setShowOff}
          campOf={campOf}
          rank={(a) => ri(a.role)}
          onOpen={setEditing}
        />
      </div>

      <div className="w-only flex flex-col gap-4">
        <div>
          <div className="bar">
            <Find value={q} label="搜尋姓名、職稱、帳號" onChange={setQ} />
            {allC.length > 1 && (
              <select className="in" aria-label="篩選院區" value={campFilter} onChange={(e) => setCampFilter(e.target.value)}>
                <option value="">全部院區</option>
                {allC.map((c) => (
                  <option key={c} value={c}>
                    {c}（{shownNow.filter((a) => campOf(a) === c).length} 人）
                  </option>
                ))}
              </select>
            )}
            <select className="in" aria-label="篩選系統職位" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">所有職位</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="none">不能登入</option>
            </select>
            <button type="button" className="btn big" aria-pressed={showOff} onClick={() => setShowOff((v) => !v)}>
              {showOff ? '隱藏離職' : '顯示離職'}
            </button>
            {can.edit && (
              <button type="button" className="btn go big" onClick={() => setEditing(blank)}>
                <Ic n="plus" />
                新增人員
              </button>
            )}
          </div>
          <Pills
            label="看哪些人"
            value={figFilter}
            options={(
              [
                ['', '全部'],
                ['login', '可以登入'],
                ['nopw', '還沒設密碼'],
                ['noemail', '沒有 Email'],
              ] as const
            ).map(([v, t]) => ({ v, t, n: baseRows.filter((a) => figOk(a, v)).length }))}
            onChange={(v) => setFigFilter(v as StaffFig)}
          />
          {!baseRows.some((a) => figOk(a)) && (
            <Empty title={kw ? `找不到「${q.trim()}」` : '沒有符合的人員'}>換個關鍵字，或清除篩選。</Empty>
          )}
        </div>

        {/* 依院區與部門分組 */}
        {shownCampuses
          .filter((c) => !emptyCampuses.includes(c))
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
                <h3 className="m-0 flex items-baseline gap-2 text-[1.25rem] font-bold text-[var(--ink)]">
                  {c}
                  <span className="text-[0.875rem] font-normal text-[var(--mute)]">{ps.length} 人</span>
                </h3>
                {Object.keys(depts)
                  .sort((x, y) => Number(x === '未分部門') - Number(y === '未分部門') || x.localeCompare(y, 'zh-Hant'))
                  .map((d) => (
                    <div key={d} className="flex flex-col gap-2">
                      <h4 className="m-0 flex flex-wrap items-baseline gap-2 text-[0.9375rem] font-semibold text-[var(--mute)]">
                        <span>
                          {d} ({depts[d].length})
                        </span>
                        {d === '管理員' && (
                          <span className="text-[0.875rem] font-normal">只管理，不列入填寫名單</span>
                        )}
                      </h4>
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] gap-3">
                        {depts[d]
                          .sort((x, y) => ri(x.role) - ri(y.role) || x.name.localeCompare(y.name, 'zh-Hant'))
                          .map((a) => (
                            <button
                              key={a.row}
                              type="button"
                              onClick={() => setEditing(a)}
                              className={`flex cursor-pointer items-start gap-3 rounded-2xl bg-[var(--card)] p-4 text-left transition hover:bg-[var(--hover)] ${
                                a.on ? '' : 'opacity-55'
                              }`}
                            >
                              <span
                                className={`grid size-11 shrink-0 place-items-center rounded-full text-[0.9375rem] font-bold ${roleBadgeCls(a.role)}`}
                              >
                                {String(a.name || '?').trim().slice(-2)}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <b className="truncate text-[1.125rem] text-[var(--ink)]">{a.name}</b>
                                  <span className="shrink-0 text-right text-[0.875rem] leading-tight text-[var(--mute)] tabular-nums">
                                    {a.last ? `${dayText(a.last)}登入` : '還沒登入過'}
                                  </span>
                                </div>
                                <span className="block text-[0.875rem] text-[var(--mute)]">
                                  {a.title || '（未填職稱）'}
                                </span>
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  <span className={`rounded-full px-2 py-0.5 text-[0.875rem] font-semibold ${roleBadgeCls(a.role)}`}>
                                    {a.role || '不能登入'}
                                  </span>
                                  {!a.on && (
                                    <span className="rounded-full bg-[var(--soft)] px-2 py-0.5 text-[0.875rem] text-[var(--mute)]">
                                      離職
                                    </span>
                                  )}
                                  {noWayIn(a) && (
                                    <span className="rounded-full bg-[var(--coralbg)] px-2 py-0.5 text-[0.875rem] font-semibold text-[var(--coral)]">
                                      {a.hasCode ? '已發代碼' : '未設密碼'}
                                    </span>
                                  )}
                                  {a.role && !a.email && (
                                    <span className="rounded-full bg-[var(--soft)] px-2 py-0.5 text-[0.875rem] text-[var(--mute)]">
                                      沒有 Email
                                    </span>
                                  )}
                                  {a.titles && (
                                    <span
                                      title={`負責的職務：${a.titles}`}
                                      className="max-w-full truncate rounded-full bg-[var(--soft)] px-2 py-0.5 text-[0.875rem] text-[var(--mute)]"
                                    >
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

      </div>

      <p className="m-0 mt-4 text-[0.875rem] text-[var(--mute)]">
        {emptyCampuses.length > 0 && !kw && !roleFilter && (
          <span className="w-only">
            尚無人員的院區：{emptyCampuses.join('、')}，新增人員時選擇院區即可加入。
          </span>
        )}
        院區清單在「系統設定」修改。帳號與密碼也可以直接在試算表「員工」工作表填寫，密碼會自動加密。
      </p>

      {member && (
        <StaffEditModal
          member={member}
          list={list}
          can={can}
          campuses={camps}
          hq={pg.hq}
          deptsAll={deptsAll}
          duties={pg.duties || []}
          onClose={closeEdit}
          onStale={async () => {
            const next = await qc.fetchQuery({
              queryKey: ['listStaffPage'],
              queryFn: () => apiCall<StaffPageData>('listStaffPage'),
              staleTime: 0,
            })
            setEditing((cur) => next.list.find((x) => x.row === cur?.row) || cur)
          }}
          onSaved={(nextList, fc) => {
            qc.setQueryData(['listStaffPage'], { ...pg, list: nextList })
            // 職務、在職、姓名改了，職務負責人的名單和誰要填也會變
            ;['listDuties', 'listFormConfig', 'listForms', 'openForm', 'overview', 'myTodo'].forEach(
              (k) => void qc.invalidateQueries({ queryKey: [k] }),
            )
            closeEdit()
            if (fc) setCodeModal(fc)
          }}
        />
      )}

      {codeModal && (
        <ModalShell
          title={codeModal.head ? `${codeModal.head}：登入代碼` : codeModal.keepPw ? 'Google 登入代碼' : '首次登入代碼'}
          onClose={() => setCodeModal(null)}
        >
          <p className="mt-0 text-[0.9375rem] text-[var(--mute)]">
            請把以下 4 位數字代碼交給 <b>{codeModal.fc.name}</b>（帳號 <code>{codeModal.fc.id}</code>）。
            <b>代碼只顯示這一次</b>，7 天內有效（至 {codeModal.fc.expires.slice(0, 16)}），用過即失效，錯 5 次自動作廢。
            {codeModal.fc.emailed ? '已同步寄送到同仁 Email。' : ''}
            {codeModal.head ? '舊密碼已失效。' : ''}
          </p>
          {!!window.GOOGLE_ID && (
            <p className="m-0 text-[0.9375rem] text-[var(--mute)]">
              {isGmail(list.find((a) => a.id === codeModal.fc.id)?.email)
                ? '已經填了 Gmail，按「使用 Google 帳號登入」就能進來，不用代碼。代碼是給不用 Google 的人，按「第一次登入」自己設密碼。'
                : `請本人在登入畫面按「使用 Google 帳號登入」，選好帳號再輸入代碼，之後就不用再輸入。${
                    codeModal.keepPw ? '原本的密碼照樣能用。' : '不用 Google 的人，按「第一次登入」自己設密碼。'
                  }`}
            </p>
          )}
          <div className="my-4 rounded-2xl bg-[var(--soft)] py-4 text-center font-mono text-[2.5rem] font-black tracking-[10px] text-[var(--accent)]">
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

/** 和後端比對 Google 帳號的規則一樣：不分大小寫，Gmail 不看點 */
const mailKey = (x: string) => {
  const [name, host = ''] = x.trim().toLowerCase().split('@')
  return /^(gmail|googlemail)\.com$/.test(host) ? `${name.replace(/\./g, '')}@gmail.com` : `${name}@${host}`
}

/** 選單裡的「自己打」 */
const OWN = '__own__'

/** 從清單選，或自己打清單裡沒有的。自己打的時候還是同一格，右邊的箭頭可以再打開清單 */
function PickOrType({
  id,
  name,
  hint,
  list,
  value,
  onType,
  onPick,
}: {
  id: string
  name: string
  hint?: string
  list: string[]
  value: string
  onType: (v: string) => void
  onPick: (v: string) => void
}) {
  const [own, setOwn] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  /** 開始打字前的內容 */
  const was = useRef(value)
  const typing = own || (!!value && !list.includes(value))
  useEffect(() => {
    if (own) box.current?.focus()
  }, [own])
  return (
    <div className="pick-type" data-dd>
      {typing && (
        <input
          ref={box}
          value={value}
          aria-label={`自己打${name}`}
          placeholder={hint}
          autoComplete="off"
          onFocus={() => (was.current = value)}
          onChange={(e) => {
            setOwn(true)
            onType(e.target.value)
          }}
          // 打的剛好是清單裡有的，就當作選了它
          onBlur={() => {
            if (!list.includes(value)) return
            setOwn(false)
            if (value !== was.current) onPick(value)
          }}
          className="af-input"
        />
      )}
      <select
        id={id}
        value={typing ? OWN : value}
        onChange={(e) => {
          setOwn(e.target.value === OWN)
          if (e.target.value !== OWN) onPick(e.target.value)
        }}
        className="af-select"
      >
        <option value="">（未填）</option>
        {list.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
        <option value={OWN}>自己打…</option>
      </select>
    </div>
  )
}

function StaffEditModal({
  member,
  list,
  can,
  campuses,
  hq,
  deptsAll,
  duties,
  onClose,
  onStale,
  onSaved,
}: {
  member: Partial<StaffMember>
  list: StaffMember[]
  can: StaffCan
  campuses: string[]
  /** 「總部」這個院區的名稱 */
  hq?: string
  deptsAll: string[]
  /** 全部職務，由高到低 */
  duties: string[]
  onClose: () => void
  /** 別人先改過：把 member 換成最新的 */
  onStale: () => Promise<void>
  onSaved: (nextList: StaffMember[], fc?: NewCode) => void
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
  const [resetStep, setResetStep] = useState<'none' | 'choose' | 'admin' | 'self'>('none')
  const [adminNewPw, setAdminNewPw] = useState('')
  const [showAdminPw, setShowAdminPw] = useState(false)
  const [resetErr, setResetErr] = useState('')
  const [resignConfirm, setResignConfirm] = useState(false)
  const [delConfirm, setDelConfirm] = useState(false)
  useRebase(member, [
    [(m) => m.name || '', name, setName],
    [(m) => m.title || '', title, setTitle],
    [(m) => m.campus || '', campus, setCampus],
    [(m) => m.dept || '', dept, setDept],
    [(m) => m.id || '', id, setId],
    [(m) => m.role || '', role, setRole],
    [(m) => m.email || '', email, setEmail],
    [(m) => m.titles || '', titles, setTitles],
    [(m) => m.on !== false, on, setOn],
  ])

  const mine = titles.split('、').filter(Boolean)
  /** 職稱選了職務，負責的職務跟著換；自己打的職稱不會動到 */
  const pickTitle = (next: string) => {
    setTitle(next)
    setTitles([next, ...mine.filter((t) => t !== next && t !== title)].filter(Boolean).join('、'))
  }

  /** 改別人已經在用的帳號或 Email（可以用 Google 登入），和重設密碼一樣要有權限 */
  const used = !!(member.hasPw || member.last)
  const idLocked = used && !can.pw
  const twin = email.includes('@') && on ? list.find((a) => a.on && a.row !== member.row && mailKey(a.email || '') === mailKey(email)) : undefined
  const idNow = idLocked ? member.id || '' : id
  /** 填了本人的 Gmail，帳號和職位也有了：直接按 Google 就能登入，不用代碼 */
  const gmail = on && isGmail(email)
  const gmailIn = gmail && !twin && !!idNow.trim() && !!role
  /** 還沒有密碼的人：帳號填好（按 Enter 或離開那一格）才出現「設定密碼」 */
  const [idDone, setIdDone] = useState(!!member.id)
  const pwBtn = useRef<HTMLButtonElement>(null)
  const canSetPw = !member.hasPw && (used ? can.pw : can.edit)
  const canDel = !!member.row && can.edit && !(member.id && member.id === can.me) && (!used || can.pw) && (!member.titles || can.titles)
  const canCode = !!(member.row && member.id && member.role && member.on) && (used ? can.pw : can.edit)

  async function commitSave(overridePw?: string) {
    setBusy(true)
    setErr('')
    try {
      const idv = idNow.trim().toLowerCase().split('@')[0]
      // 視窗開著時本人可能已經自己設好密碼：這裡打的就不能再送
      const pwv = overridePw ?? (member.hasPw || !idv ? '' : pw)
      const isNewNoPw = !member.row && !pwv && !!idv && !!role && on && !gmailIn
      let nextList = await apiCall<StaffMember[]>('saveAccount', {
        row: member.row,
        rev: member.rev,
        name,
        title,
        campus,
        dept,
        id: idNow,
        pw: pwv,
        role,
        // 不能管職務的人不送這一欄，後端會保留原本的
        titles: can.titles ? titles : undefined,
        email,
        on,
      })
      if (overridePw) {
        toast.success(member.hasPw ? `已設定 ${name} 的新密碼，舊密碼已失效` : `已設定 ${name} 的密碼`)
      } else if (member.row && member.on && !on) {
        toast.success(`${name} 已設為離職，無法登入；資料都保留`)
      } else if (!isNewNoPw) {
        // 接著要跳代碼的不出提示，手機上會蓋住代碼
        toast.success(gmailIn && email !== member.email ? `已儲存，${name}用 Gmail 就能登入，不用代碼` : '已儲存人員資料')
      }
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
      let msg = formatError(er)
      if (errorCode(er) === 'conflict') {
        await onStale().catch(() => {})
        msg = STALE
      }
      setErr(msg)
      setResetErr(msg)
    } finally {
      setBusy(false)
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (member.row && member.on && !on) {
      setResignConfirm(true)
      return
    }
    await commitSave()
  }

  async function handleDelete() {
    setBusy(true)
    setErr('')
    try {
      const nextList = await apiCall<StaffMember[]>('deleteAccount', { row: member.row, rev: member.rev })
      toast.success(`已刪除 ${member.name}`)
      onSaved(nextList)
    } catch (er) {
      let msg = formatError(er)
      if (errorCode(er) === 'conflict') {
        await onStale().catch(() => {})
        msg = '別人剛剛改了這位同仁的資料，看過最新的內容再刪除。'
      }
      setErr(msg)
      setDelConfirm(false)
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
      onSaved(nextList, { fc, keepPw: member.hasPw })
    } catch (er) {
      setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  async function handleResetSelfConfirm() {
    if (!member.row) return
    setBusy(true)
    setResetErr('')
    try {
      const fc = await apiCall<FirstCodeResult>('resetToFirstLogin', member.row)
      const nextList = await apiCall<StaffMember[]>('listAccounts')
      onSaved(nextList, { fc, head: '已重設密碼' })
    } catch (er) {
      setResetErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  async function handleAdminSetPw() {
    if (adminNewPw.length < 6) {
      setResetErr('密碼至少要 6 個字。')
      return
    }
    setResetErr('')
    // 帳號還沒存過：先記著，按「儲存」時一起存
    if (!member.id) {
      setPw(adminNewPw)
      setResetStep('none')
      return
    }
    await commitSave(adminNewPw)
  }

  return (
    <>
      <ModalShell title={!can.edit ? '人員資料' : member.row ? '編輯人員' : '新增人員'} wide onClose={onClose}>
        <form onSubmit={handleSave} className="flex flex-col gap-3.5">
          {member.row && member.role && (
            <p className="sub">
              {member.hasPw
                ? member.last
                  ? `最後登入 ${stampText(member.last)}`
                  : '已設密碼，還沒登入過'
                : member.hasCode
                  ? '已發代碼，還沒登入'
                  : member.last
                    ? `最後登入 ${stampText(member.last)}，沒有設密碼`
                    : noWayIn(member as StaffMember)
                      ? '還沒設密碼'
                      : '可以用 Google 登入，還沒登入過'}
            </p>
          )}
          <fieldset disabled={!can.edit} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[0.9375rem] font-semibold">姓名</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} className="af-input" />
            </label>
            <div className="flex flex-col gap-1">
              <label htmlFor="staff-title" className="text-[0.9375rem] font-semibold">
                職稱
              </label>
              <PickOrType
                id="staff-title"
                name="職稱"
                hint="例如：兼職社工"
                list={duties}
                value={title}
                onType={setTitle}
                onPick={pickTitle}
              />
            </div>
            {can.titles && (
              <div className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[0.9375rem] font-semibold">負責的職務</span>
                {mine.length > 0 && (
                  <div className="chips my-1">
                    {mine.map((t) => (
                      <span key={t} className="chip">
                        {t}
                        <button
                          type="button"
                          aria-label={`拿掉 ${t}`}
                          onClick={() => setTitles(mine.filter((x) => x !== t).join('、'))}
                        >
                          <Ic n="x" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <select
                  value=""
                  aria-label="加上負責的職務"
                  onChange={(e) => setTitles([...mine, e.target.value].join('、'))}
                  className="af-select"
                >
                  <option value="">＋ 加上職務…</option>
                  {duties
                    .filter((d) => !mine.includes(d))
                    .map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                </select>
                <span className="text-[0.875rem] text-[var(--mute)]">
                  決定要填哪些表，和「職務負責人」是同一份。清單裡沒有的，先到「職務負責人」新增。
                </span>
              </div>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[0.9375rem] font-semibold">院區</span>
              <select value={campus} onChange={(e) => setCampus(e.target.value)} className="af-select">
                <option value="">（未設定）</option>
                {campuses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {!!hq && campus === hq && (
                <span className="text-[0.875rem] text-[var(--mute)]">看得到每個院區的資料。填表時先選是哪個院區的，負責的職務每個院區都算在內。</span>
              )}
            </label>
            <div className="flex flex-col gap-1">
              <label htmlFor="staff-dept" className="text-[0.9375rem] font-semibold">
                部門
              </label>
              <PickOrType id="staff-dept" name="部門" list={deptsAll} value={dept} onType={setDept} onPick={setDept} />
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-[0.9375rem] font-semibold">帳號</span>
              <input
                value={idNow}
                disabled={idLocked}
                autoComplete="off"
                onChange={(e) => setId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || !canSetPw || !id.trim()) return
                  e.preventDefault()
                  flushSync(() => setIdDone(true))
                  pwBtn.current?.focus()
                }}
                // 直接去按最下面的按鍵時先不出現，不然按鍵會在手指底下移位
                onBlur={(e) => !e.relatedTarget?.closest('.foot') && setIdDone(!!id.trim())}
                className="af-input"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[0.9375rem] font-semibold">系統職位</span>
              <select value={role} onChange={(e) => setRole(e.target.value)} className="af-select">
                <option value="">（不能登入）</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="staff-email" className="text-[0.9375rem] font-semibold">
                Email
              </label>
              <input
                id="staff-email"
                type="email"
                value={email}
                disabled={idLocked}
                onChange={(e) => setEmail(e.target.value)}
                className="af-input"
              />
              {window.GOOGLE_ID && twin ? (
                <span className="text-[0.875rem] font-semibold text-[var(--coral)]">和{twin.name}的 Email 一樣，兩人都不能用 Google 登入</span>
              ) : (
                <span className="text-[0.875rem] text-[var(--mute)]">
                  {gmailIn
                    ? '請確認是本人的：用這個 Gmail 登入不用代碼。提醒也會寄到這裡'
                    : gmail
                      ? '還要有帳號和系統職位，才能用這個 Gmail 登入'
                      : `提醒會寄到這裡${window.GOOGLE_ID ? '；填 Gmail 就能用 Google 登入，不用代碼' : ''}`}
                </span>
              )}
              {/* 已經填 Gmail 的不用代碼就能登入；沒有密碼的人用下面的「產生首次登入代碼」 */}
              {!!window.GOOGLE_ID && canCode && member.hasPw && !isGmail(member.email) && (
                <button type="button" className="btn self-start" disabled={busy} onClick={() => void handleIssueCode()}>
                  產生 Google 登入代碼
                </button>
              )}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-[1rem] font-semibold">
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => setOn(e.target.checked)}
              className="size-5 accent-[var(--accent)]"
            />
            在職（可以登入）
          </label>
          </fieldset>

          {err && <p className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">{err}</p>}

          <Foot>
            {canDel && (
              <button type="button" className="btn warn big sm:mr-auto" disabled={busy} onClick={() => setDelConfirm(true)}>
                刪除
              </button>
            )}
            {canSetPw && idDone && !!id.trim() && (
              <button
                ref={pwBtn}
                type="button"
                className="btn big"
                disabled={busy}
                onClick={() => {
                  setResetErr('')
                  setAdminNewPw(pw)
                  setResetStep('admin')
                }}
              >
                {pw ? <Check className="size-4" /> : <KeyRound className="size-4" />}
                {pw ? '密碼已填好' : '設定密碼'}
              </button>
            )}
            {canCode && (
              <button
                type="button"
                className="btn big"
                disabled={busy}
                onClick={() => {
                  if (!member.hasPw) return void handleIssueCode()
                  setResetErr('')
                  setAdminNewPw('')
                  setResetStep('choose')
                }}
              >
                <KeyRound className="size-4" />
                {member.hasPw ? '重設密碼' : member.hasCode ? '重新產生首次代碼' : '產生首次登入代碼'}
              </button>
            )}
            <button type="button" className="btn big" onClick={onClose}>
              {can.edit ? '取消' : '關閉'}
            </button>
            {can.edit && (
              <button type="submit" className="btn go big" disabled={busy}>
                {busy ? '儲存中…' : '儲存'}
              </button>
            )}
          </Foot>
        </form>
      </ModalShell>

      {/* 重設密碼雙模式視窗 */}
      {resetStep === 'choose' && (
        <ModalShell title={`重設 ${member.name} 的密碼`} onClose={() => setResetStep('none')}>
          <p className="mt-0 text-[0.9375rem] text-[var(--mute)]">
            請選一種方式。兩種都會讓目前的密碼<b>立即失效</b>，已登入的裝置也會被登出。待辦、已填紀錄與負責的表單都不會變動。
          </p>
          <div className="mt-4 flex flex-col gap-2.5">
            <ActionBtn
              variant="primary"
              className="w-full justify-center"
              onClick={() => setResetStep('admin')}
            >
              管理員直接設定新密碼
            </ActionBtn>
            <ActionBtn
              variant="tinted"
              className="w-full justify-center"
              onClick={() => setResetStep('self')}
            >
              讓同仁自己設定（產生 4 位數代碼）
            </ActionBtn>
            <ActionBtn
              variant="clear"
              className="w-full justify-center"
              onClick={() => setResetStep('none')}
            >
              取消
            </ActionBtn>
          </div>
        </ModalShell>
      )}

      {resetStep === 'admin' && (
        <ModalShell title={member.hasPw ? '直接設定新密碼' : '設定密碼'} onClose={() => setResetStep('none')}>
          {member.hasPw && (
            <p className="mt-0 text-[0.9375rem] text-[var(--mute)]">
              請設定 <b>{member.name}</b> 的新密碼（至少 6 個字），設定後請當面或另行告知本人。舊密碼立即失效。
            </p>
          )}
          <label
            className="my-3 flex flex-col gap-1.5"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy && e.target instanceof HTMLInputElement) void handleAdminSetPw()
            }}
          >
            <span className="text-[0.9375rem] font-semibold">{member.hasPw ? '新密碼' : '密碼'}</span>
            <AdaptiveInput
              autoFocus
              type={showAdminPw ? 'text' : 'password'}
              autoComplete="new-password"
              value={adminNewPw}
              onValueChange={setAdminNewPw}
              placeholder={member.hasPw ? '輸入至少 6 個字的新密碼' : '至少 6 個字'}
              end={
                <button
                  type="button"
                  onClick={() => setShowAdminPw((s) => !s)}
                  aria-label={showAdminPw ? '隱藏密碼' : '顯示密碼'}
                  className="cursor-pointer border-0 bg-transparent p-1 text-[var(--mute)]"
                >
                  {showAdminPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              }
            />
          </label>
          {resetErr && <p className="m-0 mb-2 text-[0.875rem] font-semibold text-[var(--coral)]">{resetErr}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <ActionBtn variant="clear" onClick={() => setResetStep(member.hasPw ? 'choose' : 'none')}>
              {member.hasPw ? '返回' : '取消'}
            </ActionBtn>
            <ActionBtn variant="primary" disabled={busy} onClick={() => void handleAdminSetPw()}>
              {busy ? '設定中…' : member.hasPw || member.id ? '設定密碼' : '確定'}
            </ActionBtn>
          </div>
        </ModalShell>
      )}

      {resetStep === 'self' && (
        <ModalShell title="讓同仁自己設定？" onClose={() => setResetStep('none')}>
          <p className="mt-0 text-[0.9375rem]">執行後：</p>
          <ul className="my-2 flex flex-col gap-1.5 pl-5 text-[0.9375rem]">
            <li>
              <b>{member.name}</b> 目前的密碼會<b>立即失效</b>，已登入的裝置也會被登出。
            </li>
            <li>
              系統會產生一組新的 4 位數首次登入代碼，<b>只顯示這一次</b>，請交給本人。
            </li>
            <li>本人用代碼自行設定新密碼後即可登入。</li>
            <li>
              待辦、已填紀錄與負責的表單<b>都不會變動</b>。
            </li>
          </ul>
          {resetErr && <p className="m-0 mt-2 text-[0.875rem] font-semibold text-[var(--coral)]">{resetErr}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <ActionBtn variant="clear" onClick={() => setResetStep('choose')}>
              取消
            </ActionBtn>
            <ActionBtn variant="danger" disabled={busy} onClick={() => void handleResetSelfConfirm()}>
              {busy ? '處理中…' : '重設並產生代碼'}
            </ActionBtn>
          </div>
        </ModalShell>
      )}

      {delConfirm && (
        <ModalShell title={`刪除 ${member.name}？`} onClose={() => setDelConfirm(false)}>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[0.9375rem]">
            <li>
              從名單上拿掉，馬上<b>不能登入</b>。
            </li>
            <li>負責的職務、指定這個人填寫或審核的表單，會一起拿掉。</li>
            <li>
              填過、審過的紀錄<b>都會留著</b>，名字不變。
            </li>
            <li>180 天內可以從「操作紀錄」還原，密碼要重新設定。</li>
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <ActionBtn variant="clear" onClick={() => setDelConfirm(false)}>
              取消
            </ActionBtn>
            <ActionBtn variant="danger" disabled={busy} onClick={() => void handleDelete()}>
              {busy ? '刪除中…' : '刪除'}
            </ActionBtn>
          </div>
        </ModalShell>
      )}

      {/* 設為離職確認視窗 */}
      {resignConfirm && (
        <ModalShell title="設為離職？" onClose={() => setResignConfirm(false)}>
          <p className="mt-0 text-[0.9375rem]">
            執行後，<b>{member.name}</b> 會：
          </p>
          <ul className="my-2 flex flex-col gap-1.5 pl-5 text-[0.9375rem]">
            <li>
              立即<b>無法登入</b>，已登入的裝置也會被登出。
            </li>
            <li>
              待辦、已填紀錄、負責的表單與日曆參與者<b>全部保留</b>，不會刪除。
            </li>
            <li>人員列表會改顯示在「顯示離職」裡，之後可以再改回在職。</li>
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <ActionBtn variant="clear" onClick={() => setResignConfirm(false)}>
              取消
            </ActionBtn>
            <ActionBtn
              variant="danger"
              disabled={busy}
              onClick={() => {
                setResignConfirm(false)
                void commitSave()
              }}
            >
              設為離職
            </ActionBtn>
          </div>
        </ModalShell>
      )}
    </>
  )
}
