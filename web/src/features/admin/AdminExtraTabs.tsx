import { Fragment, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Clock,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react'
import { apiCall, errorCode, formatError, LOGIN_LOOKS, safeHref, storage, toLook } from '@/api/client'
import type { DutiesPageData, DutyItem, SettingsPageData, SyncCalendarResult } from '@/api/types'
import { ActionBtn, AdaptiveInput, StatusPill } from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { Empty, Fail, Foot, Ic, Loading, Pills, Row, Search as Find, Seg } from '@/components/ui/kit'
import { ModalShell } from '@/components/ui/Sheet'
import { toast } from '@/components/ui/toast'
import { UndoAsk, UndoBtn } from '@/features/record/Undo'
import { dayText, names, periodText, splitTarget, stampText, weekdayText } from '@/lib/format'

/* ==================== 職務負責人 ==================== */
type DutyCol = 'title' | 'who' | 'resp' | 'sup'
/** 可以排序的欄位：標題、第一次按是不是從大到小 */
const DUTY_COLS: Record<DutyCol, [head: string, down: boolean]> = {
  title: ['職務', true],
  who: ['由誰負責', false],
  resp: ['負責的表', true],
  sup: ['督促的表', true],
}
const DUTY_SORT = 'rf_dutyorder'

/** onPerms＝到「職位權限」頁勾這個職務的權限 */
export function AdminDutiesTab({ onPerms }: { onPerms: (title: string) => void }) {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [onlyEmpty, setOnlyEmpty] = useState(false)
  const [editing, setEditing] = useState<DutyItem | 'new' | null>(null)
  /** 剛新增的職務：還沒有表單會排在最下面，先放到最上面才看得到 */
  const [fresh, setFresh] = useState('')
  const [sort, setSort] = useState(() => {
    const v = storage.get<{ col: DutyCol; down: boolean }>(DUTY_SORT)
    return v && v.col in DUTY_COLS ? v : { col: 'title' as DutyCol, down: true }
  })
  const sortBy = (col: DutyCol, down: boolean) => {
    setSort({ col, down })
    storage.set(DUTY_SORT, { col, down })
    setFresh('')
  }

  const { data: pg, error, refetch } = useQuery({
    queryKey: ['listDuties'],
    queryFn: () => apiCall<DutiesPageData>('listDuties'),
  })

  if (!pg) return error ? <Fail error={error} onRetry={() => void refetch()} /> : <Loading />

  const staffMap = new Map(pg.staff.map((s) => [s.row, s]))
  const kw = q.trim()
  /** 有表單要填、卻沒人負責 */
  const alone = (d: DutyItem) => !d.people.length && !!d.resp
  const found = pg.duties.filter(
    (d) => !kw || d.title.includes(kw) || d.people.some((r) => staffMap.get(r)?.name.includes(kw)),
  )
  const nameOf = (d: DutyItem) => staffMap.get(d.people[0])?.name || ''
  /** 後端已經照職務高低排好 */
  const cmp: Record<DutyCol, (a: DutyItem, b: DutyItem) => number> = {
    title: (a, b) => pg.duties.indexOf(b) - pg.duties.indexOf(a),
    who: (a, b) => nameOf(a).localeCompare(nameOf(b), 'zh-Hant'),
    resp: (a, b) => a.resp - b.resp,
    sup: (a, b) => a.sup - b.sup,
  }
  const list = (onlyEmpty ? found.filter(alone) : [...found]).sort(
    (a, b) =>
      Number(b.title === fresh) - Number(a.title === fresh) || (sort.down ? -1 : 1) * cmp[sort.col](a, b),
  )
  /** 誰負責；手機只列前幾位 */
  const who = (d: DutyItem, short = false) => {
    const people = d.people.map((r) => staffMap.get(r)?.name).filter((x): x is string => !!x)
    if (people.length) return <span className="who-does">{short ? names(people) : people.join('、')}</span>
    if (!alone(d)) return <span>還沒有人</span>
    return (
      <span className="st bad">
        <Ic n="warn" />
        還沒有人負責
      </span>
    )
  }
  const about =
    '表單清單的「負責單位」寫的是職稱（例如：防火管理人、護理師）。在這裡指定每個職稱由誰負責，對應的表就會出現在該同仁的待辦裡。'

  return (
    <div>
      <p className="note w-only" style={{ marginBottom: 16 }}>
        {about}
      </p>
      <div className="bar">
        <Find value={q} label="搜尋職務或姓名" onChange={setQ} />
        <button type="button" className="btn go big" onClick={() => setEditing('new')}>
          <Ic n="plus" />
          新增職務
        </button>
      </div>
      <Pills
        label="看哪些職務"
        value={onlyEmpty ? 'none' : ''}
        options={[
          { v: '', t: '全部', n: found.length },
          { v: 'none', t: '有表單但沒人負責', n: found.filter(alone).length },
        ]}
        onChange={(v) => setOnlyEmpty(v === 'none')}
      />
      {!list.length ? (
        <Empty title={kw ? `找不到「${kw}」` : '每個職務都有人負責'}>{kw ? '換個關鍵字試試。' : null}</Empty>
      ) : (
        <>
          <ul className="rows card narrow">
            {list.map((d) => (
              <Row
                key={d.title}
                title={d.title}
                onClick={() => setEditing(d)}
                info={
                  <>
                    {who(d, true)}
                    {d.resp > 0 && <span>負責 {d.resp} 張</span>}
                    {d.sup > 0 && <span>督促 {d.sup} 張</span>}
                  </>
                }
              />
            ))}
          </ul>
          <div className="card">
            <table className="dt">
              <thead>
                <tr>
                  {(Object.keys(DUTY_COLS) as DutyCol[]).map((k) => {
                    const on = sort.col === k
                    const [head, down] = DUTY_COLS[k]
                    return (
                      <th key={k} aria-sort={!on ? 'none' : sort.down ? 'descending' : 'ascending'}>
                        <button
                          type="button"
                          className={`sort ${(on ? sort.down : down) ? '' : 'up'}`}
                          onClick={() => sortBy(k, on ? !sort.down : down)}
                        >
                          {head}
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.title} onClick={() => setEditing(d)}>
                    <td className="nw">
                      <button type="button">{d.title}</button>
                    </td>
                    <td>{who(d)}</td>
                    <td className="q nw">
                      {d.resp ? `${d.resp} 張${d.respSys ? `（${d.respSys} 張在系統）` : ''}` : '—'}
                    </td>
                    <td className="q nw">{d.sup ? `${d.sup} 張` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="note m-only" style={{ marginTop: 16 }}>
        {about}
      </p>

      {editing && (
        <DutyEditModal
          duty={editing === 'new' ? null : editing}
          staff={pg.staff}
          canPerm={!!pg.perms}
          onPerms={onPerms}
          onClose={() => setEditing(null)}
          onSaved={(next, added) => {
            if (added) {
              setFresh(added)
              setQ('')
              setOnlyEmpty(false)
            }
            qc.setQueryData(['listDuties'], next)
            // 改名會連表單的負責單位和人員的職務一起改，換人會影響誰要填
            ;['listStaffPage', 'listFormConfig', 'listForms', 'openForm', 'overview', 'myTodo', 'perms'].forEach(
              (k) => void qc.invalidateQueries({ queryKey: [k] }),
            )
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
  canPerm,
  onPerms,
  onClose,
  onSaved,
}: {
  /** 沒有就是新增 */
  duty: DutyItem | null
  staff: DutiesPageData['staff']
  /** 能不能加到職位權限 */
  canPerm: boolean
  onPerms: (title: string) => void
  onClose: () => void
  /** added＝剛新增的名稱 */
  onSaved: (next: DutiesPageData, added?: string) => void
}) {
  const [name, setName] = useState(duty?.title || '')
  const [search, setSearch] = useState('')
  const [sel, setSel] = useState<Set<number>>(() => new Set(duty?.people))
  /** 上次存好的名單，用來看出這次勾選或取消了誰 */
  const was = useRef(duty?.people || [])
  const listed = !!duty?.perm
  const [perm, setPerm] = useState(listed)
  const [busy, setBusy] = useState(false)
  const [delAsk, setDelAsk] = useState(false)
  const [err, setErr] = useState('')

  const groups = useMemo(() => {
    const map: Record<string, DutiesPageData['staff']> = {}
    const kw = search.trim()
    staff.forEach((a) => {
      if (kw && !`${a.name} ${a.title}`.includes(kw)) return
      const g = (a.campus ? `${a.campus}・` : '') + (a.dept || '未分部門')
      ;(map[g] = map[g] || []).push(a)
    })
    return Object.entries(map).sort(([x], [y]) => x.localeCompare(y, 'zh-Hant'))
  }, [staff, search])

  const toggle = (row: number) => {
    setSel((prev) => {
      const next = new Set(prev)
      if (next.has(row)) next.delete(row)
      else next.add(row)
      return next
    })
  }

  async function handleSave() {
    const nm = name.trim()
    if (!duty && !nm) return setErr('請填職務名稱。')
    setBusy(true)
    setErr('')
    /** 剛加到職位權限的，直接帶去勾 */
    const go = (title: string) =>
      perm && !listed ? { label: '去勾權限', run: () => onPerms(title) } : undefined
    try {
      if (!duty) {
        const next = await apiCall<DutiesPageData>('addDuty', { title: nm, rows: [...sel], ...(perm && { perm }) })
        toast.success(`已新增職務「${nm}」`, go(nm))
        return onSaved(next, nm)
      }
      // 名單可能在別的地方改過：以最新的為準，只套用這次勾選或取消的人
      const now = (await apiCall<DutiesPageData>('listDuties')).duties.find((d) => d.title === duty.title)
      if (!now) return setErr('這個職務剛剛被改名或移除了。請關掉這個視窗，重新整理後再改。')
      const rows = new Set(now.people)
      new Set([...sel, ...was.current]).forEach((r) => {
        if (sel.has(r) === was.current.includes(r)) return
        if (sel.has(r)) rows.add(r)
        else rows.delete(r)
      })
      let next = await apiCall<DutiesPageData>('saveDuty', {
        title: duty.title,
        rows: [...rows],
        ...(perm !== listed && { perm }),
      })
      was.current = [...rows]
      setSel(rows)
      if (nm && nm !== duty.title) {
        next = await apiCall<DutiesPageData>('renameDuty', { from: duty.title, to: nm })
      }
      toast.success('已儲存職務負責人', go(nm || duty.title))
      onSaved(next)
    } catch (er) {
      setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!duty) return
    if (!delAsk) return setDelAsk(true)
    setBusy(true)
    setErr('')
    try {
      const next = await apiCall<DutiesPageData>('deleteDuty', { title: duty.title })
      toast.success(`已移除職務「${duty.title}」`)
      onSaved(next)
    } catch (er) {
      setErr(formatError(er))
      setDelAsk(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalShell title={duty?.title || '新增職務'} wide onClose={onClose}>
      <div className="flex flex-col gap-3.5">
        <p className="m-0 text-[0.875rem] text-[var(--mute)]">
          {!duty
            ? '新增後，到「表單設定」把表單的填寫人或審核人加上這個職務，負責的人才會看到那些表。'
            : '勾選負責這個職務的人，可以選多位。'}
          {duty?.resp
            ? `他們會在「我的待辦」看到 ${duty.resp} 張「負責單位」是${duty.title}的表，也會收到提醒。`
            : ''}
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-[0.9375rem] font-semibold">職務名稱</span>
          <input
            value={name}
            maxLength={30}
            placeholder={duty ? undefined : '例：志工隊長'}
            onChange={(e) => {
              setName(e.target.value)
              setErr('')
            }}
            className="af-input"
          />
          {duty && (
            <span className="text-[0.875rem] text-[var(--mute)]">
              改名會同步更新全機構表單與人員職稱；改成既有職務將自動併入
              {listed ? '，權限照那個職務原本的。' : '。'}
            </span>
          )}
        </label>
        {canPerm && (
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[0.9375rem] font-semibold">也加到職位權限</div>
              <div className="text-[0.875rem] text-[var(--mute)]">
                {!duty?.perm
                  ? '選「是」，這個職務就會出現在「職位權限」頁，可以勾它能看什麼、做什麼。'
                  : !duty.perm.length
                    ? '現在還沒有勾權限，到「職位權限」頁可以勾。'
                    : perm
                      ? `現在勾了 ${duty.perm.length} 項，到「職位權限」頁可以改。`
                      : `儲存後，勾好的 ${duty.perm.length} 項權限會一起拿掉：${duty.perm.join('、')}。`}
              </div>
            </div>
            <Seg
              small
              label="也加到職位權限"
              value={perm ? '是' : '否'}
              options={[
                ['是', '是'],
                ['否', '否'],
              ]}
              onChange={(v) => setPerm(v === '是')}
            />
          </div>
        )}
        {!duty && <span className="-mb-2 text-[0.9375rem] font-semibold">由誰負責（可以之後再選）</span>}
        <AdaptiveInput
          size="md"
          start={<Search className="size-4 opacity-60" />}
          placeholder="搜尋姓名或職稱…"
          value={search}
          onValueChange={setSearch}
          clearLabel="清除搜尋"
        />
        <div className="max-h-[clamp(11rem,calc(90dvh-36.5rem),18rem)] overflow-y-auto rounded-2xl border border-[var(--line)] p-3 sm:max-h-[clamp(11rem,calc(90dvh-31.5rem),18rem)]">
          {groups.length ? (
            groups.map(([g, people]) => (
              <div key={g} className="mb-3 last:mb-0">
                <h4 className="m-0 mb-1 px-2 text-[0.875rem] font-bold text-[var(--mute)]">{g}</h4>
                {people.map((a) => (
                  <label
                    key={a.row}
                    className="flex min-h-[2.625rem] cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-[var(--soft)]"
                  >
                    <input
                      type="checkbox"
                      checked={sel.has(a.row)}
                      onChange={() => toggle(a.row)}
                      className="size-5 accent-[var(--accent)]"
                    />
                    <b>{a.name}</b>
                    <span className="text-[0.875rem] text-[var(--mute)]">{a.title}</span>
                  </label>
                ))}
              </div>
            ))
          ) : (
            <p className="m-0 py-4 text-center text-[0.875rem] text-[var(--mute)]">沒有符合的同仁</p>
          )}
        </div>
        {err && <p className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">{err}</p>}
        <Foot>
          {duty && !duty.resp && !duty.sup && (
            <button type="button" className="btn warn big" disabled={busy} onClick={() => void handleDelete()}>
              {delAsk ? '再按一次移除' : '移除職務'}
            </button>
          )}
          <button type="button" className="btn big" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn go big" disabled={busy} onClick={() => void handleSave()}>
            {!duty ? (busy ? '新增中…' : '新增') : busy ? '儲存中…' : '儲存'}
          </button>
        </Foot>
      </div>
    </ModalShell>
  )
}

/* ==================== 系統設定 ==================== */
const BOOL_GROUPS = [
  {
    title: '表單填寫選項',
    desc: '',
    items: [
      ['按鈕留白', '按鈕文字與邊緣留空白', '按鈕和選項的文字兩側留空'],
      ['凱琳表單也提醒', '凱琳的表單也提醒', '凱琳已有的表也發日曆與待辦提醒'],
      ['表單頁顯示凱琳表單', '表單頁顯示凱琳的表單', '凱琳已有的表也能在表單頁填寫'],
      ['顯示全部打勾按鈕', '顯示快速勾選按鈕', '檢查表與打勾表格顯示快速勾選按鈕'],
      ['全部欄位必填', '全部欄位必填（備註除外）', '送審時，除備註欄外都要填'],
    ],
  },
  {
    title: '通知',
    desc: '',
    items: [['日曆通知', 'Google 日曆提醒', '關閉後不發 Google 日曆提醒']],
  },
  {
    title: '審核規則',
    desc: '管理員的審核要不要再經過另一位管理員。',
    items: [
      ['關閉審核', '關閉審核（送出即定案）', '送出後直接定案，不需審核'],
      ['管理者審核需他人複核', '管理者審核需他人複核', '管理員核可後，需另一位管理員複核'],
    ],
  },
] as const

const LEVEL_ROWS = [
  ['Lv.1', '填寫者', '填寫與查看自己負責的表單（無審核權）'],
  ['Lv.2', '副主任', '可審核、留言、代修被指派的表單'],
  ['Lv.3', '主任', '可審核、留言、代修全機構所有表單（跨表代審自動標註）＋總覽'],
  ['Lv.4', '管理員', '可審核全部表單與參與複核（受上方「需他人複核」規則控管）'],
  ['Lv.5', '系統管理員', '全系統權限（人員、表單設定、系統設定、修改紀錄）'],
] as const

const LOOK_KEY = '登入畫面'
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

export function AdminSettingsTab({
  canLink,
  onOptsChanged,
}: {
  /** 可不可以改資料庫連線 */
  canLink: boolean
  onOptsChanged: () => void
}) {
  const qc = useQueryClient()
  const { data: s, error, refetch } = useQuery({
    queryKey: ['getSettings'],
    queryFn: () => apiCall<SettingsPageData>('getSettings'),
  })
  const [vals, setVals] = useState<Record<string, string> | null>(null)
  const [workerUrl, setWorkerUrl] = useState('')
  const [workerKey, setWorkerKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [calSyncing, setCalSyncing] = useState(false)
  const [calModal, setCalModal] = useState<SyncCalendarResult | null>(null)
  const [doneTicks, setDoneTicks] = useState<Record<string, number>>({})
  /** 存檔一個一個來：每次都要帶上一次存好的版本，同時送會被當成別人改過 */
  const line = useRef<Promise<unknown>>(Promise.resolve())
  /** 有一個被別人的修改擋下時，排在後面的也不送：他還沒看過最新的內容 */
  const clash = useRef<{ n: number; e: unknown }>({ n: 0, e: null })
  const bumpDone = (k: string) => setDoneTicks((p) => ({ ...p, [k]: (p[k] || 0) + 1 }))

  if (!s) return error ? <Fail error={error} onRetry={() => void refetch()} /> : <Loading />
  // 只記改過的：存檔被擋下、換成最新內容後，自己改的還在
  const curVals = { ...s.values, ...vals }

  /** 只送這次改的；回來後一定是最新的版本，下一個才接著送 */
  function put(patch: Record<string, string>): Promise<void> {
    const { n } = clash.current
    const job = line.current.then(async () => {
      if (n !== clash.current.n) throw clash.current.e
      const rev = qc.getQueryData<SettingsPageData>(['getSettings'])?.rev
      try {
        qc.setQueryData(['getSettings'], await apiCall<SettingsPageData>('saveSettings', { ...patch, rev }))
      } catch (e) {
        if (errorCode(e) === 'conflict') {
          clash.current = { n: clash.current.n + 1, e }
          await refetch()
        }
        throw e
      }
    })
    line.current = job.catch(() => {})
    return job
  }
  /** 存好的就不用再記著；存檔途中又改過的留著 */
  const drop = (patch: Record<string, string>) =>
    setVals((p) => Object.fromEntries(Object.entries(p || {}).filter(([k, v]) => patch[k] !== v)))

  async function toggleOpt(k: string, nextVal: string) {
    // 先換過去，存不了再換回來；下面還沒存的欄位不動
    setVals((p) => ({ ...p, [k]: nextVal }))
    try {
      await put({ [k]: nextVal })
      onOptsChanged()
      toast.success('已儲存')
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      drop({ [k]: nextVal })
    }
  }

  /** 存在網站自己的資料庫，不經過 Google，所以和上面的選項分開存 */
  async function pickLook(look: string) {
    const was = s!.values[LOOK_KEY]
    const show = (v: string) =>
      qc.setQueryData<SettingsPageData>(['getSettings'], (p) => p && { ...p, values: { ...p.values, [LOOK_KEY]: v } })
    show(look)
    try {
      const job = line.current.then(() => apiCall('saveLoginLook', look))
      line.current = job.catch(() => {})
      await job
      storage.set('rf_look', look)
      onOptsChanged()
      toast.success('已儲存')
    } catch (e) {
      show(was)
      toast.error(formatError(e))
    }
  }

  async function saveAllValues(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const patch = { ...vals }
      await put(patch)
      drop(patch)
      bumpDone('saveAll')
      toast.success('設定值已儲存')
    } catch (er) {
      toast.error(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  async function handleSyncCalendar() {
    setCalSyncing(true)
    try {
      const raw = await apiCall<SyncCalendarResult | string>('syncCalendar')
      const res: SyncCalendarResult | null =
        typeof raw === 'string' ? (JSON.parse(raw) as SyncCalendarResult) : raw
      if (!res) throw new Error('無法讀取同步結果')
      bumpDone('cal')
      setCalModal(res)
      void qc.invalidateQueries({ queryKey: ['getSettings'] })
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      setCalSyncing(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {BOOL_GROUPS.map((grp) => (
        <section
          key={grp.title}
          className="rounded-[1.375rem] bg-[var(--card)] p-5"
        >
          <h3 className="m-0 mb-1 text-[1.1875rem] font-bold">{grp.title}</h3>
          {grp.desc && <p className="m-0 mb-3 text-[0.875rem] text-[var(--mute)]">{grp.desc}</p>}
          <div className="mt-2 divide-y divide-[var(--line)]">
            {grp.items.map(([k, label, hint]) => {
              const on = (curVals[k] || '否') === '是'
              return (
                <div key={k} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <div className="text-[1rem] font-semibold text-[var(--ink)]">{label}</div>
                    <div className="text-[0.875rem] text-[var(--mute)]">{hint}</div>
                  </div>
                  <Seg
                    small
                    label={label}
                    value={on ? '是' : '否'}
                    options={[
                      ['是', '是'],
                      ['否', '否'],
                    ]}
                    onChange={(v) => void toggleOpt(k, v)}
                  />
                </div>
              )
            })}
          </div>
        </section>
      ))}

      <section className="rounded-[1.375rem] bg-[var(--card)] p-5">
        <h3 className="m-0 mb-1 text-[1.1875rem] font-bold">畫面</h3>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
          <div>
            <div className="text-[1rem] font-semibold text-[var(--ink)]">登入畫面</div>
            <div className="text-[0.875rem] text-[var(--mute)]">所有人的手機和電腦都會換</div>
          </div>
          <Seg
            small
            label="登入畫面"
            value={toLook(curVals[LOOK_KEY])}
            options={LOGIN_LOOKS.map((x) => [x, x])}
            onChange={(v) => void pickLook(v)}
          />
        </div>
      </section>

      {/* 職位審核層級表 */}
      <section className="rounded-[1.375rem] bg-[var(--card)] p-5">
        <h3 className="m-0 mb-1 text-[1.1875rem] font-bold">職位審核層級表</h3>
        <p className="m-0 mb-4 text-[0.875rem] text-[var(--mute)]">
          職級越高權限越大；高階主管代審或代修時，系統都會自動記入表單底部的審核與修改紀錄。
        </p>
        <dl className="levels">
          {LEVEL_ROWS.map(([lv, role, desc]) => (
            <div key={lv}>
              <dt>
                <span className="tabular-nums">{lv}</span>
                {role}
              </dt>
              <dd>{desc}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-[1.375rem] bg-[var(--card)] p-5">
        <h3 className="m-0 mb-1 text-[1.1875rem] font-bold">通知與排程</h3>
        {/* 每一項都是左邊名稱和說明、右邊按鍵，跟上面的開關同一種排法 */}
        <div className="mt-2 divide-y divide-[var(--line)]">
          <div className="py-3">
            <div className="text-[1rem] font-semibold">網站網址</div>
            {safeHref(s.url) ? (
              <a
                href={safeHref(s.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="block break-all text-[0.875rem] text-[var(--mute)] underline underline-offset-4"
              >
                {s.url}
              </a>
            ) : (
              <div className="text-[0.875rem] text-[var(--mute)]">部署後才會有</div>
            )}
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <div className="text-[1rem] font-semibold">今日 Email 剩餘額度</div>
            <span className="whitespace-nowrap text-[1rem] font-semibold tabular-nums">
              {s.quota < 0 ? '—' : `${s.quota} 封`}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="flex items-center gap-3">
              <span className="text-[1rem] font-semibold">每日排程</span>
              <StatusPill status={s.trigger ? '已安裝' : '尚未安裝'} />
            </div>
            <ActionPill sm>
              <ActionPillBtn
                defaultOpen
                doneTick={doneTicks.trigger}
                doneLabel="已安裝"
                icon={<Clock className="size-4" />}
                label={s.trigger ? '重新安裝' : '安裝每日排程'}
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
            </ActionPill>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-[1_1_14rem]">
              <div className="text-[1rem] font-semibold">日曆提醒</div>
              <div className="text-[0.875rem] text-[var(--mute)]">
                {s.calendar
                  ? '已建立「例行表單提醒」日曆，各表的期限會自動加入。'
                  : '尚未建立。按「同步日曆」第一次建立。'}
              </div>
            </div>
            <ActionPill sm>
              {s.calendar && (
                <ActionPillBtn
                  href={s.calendar}
                  target="_blank"
                  rel="noopener noreferrer"
                  icon={<ExternalLink className="size-4" />}
                  label="開啟日曆"
                />
              )}
              <ActionPillBtn
                variant="primary"
                defaultOpen
                loading={calSyncing}
                doneTick={doneTicks.cal}
                doneLabel="已同步"
                icon={<RefreshCw className="size-4" />}
                label={calSyncing ? '同步中…' : '同步日曆'}
                onClick={() => void handleSyncCalendar()}
              />
            </ActionPill>
          </div>

          {canLink && <form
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
            className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <div className="text-[1rem] font-semibold">Cloudflare 快速後端</div>
              <p className="m-0 text-[0.875rem] text-[var(--mute)]">
                {s.worker
                  ? `已連接：${s.worker}。按「重新同步」會把試算表整份重送一次。`
                  : '連接後，網站日常讀寫改由 Cloudflare 處理（更快），試算表仍是可直接編輯的副本。'}
              </p>
            </div>
            <input
              value={workerUrl || s.worker || ''}
              onChange={(e) => setWorkerUrl(e.target.value)}
              placeholder="https://autofill-forms-api.xxx.workers.dev"
              className="af-input"
            />
            <AdaptiveInput
              type={showKey ? 'text' : 'password'}
              value={workerKey}
              onValueChange={setWorkerKey}
              placeholder={s.worker ? '已設定，重新同步可留空' : 'SYNC_KEY（和 GitHub 的 SYNC_KEY 相同）'}
              end={
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? '隱藏金鑰' : '顯示金鑰'}
                  className="cursor-pointer border-0 bg-transparent p-1 text-[var(--mute)]"
                >
                  {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              }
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
          </form>}
        </div>
      </section>

      <form
        onSubmit={saveAllValues}
        className="rounded-[1.375rem] bg-[var(--card)] p-5"
      >
        <h3 className="m-0 mb-4 text-[1.1875rem] font-bold">機構與資料夾設定值</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SETTING_KEYS.map((k) => (
            <label
              key={k}
              className={`flex flex-col gap-1 ${/資料夾/.test(k) ? 'sm:col-span-2' : ''}`}
            >
              <span className="text-[0.9375rem] font-semibold">{k}</span>
              {k === '通知方式' ? (
                <select
                  value={curVals[k] || '日曆'}
                  onChange={(e) => setVals({ ...vals, [k]: e.target.value })}
                  className="af-select"
                >
                  {['日曆', 'Email', '兩者', '關閉'].map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : k === '啟用日期' ? (
                <DateTimePicker
                  kind="date"
                  value={curVals[k] || ''}
                  onChange={(v) => setVals({ ...vals, [k]: v })}
                  ariaLabel="啟用日期"
                />
              ) : (
                <input
                  type="text"
                  value={curVals[k] || ''}
                  onChange={(e) => setVals({ ...vals, [k]: e.target.value })}
                  className="af-input"
                />
              )}
              {s.notes[k] && <span className="text-[0.875rem] text-[var(--mute)]">{s.notes[k]}</span>}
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

      {/* 日曆同步詳細結果彈窗 */}
      {calModal && (
        <ModalShell title="日曆已同步" onClose={() => setCalModal(null)}>
          <div className="flex flex-col gap-2.5 text-[0.9375rem]">
            <p className="m-0">
              新增 <b>{calModal.created || 0}</b> 個、更新 <b>{calModal.updated || 0}</b> 個、移除{' '}
              <b>{calModal.removed || 0}</b> 個重複事件。
            </p>
            {calModal.calendar && (
              <p className="m-0">
                <a
                  href={calModal.calendar}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
                >
                  開啟「例行表單提醒」日曆
                </a>
              </p>
            )}
            {calModal.shared && calModal.shared.length > 0 && (
              <p className="m-0 text-[0.875rem] text-[var(--mute)]">
                已分享日曆給 {calModal.shared.length} 位管理員（{calModal.shared.join('、')}）。
              </p>
            )}
            {calModal.noEmail && calModal.noEmail.length > 0 && (
              <p className="m-0 text-[0.875rem] text-[var(--coral)]">
                以下人員沒有 Email，收不到提醒：{calModal.noEmail.join('、')}。請到「人員」補上。
              </p>
            )}
            {calModal.shareNoEmail && calModal.shareNoEmail.length > 0 && (
              <p className="m-0 text-[0.875rem] text-[var(--mute)]">
                這些管理員沒有 Email，無法自動分享日曆：{calModal.shareNoEmail.join('、')}。
              </p>
            )}
            {calModal.shareErrors && calModal.shareErrors.length > 0 && (
              <p className="m-0 text-[0.875rem] text-[var(--coral)]">
                部分分享失敗（已記入提醒紀錄）：{calModal.shareErrors.join('、')}。
              </p>
            )}
          </div>
          <div className="mt-4 flex justify-end">
            <ActionBtn variant="primary" size="md" onClick={() => setCalModal(null)}>
              關閉
            </ActionBtn>
          </div>
        </ModalShell>
      )}
    </div>
  )
}

/* ==================== 操作紀錄 ==================== */
function humanLogDetail(raw: string): string {
  try {
    const o = JSON.parse(raw)
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      return Object.entries(o as Record<string, unknown>)
        .filter(([, v]) => v !== null && v !== '')
        .map(([k, v]) => `${k}：${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join('；')
    }
  } catch {
    /* keep raw string */
  }
  // 紀錄的內部編號對看的人沒有意義，不顯示（搜尋還是找得到）
  return String(raw || '').replace(/紀錄 [0-9a-f]{32}/g, '').trim()
}

export function AdminLogTab() {
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [act, setAct] = useState('')
  const [expanded, setExpanded] = useState<number | null>(null)
  const [undo, setUndo] = useState('')

  const { data: logs, error, refetch } = useQuery({
    queryKey: ['getLog'],
    queryFn: () => apiCall<string[][]>('getLog', 300),
    // 剛在別頁改的也要馬上看得到
    staleTime: 0,
  })

  if (!logs) return error ? <Fail error={error} onRetry={() => void refetch()} /> : <Loading />
  if (!logs.length) {
    return (
      <div className="rounded-[1.375rem] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
        <b className="mb-1 block text-[1.25rem] text-[var(--ink)]">目前還沒有修改紀錄</b>
        人員、表單設定或紀錄異動時會記在這裡。
      </div>
    )
  }

  const acts = [...new Set(logs.map((r) => r[3]).filter(Boolean))]
  const kw = q.trim().toLowerCase()
  const lines = logs
    .map((r, i) => {
      const [target, period] = splitTarget(r[4])
      return { i, raw: r, day: String(r[0]).slice(0, 10), time: String(r[0]).slice(11, 16), who: r[2] || r[1], target, period, detail: humanLogDetail(r[5] || '') }
    })
    .filter(({ raw: r }) => (!act || r[3] === act) && (!kw || r.join(' ').toLowerCase().includes(kw)))

  return (
    <div>
      <div className="bar">
        <Find value={q} label="搜尋紀錄" onChange={setQ} />
        <select className="in" aria-label="動作類型" value={act} onChange={(e) => setAct(e.target.value)}>
          <option value="">所有動作</option>
          {acts.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>
      {!lines.length ? (
        <Empty title={kw ? `找不到「${q.trim()}」` : '沒有這類紀錄'}>換個關鍵字，或看所有動作。</Empty>
      ) : (
        <ul className="rows card log">
          <li className="log-h" aria-hidden="true">
            <span>時間</span>
            <span>人員</span>
            <span className="doing">動作</span>
            <span>內容</span>
          </li>
          {lines.map((x, n) => {
            const open = expanded === x.i
            return (
              <Fragment key={x.i}>
                {x.day !== lines[n - 1]?.day && (
                  <li className="log-day">
                    {dayText(x.day)}，{weekdayText(x.day)}
                  </li>
                )}
                <li>
                  <button type="button" className="log-r" aria-expanded={open} onClick={() => setExpanded(open ? null : x.i)}>
                    <span className="at">
                      <span className="d">{dayText(x.day)} </span>
                      {x.time}
                    </span>
                    <b>{x.who}</b>
                    <span className="doing">{x.raw[3]}</span>
                    <span className="what">
                      {/* 手機把動作接在內容前面，不另外佔一欄 */}
                      <span className="doing-in">{x.raw[3]}　</span>
                      {x.target}
                      {x.period && '　'}
                      {x.period && <span className="whitespace-nowrap">{x.period}</span>}
                      {x.detail && !open && <span className="more">{x.target && '　'}{x.detail}</span>}
                    </span>
                  </button>
                  {/* 點開後的區塊：完整的說明和「還原」。raw[6]＝還原編號，raw[7]＝已經還原過 */}
                  {open && (
                    <div className="log-x">
                      {x.detail && <p>{x.detail}</p>}
                      <div className="log-f">
                        <p className="at">{stampText(x.raw[0], true)}</p>
                        {x.raw[6] && (
                          <UndoBtn
                            done={x.raw[7] === '1'}
                            label={[x.who, x.raw[3], x.target].filter(Boolean).join(' ')}
                            onClick={() => setUndo(x.raw[6])}
                          />
                        )}
                      </div>
                      {!x.raw[6] && x.detail !== '沒有改到東西' && (
                        <p className="at">這一筆沒有留下修改前的內容，不能還原。</p>
                      )}
                    </div>
                  )}
                </li>
              </Fragment>
            )
          })}
        </ul>
      )}
      {undo && (
        <UndoAsk
          id={undo}
          onClose={() => setUndo('')}
          onDone={() => {
            setUndo('')
            setExpanded(null)
            // 改回來的可能是任何一頁的資料，全部重讀
            void qc.invalidateQueries()
          }}
        />
      )}
    </div>
  )
}
