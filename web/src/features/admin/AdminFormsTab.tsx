import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiCall, errorCode, formatError } from '@/api/client'
import type {
  DutiesPageData,
  StaffPageData,
  FieldRuleItem,
  FieldRulesPayload,
  FormConfigItem,
  StaffMember,
} from '@/api/types'
import {
  ActionBtn,
  PageSkeleton,
} from '@/components/ui/Adaptive'
import { DateTimePicker } from '@/components/ui/DateTimePicker'
import { Fail, Foot, Ic, Loading, Pills, Search as Find } from '@/components/ui/kit'
import { ModalShell } from '@/components/ui/Sheet'
import { countTags, tagDraft, TagField, tagsIn } from '@/features/forms/Tags'
import { toast } from '@/components/ui/toast'
import { merge } from '@/lib/merge'
import { useRebase } from '@/lib/useRebase'
import { useWide } from '@/lib/useRoute'
import { FormBuilderModal } from './FormBuilderModal'
import { FormsPhone } from './FormsPhone'
import { FormsTable, TPL_ACCEPT, usePrinting } from './FormsTable'

const CYCLE_OPTS = ['每日', '每週', '每月', '每季', '每半年', '每年', '發生時', '新入住', '退住時', '有需求時']

const RULE_FMT = [
  ['', '不限'],
  ['mobile', '手機（09 開頭 10 碼）'],
  ['phone', '市話（含區碼）'],
  ['id', '身分證字號'],
  ['custom', '自訂'],
] as const

const RULE_PAT: Record<string, [string, string]> = {
  mobile: ['^09\\d{8}$', '手機請填 09 開頭 10 碼'],
  phone: ['^0\\d{1,2}-?\\d{6,8}$', '電話請填區碼加號碼，例如 04-12345678'],
  id: ['^[A-Z][12]\\d{8}$', '身分證字號格式不對（1 個英文字母加 9 碼數字）'],
}

function splitToks(s: string): string[] {
  return String(s || '')
    .split(/[、,，/／\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
}

/** 與職務負責人同步的職稱清洗：去除「個人卷宗NO-xx」、括號備註與非職稱字樣 */
function cleanTitle(s: string): string {
  const t = String(s || '')
    .replace(/個人卷宗.*$/g, '')
    .replace(/NO-?\d+/gi, '')
    .replace(/[？?（(][^）)]*[）)]/g, '')
    .replace(/[？?（）()]/g, '')
    .replace(/總表未列|簽到對象/g, '')
    .replace(/\s+/g, '')
    .trim()
  if (!t || /^(-|—|無)$/.test(t)) return ''
  return t
}

function parseUnitList(s: string): string[] {
  const out: string[] = []
  splitToks(s).forEach((raw) => {
    const c = cleanTitle(raw)
    if (c && !out.includes(c)) out.push(c)
  })
  return out
}

function resolveStaffFor(
  units: string[],
  people: string[],
  staffList: StaffMember[],
  isReview?: boolean,
): string[] {
  const names: string[] = []
  const onStaff = staffList.filter((a) => a.on && a.dept !== '管理員')
  // 沒有審核權的人，指定了後端也不會算
  const cannot = (a: StaffMember) => isReview && !(a.canReview ?? /副主任|主任|管理員/.test(a.role || ''))
  if (people.length) {
    people.forEach((p) => {
      const hit = onStaff.find((a) => a.id === p || a.name === p)
      if (hit && cannot(hit)) return
      const label = hit ? hit.name : p
      if (label && !names.includes(label)) names.push(label)
    })
  }
  // 有指定同仁時，單位不算
  if (units.length && !people.length) {
    onStaff.forEach((a) => {
      const ts = parseUnitList(a.titles || '')
      if (!units.some((u) => ts.includes(u))) return
      if (cannot(a)) return
      if (!names.includes(a.name)) names.push(a.name)
    })
  }
  return names
}

function CycleSelectField({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  const trimmed = value.trim()
  const isStd = !trimmed || CYCLE_OPTS.includes(trimmed)
  const [customMode, setCustomMode] = useState(!isStd)

  return (
    <div className="flex flex-col gap-1.5">
      <select
        value={customMode ? '__custom__' : trimmed}
        onChange={(e) => {
          if (e.target.value === '__custom__') {
            setCustomMode(true)
          } else {
            setCustomMode(false)
            onChange(e.target.value)
          }
        }}
        className="af-select"
      >
        {!trimmed && <option value="">（未設定）</option>}
        {CYCLE_OPTS.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value="__custom__">自訂…</option>
      </select>
      {customMode && (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="輸入自訂週期（可用、分隔）"
          className="af-input"
        />
      )}
    </div>
  )
}

/** 「負責單位 + 指定同仁」挑選器。和後端一樣：有指定同仁時只算指定的人，沒有才看單位（與職務負責人完全同步，並支援自訂單位） */
function AssigneeUnitPicker({
  label,
  hint,
  isReview,
  units,
  people,
  dutyTitles,
  staffList,
  onChangeUnits,
  onChangePeople,
}: {
  label: string
  hint: string
  isReview?: boolean
  units: string[]
  people: string[]
  dutyTitles: string[]
  staffList: StaffMember[]
  onChangeUnits: (next: string[]) => void
  onChangePeople: (next: string[]) => void
}) {
  const [showCustom, setShowCustom] = useState(false)
  const [customInput, setCustomInput] = useState('')
  const onStaff = useMemo(
    () => staffList.filter((a) => a.on && a.dept !== '管理員'),
    [staffList],
  )
  const staffLabel = (tok: string) => {
    const hit = onStaff.find((a) => a.id === tok || a.name === tok)
    return hit ? hit.name : tok
  }
  const previewNames = useMemo(
    () => resolveStaffFor(units, people, staffList, isReview),
    [units, people, staffList, isReview],
  )
  // 有對到人，但都沒有審核權：後端會改由主任審核。這裡的名單沒有職位，算不出是誰，存檔後清單上會顯示
  const toDirector = isReview && !previewNames.length && resolveStaffFor(units, people, staffList).length > 0

  const handleSelect = (val: string) => {
    if (!val) return
    if (val === '__custom__') {
      setShowCustom(true)
      return
    }
    if (val.startsWith('u:')) {
      const u = val.slice(2)
      if (u && !units.includes(u)) onChangeUnits([...units, u])
    } else if (val.startsWith('p:')) {
      const p = val.slice(2)
      if (p && !people.includes(p)) onChangePeople([...people, p])
    }
  }

  const addCustomUnit = () => {
    const c = cleanTitle(customInput)
    if (!c) return
    if (!units.includes(c)) onChangeUnits([...units, c])
    setCustomInput('')
    setShowCustom(false)
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <span className="text-[0.9375rem] font-semibold text-[var(--ink)]">{label}</span>
        <span className="text-[0.875rem] text-[var(--mute)]">{hint}</span>
      </div>

      {/* 已選標籤（單位 + 個別同仁） */}
      <div className="chips">
        {units.map((u) => (
          <span key={`u-${u}`} className="chip">
            單位：{u}
            <button
              type="button"
              aria-label={`移除單位 ${u}`}
              onClick={() => onChangeUnits(units.filter((x) => x !== u))}
              data-edit=""
            >
              <Ic n="x" />
            </button>
          </span>
        ))}
        {people.map((p) => (
          <span key={`p-${p}`} className="chip ok">
            指定：{staffLabel(p)}
            <button
              type="button"
              aria-label={`移除指定同仁 ${staffLabel(p)}`}
              onClick={() => onChangePeople(people.filter((x) => x !== p))}
              data-edit=""
            >
              <Ic n="x" />
            </button>
          </span>
        ))}
        {units.length === 0 && people.length === 0 && (
          <span className="text-[0.875rem] text-[var(--mute)]">尚未選擇單位或指定同仁</span>
        )}
      </div>

      <select
        value=""
        aria-label={`加入${label}`}
        onChange={(e) => handleSelect(e.target.value)}
        className="af-select min-h-[2.625rem] text-[0.875rem]"
      >
        <option value="">＋ 加入單位或指定同仁…</option>
        <optgroup label="職務單位（與職務負責人同步）">
          {dutyTitles.map((t) => (
            <option key={`u:${t}`} value={`u:${t}`}>
              單位：{t}
            </option>
          ))}
          <option value="__custom__">＋ 輸入自訂單位／職稱…</option>
        </optgroup>
        <optgroup label="指定個別同仁">
          {onStaff.map((a) => (
            <option key={`p:${a.row}`} value={`p:${a.id || a.name}`}>
              同仁：{a.name}（{a.campus || '未設院區'}）
            </option>
          ))}
        </optgroup>
      </select>

      {showCustom && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addCustomUnit()
              }
            }}
            placeholder="輸入單位或職稱（例：防火管理人）"
            className="af-input min-h-[2.375rem] flex-1 text-[0.875rem]"
          />
          <ActionBtn variant="tinted" size="sm" onClick={addCustomUnit}>
            加入
          </ActionBtn>
          <ActionBtn variant="clear" size="sm" onClick={() => setShowCustom(false)}>
            取消
          </ActionBtn>
        </div>
      )}

      <div className="text-[0.875rem] text-[var(--mute)]">
        實際名單：
        {previewNames.length ? (
          <span className="font-semibold text-[var(--ink)]">{previewNames.join('、')}</span>
        ) : (
          <span className="text-[var(--coral)]">
            {toDirector
              ? '選的人都沒有審核權，會改由主任審核（儲存後可在清單看到是誰）'
              : '尚未對應到任何在職同仁（請於「職務負責人」設定，或改選個別同仁）'}
          </span>
        )}
        {units.length > 0 && people.length > 0 && <span className="ib">（已指定同仁，{units.join('、')}先不算）</span>}
      </div>
    </div>
  )
}

/** adding：手機的「新增」按鍵在頁面最上面，由 AdminView 按下後傳進來 */
export function AdminFormsTab({
  today,
  seeStaff,
  canDelete,
  adding,
  onAdded,
}: {
  today: string
  /** 可不可以看人員清單 */
  seeStaff: boolean
  /** 可不可以刪除項次 */
  canDelete: boolean
  adding: boolean
  onAdded: () => void
}) {
  const qc = useQueryClient()
  const wide = useWide()
  const printing = usePrinting()
  const [cov, setCov] = useState(false)
  const [q, setQ] = useState('')
  const [tplFilter, setTplFilter] = useState('')
  const [editing, setEditing] = useState<FormConfigItem | null>(null)
  const [rulesTarget, setRulesTarget] = useState<FormConfigItem | null>(null)
  const [builderTarget, setBuilderTarget] = useState<FormConfigItem | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  const { data: list, error, refetch } = useQuery({
    queryKey: ['listFormConfig'],
    queryFn: () => apiCall<FormConfigItem[]>('listFormConfig'),
  })

  const dutiesQuery = useQuery({
    queryKey: ['listDuties'],
    queryFn: () => apiCall<DutiesPageData>('listDuties'),
  })

  const dutyTitles = useMemo(() => {
    const out: string[] = []
    ;(dutiesQuery.data?.duties || []).forEach((d) => {
      const c = cleanTitle(d.title)
      if (c && !out.includes(c)) out.push(c)
    })
    return out
  }, [dutiesQuery.data])

  const staffQuery = useQuery({
    queryKey: ['listStaffPage'],
    queryFn: () => apiCall<StaffPageData>('listStaffPage'),
    enabled: seeStaff,
  })
  const staffList = useMemo<StaffMember[]>(() => {
    const full = staffQuery.data?.list || []
    const pick = dutiesQuery.data?.staff || []
    if (!pick.some((a) => a.canReview != null)) return full
    // 新版後端：只管表單的人看不到人員清單，名單用職務負責人那一份。
    // 那份不給帳號；看得到人員的人再補上，才認得出以前用帳號指定的人
    return pick.map((a) => ({ ...a, on: true, id: full.find((x) => x.row === a.row)?.id || '' }))
  }, [dutiesQuery.data, staffQuery.data])

  if (!list) return error ? <Fail error={error} onRetry={() => void refetch()} /> : <Loading />

  const scope = list.filter((f) => (cov ? !f.sys : f.sys))
  const kw = q.trim().toLowerCase()
  const found = (f: FormConfigItem) =>
    !kw ||
    [f.no, f.item, f.name, f.cycles.join(' '), f.assignees.join(' '), f.reviewers.join(' '), ...(f.tags || [])]
      .join(' ')
      .toLowerCase()
      .includes(kw)
  const hits = scope.filter(found)
  const rows = hits.filter((f) => !tplFilter || (tplFilter === 'yes') === !!f.tpl)
  const usedTags = countTags(list).map(([t]) => t)
  const closeAdd = () => {
    setAddOpen(false)
    onAdded()
  }

  /** 這張表的版本變了：開著的表單設定換成最新的，自己改過的欄位會留著 */
  async function renew(no: string) {
    const next = await qc.fetchQuery({
      queryKey: ['listFormConfig'],
      queryFn: () => apiCall<FormConfigItem[]>('listFormConfig'),
      staleTime: 0,
    })
    const after = next.find((x) => x.no === no)
    if (after) setEditing((cur) => (cur?.no === no ? after : cur))
  }

  async function handleUploadTemplate(no: string, file: File): Promise<boolean> {
    if (file.size > 10 * 1024 * 1024) {
      toast.error(`${file.name} 超過 10 MB`)
      return false
    }
    const prevForm = list?.find((x) => String(x.no) === String(no))
    const hadSchema = !!prevForm?.hasSchema
    try {
      const b64 = await new Promise<string>((resolve) => {
        const fr = new FileReader()
        fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '')
        fr.readAsDataURL(file)
      })
      const sent = await apiCall<FormConfigItem[]>('uploadTemplate', {
        no,
        name: file.name,
        type: file.type,
        b64,
      })
      if (Array.isArray(sent)) {
        // 這份清單是 Google 端回的，還沒一鍵更新時沒有標籤：用原本的補上
        const nextList = sent.map((f) => (f.tags ? f : { ...f, tags: list?.find((x) => x.no === f.no)?.tags }))
        qc.setQueryData(['listFormConfig'], nextList)
        const after = nextList.find((x) => String(x.no) === String(no))
        setEditing((cur) => (cur && after && cur.no === after.no ? after : cur))
        if (!hadSchema && after?.hasSchema) {
          toast.success('範本已上傳，已自動對應填寫頁格式！')
        } else if (!hadSchema && after && !after.hasSchema) {
          toast.info('範本已上傳（未能自動辨識欄位，可點表單進入建構器建立）')
        } else {
          toast.success('範本已上傳')
        }
      } else {
        void qc.invalidateQueries({ queryKey: ['listFormConfig'] })
        toast.success('範本已上傳')
      }
      void qc.invalidateQueries({ queryKey: ['listForms'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
      return true
    } catch (e) {
      toast.error(formatError(e))
      return false
    }
  }

  return (
    <div>
      <div className="m-only">
        <FormsPhone
          hidden={wide && !printing}
          list={list}
          found={found}
          q={q}
          onQ={setQ}
          cov={cov}
          onCov={setCov}
          onOpen={setEditing}
        />
        <p className="note" style={{ marginTop: 16 }}>
          點一張表可以改負責人、排程、範本和填寫限制。要改填寫頁的欄位，請用電腦。
        </p>
      </div>

      <div className="w-only flex flex-col gap-4">
        <p className="note">
          「未對應」表示負責單位對不到任何同仁；點任一列可設定負責人、排程與填寫限制，或用電腦端「欄位建構器」視覺化設計填寫頁。
        </p>

        <div className="bar" style={{ margin: 0 }}>
          <Find value={q} label="搜尋表單、人員、項次" onChange={setQ} />
          <Pills
            label="範本篩選"
            value={tplFilter}
            options={[
              { v: '', t: '全部範本', n: hits.length },
              { v: 'yes', t: '已上傳', n: hits.filter((f) => f.tpl).length },
              { v: 'no', t: '未上傳', n: hits.filter((f) => !f.tpl).length },
            ]}
            onChange={setTplFilter}
          />
          <button type="button" className="btn big" aria-pressed={cov} onClick={() => setCov((v) => !v)}>
            {cov ? '隱藏凱琳表單' : '看凱琳的表單'}
          </button>
          <button type="button" className="btn go big" onClick={() => setAddOpen(true)}>
            <Ic n="plus" />
            新增項次
          </button>
        </div>

        {(wide || printing) && (
          <FormsTable
            rows={rows}
            all={printing}
            onOpen={setEditing}
            onBuild={setBuilderTarget}
            onUpload={handleUploadTemplate}
          />
        )}
      </div>

      {editing && (
        <EditFormConfigModal
          form={editing}
          canDelete={canDelete}
          dutyTitles={dutyTitles}
          staffList={staffList}
          usedTags={usedTags}
          onClose={() => setEditing(null)}
          onUpload={(file) => handleUploadTemplate(editing.no, file)}
          onStale={() => renew(editing.no)}
          onOpenRules={() => {
            const target = editing
            setRulesTarget(target)
          }}
          onOpenBuilder={() => {
            const target = editing
            setEditing(null)
            setBuilderTarget(target)
          }}
          onSaved={(next) => {
            qc.setQueryData(['listFormConfig'], next)
            ;['listDuties', 'listForms', 'openForm', 'overview', 'myTodo'].forEach(
              (k) => void qc.invalidateQueries({ queryKey: [k] }),
            )
            setEditing(null)
          }}
        />
      )}

      {rulesTarget && (
        <FieldRulesModal
          formNo={rulesTarget.no}
          formName={rulesTarget.name}
          onClose={() => setRulesTarget(null)}
          onSaved={() => {
            // 底下的表單設定還開著，接著存要用新的版本
            void renew(rulesTarget.no).catch(() => {})
            void qc.invalidateQueries({ queryKey: ['openForm'] })
          }}
        />
      )}

      {(addOpen || adding) && (
        <AddFormItemModal
          dutyTitles={dutyTitles}
          staffList={staffList}
          onClose={closeAdd}
          onSaved={(next) => {
            qc.setQueryData(['listFormConfig'], next)
            void qc.invalidateQueries({ queryKey: ['listDuties'] })
            void qc.invalidateQueries({ queryKey: ['listForms'] })
            closeAdd()
          }}
        />
      )}

      {builderTarget && (
        <FormBuilderModal
          formNo={builderTarget.no}
          formName={builderTarget.name}
          hasTpl={!!builderTarget.tpl}
          tags={list.find((f) => f.no === builderTarget.no)?.tags}
          usedTags={usedTags}
          staffList={staffList
            .filter((s) => s.on)
            .map((s) => ({ name: s.name, title: s.title || s.role || '' }))}
          today={today}
          onClose={() => setBuilderTarget(null)}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: ['listFormConfig'] })
            void qc.invalidateQueries({ queryKey: ['listForms'] })
            void qc.invalidateQueries({ queryKey: ['overview'] })
          }}
        />
      )}
    </div>
  )
}

/** 自訂排程「每 3 月」拆成［全部, 數字, 單位］ */
const ivOf = (f: FormConfigItem) => String(f.sched?.interval || '').match(/^(\d+)\s*(天|週|月|年)$/)

function EditFormConfigModal({
  form,
  canDelete,
  dutyTitles,
  staffList,
  usedTags,
  onClose,
  onUpload,
  onStale,
  onOpenRules,
  onOpenBuilder,
  onSaved,
}: {
  form: FormConfigItem
  canDelete: boolean
  dutyTitles: string[]
  staffList: StaffMember[]
  usedTags: string[]
  onClose: () => void
  onUpload: (file: File) => Promise<boolean>
  /** 別人先改過：把 form 換成最新的 */
  onStale: () => Promise<void>
  onOpenRules: () => void
  onOpenBuilder: () => void
  onSaved: (next: FormConfigItem[]) => void
}) {
  const sc = form.sched || {}
  const ivM = ivOf(form)
  const [item, setItem] = useState(form.item || '')
  const [cycle, setCycle] = useState((form.cycles || []).join('、'))
  const [ready, setReady] = useState(form.ready)
  const [had, setHad] = useState(form.hasSchema)
  const [sending, setSending] = useState(false)
  // 上傳範本會自動建立填寫頁；這時「開放填寫」要跟著後端，不然存檔會把它關掉
  if (form.hasSchema !== had) {
    setHad(form.hasSchema)
    setReady(form.ready)
  }
  const [respUnits, setRespUnits] = useState<string[]>(() => parseUnitList(form.resp || ''))
  const [fillPeople, setFillPeople] = useState<string[]>(() => splitToks(form.assign?.fill || ''))
  const [supUnits, setSupUnits] = useState<string[]>(() => parseUnitList(form.sup || ''))
  const [reviewPeople, setReviewPeople] = useState<string[]>(() =>
    splitToks(form.assign?.review || ''),
  )
  const [scStart, setScStart] = useState(sc.start || '')
  const [scN, setScN] = useState(ivM ? ivM[1] : '')
  const [scU, setScU] = useState(ivM ? ivM[2] : '月')
  const [scDom, setScDom] = useState(sc.dom || '')
  const [scMd, setScMd] = useState(sc.md || '')
  const [fmt, setFmt] = useState(form.fmt || 'PDF')
  const [tags, setTags] = useState(() => tagDraft(form.tags))
  /** 打開時的標籤：後端只套用這次加的和拿掉的 */
  const [tagsWas] = useState(form.tags)
  const [delConfirm, setDelConfirm] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useRebase(form, [
    [(f) => f.item || '', item, setItem],
    [(f) => (f.cycles || []).join('、'), cycle, setCycle],
    [(f) => f.ready, ready, setReady],
    [(f) => parseUnitList(f.resp || ''), respUnits, setRespUnits],
    [(f) => splitToks(f.assign?.fill || ''), fillPeople, setFillPeople],
    [(f) => parseUnitList(f.sup || ''), supUnits, setSupUnits],
    [(f) => splitToks(f.assign?.review || ''), reviewPeople, setReviewPeople],
    [(f) => f.sched?.start || '', scStart, setScStart],
    // 數字和單位是一組，不能一個用我的、一個用別人的
    [
      (f) => [ivOf(f)?.[1] || '', ivOf(f)?.[2] || '月'],
      [scN, scU],
      ([n, u]: [string, string]) => {
        setScN(n)
        setScU(u)
      },
    ],
    [(f) => f.sched?.dom || '', scDom, setScDom],
    [(f) => f.sched?.md || '', scMd, setScMd],
    [(f) => f.fmt || 'PDF', fmt, setFmt],
  ])

  const schedPreview = useMemo(() => {
    const parts: string[] = []
    const n = scN.trim()
    const dom = scDom.trim()
    const md = scMd.trim()
    const st = scStart.trim()
    if (n) parts.push(Number(n) === 1 ? `每${scU}` : `每 ${n} ${scU}`)
    else if (md) parts.push('每年')
    else if (dom) parts.push('每月')
    if (dom && (!n || scU === '月')) parts.push(`${dom} 號`)
    if (md && (!n || scU === '年')) parts.push(md)
    let txt = parts.join('，')
    if (st) txt += `${txt ? '（' : ''}${st} 起${txt ? '）' : ''}`
    return txt || form.schedText || '目前使用預設週期規則'
  }, [scN, scU, scDom, scMd, scStart, form.schedText])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const next = await apiCall<FormConfigItem[]>('saveFormConfig', {
        rev: form.rev,
        no: form.no,
        item: item.trim(),
        cycle: cycle.trim(),
        resp: respUnits.join('、'),
        sup: supUnits.join('、'),
        ready: form.hasSchema ? ready : null,
        fill: fillPeople.join('、'),
        review: reviewPeople.join('、'),
        fmt,
        ...(tagsWas && { tags: tagsIn(tags), tagsWas }),
        sched: {
          start: scStart.trim(),
          interval: scN.trim() ? `${scN.trim()}${scU}` : '',
          dom: scDom.trim(),
          md: scMd.trim(),
        },
      })
      toast.success('已儲存表單設定')
      onSaved(next)
    } catch (er) {
      if (errorCode(er) === 'conflict') {
        await onStale().catch(() => {})
        setErr('別人剛剛也改了這張表。你沒動的欄位已換成最新的，你改的還在，看過再按一次儲存。')
      } else setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!delConfirm) {
      setDelConfirm(true)
      return
    }
    setBusy(true)
    try {
      const next = await apiCall<FormConfigItem[]>('deleteFormItem', { no: form.no })
      toast.success('已刪除項次')
      onSaved(next)
    } catch (er) {
      setErr(formatError(er))
      setDelConfirm(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalShell title={form.name} wide onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[0.875rem] font-semibold">評鑑項次（組別）</span>
            <input
              value={item}
              onChange={(e) => setItem(e.target.value)}
              placeholder="例：A1"
              className="af-input"
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-[0.875rem] font-semibold">週期</span>
            <CycleSelectField value={cycle} onChange={setCycle} />
          </div>
        </div>

        {tagsWas && (
          <div className="flex flex-col gap-1">
            <span className="text-[0.875rem] font-semibold">標籤</span>
            <TagField value={tags} used={usedTags} onChange={setTags} />
          </div>
        )}

        {form.hasSchema && (
          <label className="flex cursor-pointer items-center gap-2 text-[1rem] font-semibold">
            <input
              type="checkbox"
              checked={ready}
              onChange={(e) => setReady(e.target.checked)}
              className="size-5 accent-[var(--accent)]"
            />
            開放填寫
          </label>
        )}

        <AssigneeUnitPicker
          label="填寫人（負責單位）"
          hint="有指定同仁時，只算指定的人"
          units={respUnits}
          people={fillPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setRespUnits}
          onChangePeople={setFillPeople}
        />

        <AssigneeUnitPicker
          label="審核人（督促協助單位）"
          hint="有指定同仁時，只算指定的人"
          isReview
          units={supUnits}
          people={reviewPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setSupUnits}
          onChangePeople={setReviewPeople}
        />

        <div className="mt-3">
          <b className="mb-2 block text-[0.9375rem]">自訂排程（留白＝沿用預設週期）</b>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">最初填寫日期</span>
              <DateTimePicker
                kind="date"
                value={scStart}
                onChange={setScStart}
                ariaLabel="最初填寫日期"
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">間隔</span>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={scN}
                  onChange={(e) => setScN(e.target.value)}
                  placeholder="例：2"
                  className="af-input"
                />
                <select value={scU} onChange={(e) => setScU(e.target.value)} className="af-select w-28">
                  {['天', '週', '月', '年'].map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">每月幾號（1–31）</span>
              <input
                type="number"
                min={1}
                max={31}
                value={scDom}
                onChange={(e) => setScDom(e.target.value)}
                placeholder="例：15"
                className="af-input"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">每年月日（月/日）</span>
              <input
                type="text"
                value={scMd}
                onChange={(e) => setScMd(e.target.value)}
                placeholder="例：3/31"
                className="af-input"
              />
            </label>
          </div>
          <p className="mt-2.5 mb-0 text-[0.875rem] text-[var(--mute)]">{schedPreview}</p>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <b className="block text-[0.9375rem]">範本</b>
            <span className="text-[0.9375rem] break-all text-[var(--mute)]">
              {form.tpl ? form.tplName || '已上傳' : '還沒上傳'}
            </span>
          </div>
          <label className="btn" aria-disabled={sending}>
            {sending ? '上傳中…' : form.tpl ? '重新上傳' : '上傳範本'}
            <input
              type="file"
              accept={TPL_ACCEPT}
              className="sr-only"
              disabled={sending}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                setSending(true)
                void onUpload(file).finally(() => setSending(false))
              }}
            />
          </label>
        </div>

        {!form.noExport && (
          <label className="flex flex-col gap-1">
            <span className="text-[0.9375rem] font-semibold">預設輸出格式</span>
            <select value={fmt} onChange={(e) => setFmt(e.target.value)} className="af-select">
              {['PDF', 'Word', '兩者'].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        )}

        {err && <p className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">{err}</p>}

        <Foot>
          {canDelete && (
            <button type="button" className="btn warn big" disabled={busy} onClick={() => void handleDelete()}>
              {delConfirm ? '再按一次刪除' : '刪除項次'}
            </button>
          )}
          {form.hasSchema && (
            <button type="button" className="btn big" onClick={onOpenRules}>
              填寫限制
            </button>
          )}
          <button type="button" className="btn big max-lg:hidden!" onClick={onOpenBuilder}>
            {form.hasSchema ? '編輯欄位' : '建立填寫頁'}
          </button>
          <button type="button" className="btn big" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn go big" disabled={busy || sending}>
            {busy ? '儲存中…' : '儲存'}
          </button>
        </Foot>
      </form>
    </ModalShell>
  )
}

/** 表單「填寫限制」規則彈窗（getFieldRules + saveFieldRules） */
type RulesDraft = Record<
  string,
  {
    req: boolean
    min: string
    max: string
    int: boolean
    maxLen: string
    digits: boolean
    fmt: string
    pat: string
    pm: string
    mnMode: string
    mnDate: string
    mxMode: string
    mxDate: string
  }
>

const draftOf = (res: FieldRulesPayload) => {
  const init: RulesDraft = {}
  res.fields.forEach((f) => {
    const r = f.rules || {}
    const pre = r.pattern
      ? Object.keys(RULE_PAT).find((k) => RULE_PAT[k][0] === r.pattern) || 'custom'
      : ''
    const minStr = r.min != null ? String(r.min) : ''
    const maxStr = r.max != null ? String(r.max) : ''
    init[f.k] = {
      req: !!r.req,
      min: minStr,
      max: maxStr,
      int: !!r.int,
      maxLen: r.maxLen != null ? String(r.maxLen) : '',
      digits: !!r.digits,
      fmt: pre,
      pat: pre === 'custom' ? r.pattern || '' : '',
      pm: pre === 'custom' ? r.patternMsg || '' : '',
      mnMode: minStr === 'today' ? 'today' : minStr ? 'date' : '',
      mnDate: minStr && minStr !== 'today' ? minStr : '',
      mxMode: maxStr === 'today' ? 'today' : maxStr ? 'date' : '',
      mxDate: maxStr && maxStr !== 'today' ? maxStr : '',
    }
  })
  return init
}

/** 合併時這幾格要一起看：日期的方式和日期、格式和它的樣式與提示（有 v 的物件 merge 不會拆開） */
const pack = (d: RulesDraft) =>
  Object.fromEntries(
    Object.entries(d).map(([k, { mnMode, mnDate, mxMode, mxDate, fmt, pat, pm, ...rest }]) => [
      k,
      { ...rest, mn: { v: { mnMode, mnDate } }, mx: { v: { mxMode, mxDate } }, ft: { v: { fmt, pat, pm } } },
    ]),
  )
const unpack = (d: ReturnType<typeof pack>): RulesDraft =>
  Object.fromEntries(
    Object.entries(d).map(([k, { mn, mx, ft, ...rest }]) => [k, { ...rest, ...mn.v, ...mx.v, ...ft.v }]),
  )

function FieldRulesModal({
  formNo,
  formName,
  onClose,
  onSaved,
}: {
  formNo: string
  formName: string
  onClose: () => void
  onSaved: () => void
}) {
  const [data, setData] = useState<FieldRulesPayload | null>(null)
  const [draft, setDraft] = useState<RulesDraft>({})
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    apiCall<FieldRulesPayload>('getFieldRules', formNo)
      .then((res) => {
        if (!alive) return
        setData(res)
        setDraft(draftOf(res))
      })
      .catch((e) => {
        if (alive) setErr(formatError(e))
      })
    return () => {
      alive = false
    }
  }, [formNo])

  const patchField = (k: string, p: Partial<(typeof draft)[string]>) => {
    setDraft((prev) => ({ ...prev, [k]: { ...prev[k], ...p } }))
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!data) return
    setSaving(true)
    setErr('')
    const rules: Record<string, FieldRuleItem['rules']> = {}
    data.fields.forEach((f) => {
      const d = draft[f.k]
      if (!d) return
      const r: FieldRuleItem['rules'] = { req: d.req }
      if (f.type === 'number') {
        if (d.min.trim()) r.min = d.min.trim()
        if (d.max.trim()) r.max = d.max.trim()
        r.int = d.int
      } else if (f.type === 'date') {
        r.min = d.mnMode === 'today' ? 'today' : d.mnMode === 'date' ? d.mnDate.trim() : ''
        r.max = d.mxMode === 'today' ? 'today' : d.mxMode === 'date' ? d.mxDate.trim() : ''
      } else {
        if (d.maxLen.trim()) r.maxLen = d.maxLen.trim()
        if (f.type === 'text') {
          r.digits = d.digits
          if (d.fmt === 'custom') {
            r.pattern = d.pat.trim()
            r.patternMsg = d.pm.trim()
          } else if (RULE_PAT[d.fmt]) {
            r.pattern = RULE_PAT[d.fmt][0]
            r.patternMsg = RULE_PAT[d.fmt][1]
          }
        }
      }
      rules[f.k] = r
    })
    try {
      await apiCall('saveFieldRules', { no: formNo, rev: data.rev, rules })
      toast.success('已儲存填寫限制')
      onSaved()
      onClose()
    } catch (er) {
      if (errorCode(er) === 'conflict') {
        const now = await apiCall<FieldRulesPayload>('getFieldRules', formNo).catch(() => null)
        if (now) {
          setData(now)
          setDraft(unpack(merge(pack(draftOf(data)), pack(draft), pack(draftOf(now)))))
        }
        setErr('別人剛剛也改了這張表。你沒動的已換成最新的，你改的還在，看過再按一次儲存。')
      } else setErr(formatError(er))
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalShell title={`填寫限制：${data?.name || formName}`} wide onClose={onClose}>
      <p className="mt-0 mb-4 text-[0.875rem] text-[var(--mute)]">
        設定之後，填寫時會即時提示，送審時會擋下。沒設定的欄位就不限制。
      </p>

      {!data && !err ? (
        <PageSkeleton />
      ) : (
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          {data && data.fields.length === 0 && (
            <p className="m-0 text-[0.875rem] text-[var(--mute)]">
              這張表沒有可以設定限制的欄位（數字、文字、多行文字、日期）。
            </p>
          )}
          {data?.fields.map((f) => {
            const d = draft[f.k]
            if (!d) return null
            return (
              <div
                key={f.k}
                className="mt-3 flex flex-col gap-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <b className="text-[0.9375rem] text-[var(--ink)]">{f.label}</b>
                    <span className="ml-2 text-[0.875rem] text-[var(--mute)]">{f.section}</span>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[0.875rem] font-semibold">
                    <input
                      type="checkbox"
                      checked={d.req}
                      onChange={(e) => patchField(f.k, { req: e.target.checked })}
                      className="size-4 accent-[var(--accent)]"
                    />
                    必填
                  </label>
                </div>

                {f.type === 'number' && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="flex flex-col gap-1">
                        <span className="text-[0.875rem] text-[var(--mute)]">最小值</span>
                        <input
                          inputMode="decimal"
                          value={d.min}
                          onChange={(e) => patchField(f.k, { min: e.target.value })}
                          className="af-input min-h-[2.5rem] text-[0.875rem]"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[0.875rem] text-[var(--mute)]">最大值</span>
                        <input
                          inputMode="decimal"
                          value={d.max}
                          onChange={(e) => patchField(f.k, { max: e.target.value })}
                          className="af-input min-h-[2.5rem] text-[0.875rem]"
                        />
                      </label>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-[0.875rem]">
                      <input
                        type="checkbox"
                        checked={d.int}
                        onChange={(e) => patchField(f.k, { int: e.target.checked })}
                        className="size-4 accent-[var(--accent)]"
                      />
                      只能填整數
                    </label>
                  </>
                )}

                {f.type === 'date' && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.875rem] text-[var(--mute)]">最早可選</span>
                      <select
                        value={d.mnMode}
                        onChange={(e) => patchField(f.k, { mnMode: e.target.value })}
                        className="af-select min-h-[2.5rem] text-[0.875rem]"
                      >
                        <option value="">不限</option>
                        <option value="today">今天</option>
                        <option value="date">指定日期</option>
                      </select>
                      {d.mnMode === 'date' && (
                        <DateTimePicker
                          kind="date"
                          value={d.mnDate}
                          onChange={(v) => patchField(f.k, { mnDate: v })}
                          ariaLabel="最早指定日期"
                        />
                      )}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.875rem] text-[var(--mute)]">最晚可選</span>
                      <select
                        value={d.mxMode}
                        onChange={(e) => patchField(f.k, { mxMode: e.target.value })}
                        className="af-select min-h-[2.5rem] text-[0.875rem]"
                      >
                        <option value="">不限</option>
                        <option value="today">今天</option>
                        <option value="date">指定日期</option>
                      </select>
                      {d.mxMode === 'date' && (
                        <DateTimePicker
                          kind="date"
                          value={d.mxDate}
                          onChange={(v) => patchField(f.k, { mxDate: v })}
                          ariaLabel="最晚指定日期"
                        />
                      )}
                    </div>
                  </div>
                )}

                {f.type === 'textarea' && (
                  <label className="flex flex-col gap-1">
                    <span className="text-[0.875rem] text-[var(--mute)]">最多字數</span>
                    <input
                      inputMode="numeric"
                      value={d.maxLen}
                      onChange={(e) => patchField(f.k, { maxLen: e.target.value })}
                      className="af-input min-h-[2.5rem] text-[0.875rem]"
                    />
                  </label>
                )}

                {f.type === 'text' && (
                  <>
                    <label className="flex cursor-pointer items-center gap-2 text-[0.875rem]">
                      <input
                        type="checkbox"
                        checked={d.digits}
                        onChange={(e) => patchField(f.k, { digits: e.target.checked })}
                        className="size-4 accent-[var(--accent)]"
                      />
                      只能填數字
                    </label>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[0.875rem] text-[var(--mute)]">格式</span>
                        <select
                          value={d.fmt}
                          onChange={(e) => patchField(f.k, { fmt: e.target.value })}
                          className="af-select min-h-[2.5rem] text-[0.875rem]"
                        >
                          {RULE_FMT.map(([val, lab]) => (
                            <option key={val} value={val}>
                              {lab}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[0.875rem] text-[var(--mute)]">最多字數</span>
                        <input
                          inputMode="numeric"
                          value={d.maxLen}
                          onChange={(e) => patchField(f.k, { maxLen: e.target.value })}
                          className="af-input min-h-[2.5rem] text-[0.875rem]"
                        />
                      </label>
                    </div>
                    {d.fmt === 'custom' && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <label className="flex flex-col gap-1">
                          <span className="text-[0.875rem] text-[var(--mute)]">自訂正規表示式</span>
                          <input
                            value={d.pat}
                            placeholder="例：^[A-Z]\d{3}$"
                            onChange={(e) => patchField(f.k, { pat: e.target.value })}
                            className="af-input min-h-[2.5rem] font-mono text-[0.875rem]"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[0.875rem] text-[var(--mute)]">格式錯誤提示</span>
                          <input
                            value={d.pm}
                            onChange={(e) => patchField(f.k, { pm: e.target.value })}
                            className="af-input min-h-[2.5rem] text-[0.875rem]"
                          />
                        </label>
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}

          {err && <p className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">{err}</p>}

          <Foot>
            <button type="button" className="btn big" onClick={onClose}>
              取消
            </button>
            {data && data.fields.length > 0 && (
              <button type="submit" className="btn go big" disabled={saving}>
                {saving ? '儲存中…' : '儲存限制'}
              </button>
            )}
          </Foot>
        </form>
      )}
    </ModalShell>
  )
}

function AddFormItemModal({
  dutyTitles,
  staffList,
  onClose,
  onSaved,
}: {
  dutyTitles: string[]
  staffList: StaffMember[]
  onClose: () => void
  onSaved: (next: FormConfigItem[]) => void
}) {
  const [item, setItem] = useState('')
  const [name, setName] = useState('')
  const [cycle, setCycle] = useState('每月')
  const [respUnits, setRespUnits] = useState<string[]>([])
  const [fillPeople, setFillPeople] = useState<string[]>([])
  const [supUnits, setSupUnits] = useState<string[]>([])
  const [reviewPeople, setReviewPeople] = useState<string[]>([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const next = await apiCall<FormConfigItem[]>('addFormItem', {
        item: item.trim(),
        name: name.trim(),
        cycle: cycle.trim(),
        resp: respUnits.join('、'),
        sup: supUnits.join('、'),
        fill: fillPeople.join('、'),
        review: reviewPeople.join('、'),
      })
      toast.success('已新增表單項次')
      onSaved(next)
    } catch (er) {
      setErr(formatError(er))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalShell title="新增項次" wide onClose={onClose}>
      <p className="mt-0 mb-4 text-[0.875rem] text-[var(--mute)]">
        新增後會出現在表單列表，接著即可上傳範本或在電腦上開啟「編輯欄位」建立填寫頁。
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[0.9375rem] font-semibold">評鑑項次（選填）</span>
            <input
              value={item}
              onChange={(e) => setItem(e.target.value)}
              placeholder="例：A7"
              className="af-input"
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-[0.9375rem] font-semibold">週期</span>
            <CycleSelectField value={cycle} onChange={setCycle} />
          </div>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[0.9375rem] font-semibold">表單名稱（必填）</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} className="af-input" />
        </label>

        <AssigneeUnitPicker
          label="填寫人（負責單位）"
          hint="有指定同仁時，只算指定的人"
          units={respUnits}
          people={fillPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setRespUnits}
          onChangePeople={setFillPeople}
        />

        <AssigneeUnitPicker
          label="審核人（督促協助單位）"
          hint="有指定同仁時，只算指定的人"
          isReview
          units={supUnits}
          people={reviewPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setSupUnits}
          onChangePeople={setReviewPeople}
        />

        {err && <p className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">{err}</p>}
        <Foot>
          <button type="button" className="btn big" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn go big" disabled={busy}>
            {busy ? '新增中…' : '新增'}
          </button>
        </Foot>
      </form>
    </ModalShell>
  )
}
