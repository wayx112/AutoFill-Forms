import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, LayoutGrid, Plus, Save, Search, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { apiCall, formatError } from '@/api/client'
import type { DutiesPageData, FormConfigItem, StaffMember, StaffPageData } from '@/api/types'
import {
  AdaptiveInput,
  ModalShell,
  PageSkeleton,
  SegmentedTabs,
  StatusPill,
} from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn, TplUploadBtn } from '@/components/ui/ActionPill'
import { toast } from '@/components/ui/toast'
import { FormBuilderModal } from './FormBuilderModal'

const TPL_ACCEPT = '.doc,.docx,.odt,.xls,.xlsx,.pdf,.png,.jpg,.jpeg'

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
    .replace(/NO-\d+/gi, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .trim()
  if (!t || /^(總表未列|簽到對象|無|-|—)$/.test(t)) return ''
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

function resolveStaffFor(units: string[], people: string[], staffList: StaffMember[]): string[] {
  const names: string[] = []
  const onStaff = staffList.filter((a) => a.on)
  if (people.length) {
    people.forEach((p) => {
      const hit = onStaff.find((a) => a.id === p || a.name === p)
      const label = hit ? hit.name : p
      if (label && !names.includes(label)) names.push(label)
    })
  }
  if (units.length) {
    onStaff.forEach((a) => {
      const ts = parseUnitList(a.titles || '')
      if (units.some((u) => ts.includes(u)) && !names.includes(a.name)) {
        names.push(a.name)
      }
    })
  }
  return names
}

/** 合併式「負責單位 + 指定同仁」挑選器（與職務負責人完全同步） */
function AssigneeUnitPicker({
  label,
  hint,
  units,
  people,
  dutyTitles,
  staffList,
  onChangeUnits,
  onChangePeople,
}: {
  label: string
  hint: string
  units: string[]
  people: string[]
  dutyTitles: string[]
  staffList: StaffMember[]
  onChangeUnits: (next: string[]) => void
  onChangePeople: (next: string[]) => void
}) {
  const onStaff = useMemo(() => staffList.filter((a) => a.on), [staffList])
  const staffLabel = (tok: string) => {
    const hit = onStaff.find((a) => a.id === tok || a.name === tok)
    return hit ? hit.name : tok
  }
  const previewNames = useMemo(
    () => resolveStaffFor(units, people, staffList),
    [units, people, staffList],
  )

  const handleSelect = (val: string) => {
    if (!val) return
    if (val.startsWith('u:')) {
      const u = val.slice(2)
      if (u && !units.includes(u)) onChangeUnits([...units, u])
    } else if (val.startsWith('p:')) {
      const p = val.slice(2)
      if (p && !people.includes(p)) onChangePeople([...people, p])
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--bg)]/55 p-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <span className="text-[15px] font-semibold text-[var(--ink)]">{label}</span>
        <span className="text-[12px] text-[var(--mute)]">{hint}</span>
      </div>

      {/* 已選標籤（單位 + 個別同仁） */}
      <div className="flex min-h-[34px] flex-wrap items-center gap-1.5">
        {units.map((u) => (
          <span
            key={`u-${u}`}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--lime)] px-2.5 py-1 text-[13px] font-semibold text-[var(--accent)]"
          >
            單位：{u}
            <button
              type="button"
              aria-label={`移除單位 ${u}`}
              onClick={() => onChangeUnits(units.filter((x) => x !== u))}
              className="grid size-4 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-current hover:bg-black/10"
            >
              ×
            </button>
          </span>
        ))}
        {people.map((p) => (
          <span
            key={`p-${p}`}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--okbg)] px-2.5 py-1 text-[13px] font-semibold text-[var(--ok)]"
          >
            指定：{staffLabel(p)}
            <button
              type="button"
              aria-label={`移除指定同仁 ${staffLabel(p)}`}
              onClick={() => onChangePeople(people.filter((x) => x !== p))}
              className="grid size-4 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-current hover:bg-black/10"
            >
              ×
            </button>
          </span>
        ))}
        {units.length === 0 && people.length === 0 && (
          <span className="text-[13px] text-[var(--mute)]">尚未選擇單位或指定同仁</span>
        )}
      </div>

      <select
        value=""
        aria-label={`加入${label}`}
        onChange={(e) => handleSelect(e.target.value)}
        className="af-select min-h-[42px] text-[14px]"
      >
        <option value="">＋ 加入單位或指定同仁…</option>
        <optgroup label="職務單位（與職務負責人同步）">
          {dutyTitles.map((t) => (
            <option key={`u:${t}`} value={`u:${t}`}>
              單位：{t}
            </option>
          ))}
        </optgroup>
        <optgroup label="指定個別同仁">
          {onStaff.map((a) => (
            <option key={`p:${a.row}`} value={`p:${a.id || a.name}`}>
              同仁：{a.name}（{a.campus || '未設院區'}）
            </option>
          ))}
        </optgroup>
      </select>

      <div className="text-[13px] text-[var(--mute)]">
        實際名單：
        {previewNames.length ? (
          <span className="font-semibold text-[var(--ink)]">{previewNames.join('、')}</span>
        ) : (
          <span className="text-[var(--coral)]">尚未對應到任何在職同仁</span>
        )}
      </div>
    </div>
  )
}

export function AdminFormsTab({ today }: { today: string }) {
  const qc = useQueryClient()
  const [cov, setCov] = useState(false)
  const [q, setQ] = useState('')
  const [tplFilter, setTplFilter] = useState('')
  const [editing, setEditing] = useState<FormConfigItem | null>(null)
  const [builderTarget, setBuilderTarget] = useState<FormConfigItem | null>(null)
  const [addOpen, setAddOpen] = useState(false)

  const { data: list, isLoading } = useQuery({
    queryKey: ['listFormConfig'],
    queryFn: () => apiCall<FormConfigItem[]>('listFormConfig'),
  })

  const staffQuery = useQuery({
    queryKey: ['listStaffPage'],
    queryFn: () => apiCall<StaffPageData>('listStaffPage'),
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
    ;(staffQuery.data?.list || [])
      .filter((a) => a.on)
      .forEach((a) => {
        parseUnitList(a.titles || '').forEach((t) => {
          if (!out.includes(t)) out.push(t)
        })
      })
    return out
  }, [dutiesQuery.data, staffQuery.data])

  if (isLoading || !list) return <PageSkeleton />

  const scope = list.filter((f) => (cov ? !f.sys : f.sys))
  const kw = q.trim().toLowerCase()
  const rows = scope.filter(
    (f) =>
      (!kw ||
        [f.no, f.item, f.name, f.cycles.join(' '), f.assignees.join(' '), f.reviewers.join(' ')]
          .join(' ')
          .toLowerCase()
          .includes(kw)) &&
      (!tplFilter || (tplFilter === 'yes') === !!f.tpl),
  )
  const upCount = scope.filter((f) => f.tpl).length

  async function handleUploadTemplate(no: string, file: File): Promise<boolean> {
    if (file.size > 10 * 1024 * 1024) {
      toast.error(`${file.name} 超過 10 MB`)
      return false
    }
    try {
      const b64 = await new Promise<string>((resolve) => {
        const fr = new FileReader()
        fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '')
        fr.readAsDataURL(file)
      })
      const res = await apiCall<FormConfigItem[] | { list?: FormConfigItem[]; parsedCount?: number }>(
        'uploadTemplate',
        {
          no,
          name: file.name,
          type: file.type,
          b64,
        },
      )
      const nextList = Array.isArray(res) ? res : res?.list
      if (Array.isArray(nextList)) {
        qc.setQueryData(['listFormConfig'], nextList)
      } else {
        void qc.invalidateQueries({ queryKey: ['listFormConfig'] })
      }
      void qc.invalidateQueries({ queryKey: ['listForms'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
      const parsedCount = !Array.isArray(res) ? res?.parsedCount : undefined
      toast.success(
        parsedCount ? `範本已上傳並自動解析 ${parsedCount} 個欄位` : '範本已上傳並自動更新',
      )
      return true
    } catch (e) {
      toast.error(formatError(e))
      return false
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-[15px] text-[var(--mute)]">
        「未對應」表示負責單位對不到任何同仁；點任一列可設定負責人與排程，或用電腦端「欄位建構器」視覺化設計填寫頁。
      </p>

      <div className="flex flex-wrap items-center gap-2.5">
        <ActionPill>
          <ActionPillBtn
            variant="primary"
            defaultOpen
            icon={<Plus className="size-4" />}
            label="新增項次"
            onClick={() => setAddOpen(true)}
          />
          <ActionPillBtn
            pressed={cov}
            icon={<Eye className="size-4" />}
            label={cov ? '隱藏凱琳表單' : '看凱琳的表單'}
            onClick={() => setCov((v) => !v)}
          />
        </ActionPill>

        <AdaptiveInput
          size="md"
          className="w-full sm:w-64"
          start={<Search className="size-4 opacity-60" />}
          placeholder="搜尋表單、人員、項次"
          value={q}
          onValueChange={setQ}
          clearLabel="清除搜尋"
        />

        <SegmentedTabs
          ariaLabel="範本篩選"
          size="sm"
          value={tplFilter || 'all'}
          onChange={(v) => setTplFilter(v === 'all' ? '' : v)}
          options={[
            { value: 'all', label: '全部範本' },
            { value: 'yes', label: '已上傳' },
            { value: 'no', label: '未上傳' },
          ]}
        />

        <span className="ml-auto text-[14px] text-[var(--mute)]">
          範本已上傳 {upCount} ／ 共 {scope.length} 張
        </span>
      </div>

      <div className="overflow-x-auto rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-sm">
        <table className="w-full border-collapse text-left text-[15px]">
          <thead>
            <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[14px] text-[var(--mute)]">
              <th className="px-4 py-3">表單</th>
              <th className="px-4 py-3">週期</th>
              <th className="px-4 py-3">填寫頁</th>
              <th className="px-4 py-3">填寫人</th>
              <th className="px-4 py-3">審核人</th>
              <th className="px-4 py-3 text-right">範本 / 工具</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {rows.map((f) => (
              <tr
                key={f.no}
                onClick={() => setEditing(f)}
                className="cursor-pointer transition hover:bg-[var(--soft)]/60"
              >
                <td className="px-4 py-3.5">
                  <div className="flex items-baseline gap-2">
                    <span className="shrink-0 text-[13px] tabular-nums text-[var(--mute)]">
                      {f.item ? `${f.item}・${f.no}` : f.no}
                    </span>
                    <span className="font-semibold text-[var(--ink)]">{f.name}</span>
                  </div>
                </td>
                <td className="px-4 py-3.5 whitespace-nowrap text-[var(--mute)]">
                  <div>{f.cycles.join('、') || '—'}</div>
                  {f.schedText && <div className="text-[12px]">{f.schedText}</div>}
                </td>
                <td className="px-4 py-3.5 whitespace-nowrap">
                  <StatusPill
                    status={f.hasSchema ? (f.ready ? '啟用' : '停用') : '尚未建立'}
                  />
                </td>
                <td className="px-4 py-3.5">
                  {f.assignees.length ? (
                    <span>
                      {f.assignees.join('、')}
                      {f.assign?.fill && (
                        <span className="ml-1 text-[12px] text-[var(--mute)]">（指定）</span>
                      )}
                    </span>
                  ) : (
                    <StatusPill status="未對應" />
                  )}
                </td>
                <td className="px-4 py-3.5">{f.reviewers.join('、') || '—'}</td>
                <td
                  className="px-4 py-3.5 text-right whitespace-nowrap"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="inline-flex items-center gap-2">
                    <StatusPill status={f.tpl ? '✓ 已上傳' : '未上傳'} />
                    <ActionPill sm autoFold>
                      <TplUploadBtn
                        hasTpl={!!f.tpl}
                        tplHint={f.tpl ? `重新上傳範本（${f.tplName || '已上傳'}）` : '上傳範本'}
                        formName={f.name}
                        accept={TPL_ACCEPT}
                        onUpload={(file) => handleUploadTemplate(f.no, file)}
                      />
                      <ActionPillBtn
                        className="hidden lg:inline-flex"
                        icon={<LayoutGrid className="size-4" />}
                        label="編輯欄位"
                        onClick={() => setBuilderTarget(f)}
                      />
                      <ActionPillBtn
                        icon={<SlidersHorizontal className="size-4" />}
                        label="設定"
                        onClick={() => setEditing(f)}
                      />
                    </ActionPill>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <EditFormConfigModal
          form={editing}
          dutyTitles={dutyTitles}
          staffList={staffQuery.data?.list || []}
          onClose={() => setEditing(null)}
          onOpenBuilder={() => {
            const target = editing
            setEditing(null)
            setBuilderTarget(target)
          }}
          onSaved={(next) => {
            qc.setQueryData(['listFormConfig'], next)
            void qc.invalidateQueries({ queryKey: ['listDuties'] })
            void qc.invalidateQueries({ queryKey: ['listForms'] })
            setEditing(null)
          }}
        />
      )}

      {addOpen && (
        <AddFormItemModal
          dutyTitles={dutyTitles}
          staffList={staffQuery.data?.list || []}
          onClose={() => setAddOpen(false)}
          onSaved={(next) => {
            qc.setQueryData(['listFormConfig'], next)
            void qc.invalidateQueries({ queryKey: ['listDuties'] })
            void qc.invalidateQueries({ queryKey: ['listForms'] })
            setAddOpen(false)
          }}
        />
      )}

      {builderTarget && (
        <FormBuilderModal
          formNo={builderTarget.no}
          formName={builderTarget.name}
          hasTpl={!!builderTarget.tpl}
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

function EditFormConfigModal({
  form,
  dutyTitles,
  staffList,
  onClose,
  onOpenBuilder,
  onSaved,
}: {
  form: FormConfigItem
  dutyTitles: string[]
  staffList: StaffMember[]
  onClose: () => void
  onOpenBuilder: () => void
  onSaved: (next: FormConfigItem[]) => void
}) {
  const sc = form.sched || {}
  const ivM = String(sc.interval || '').match(/^(\d+)\s*(天|週|月|年)$/)
  const [item, setItem] = useState(form.item || '')
  const [cycle, setCycle] = useState((form.cycles || []).join('、'))
  const [ready, setReady] = useState(form.ready)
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
  const [delConfirm, setDelConfirm] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const next = await apiCall<FormConfigItem[]>('saveFormConfig', {
        no: form.no,
        item: item.trim(),
        cycle: cycle.trim(),
        resp: respUnits.join('、'),
        sup: supUnits.join('、'),
        ready: form.hasSchema ? ready : null,
        fill: fillPeople.join('、'),
        review: reviewPeople.join('、'),
        fmt,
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
      setErr(formatError(er))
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
            <span className="text-[14px] font-semibold">評鑑項次</span>
            <input
              value={item}
              onChange={(e) => setItem(e.target.value)}
              placeholder="例：A1"
              className="af-input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[14px] font-semibold">週期</span>
            <input
              value={cycle}
              onChange={(e) => setCycle(e.target.value)}
              placeholder="例：每月、每年、發生時"
              className="af-input"
            />
          </label>
        </div>

        {form.hasSchema && (
          <label className="flex cursor-pointer items-center gap-2 text-[16px] font-semibold">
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
          hint="單位與指定同仁合併生效"
          units={respUnits}
          people={fillPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setRespUnits}
          onChangePeople={setFillPeople}
        />

        <AssigneeUnitPicker
          label="審核人（督促協助單位）"
          hint="單位與指定同仁合併生效"
          units={supUnits}
          people={reviewPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setSupUnits}
          onChangePeople={setReviewPeople}
        />

        <div className="rounded-2xl border border-dashed border-[var(--line)] p-4">
          <b className="mb-2 block text-[15px]">自訂排程（留白＝沿用預設週期）</b>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[13px] font-semibold text-[var(--mute)]">最初填寫日期</span>
              <input
                type="date"
                value={scStart}
                onChange={(e) => setScStart(e.target.value)}
                className="af-input"
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-[13px] font-semibold text-[var(--mute)]">間隔</span>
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
              <span className="text-[13px] font-semibold text-[var(--mute)]">每月幾號（1–31）</span>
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
              <span className="text-[13px] font-semibold text-[var(--mute)]">每年月日（月/日）</span>
              <input
                type="text"
                value={scMd}
                onChange={(e) => setScMd(e.target.value)}
                placeholder="例：3/31"
                className="af-input"
              />
            </label>
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold">預設輸出格式</span>
          <select value={fmt} onChange={(e) => setFmt(e.target.value)} className="af-select">
            {['PDF', 'Word', '兩者'].map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>

        {err && <p className="m-0 text-[15px] font-semibold text-[var(--coral)]">{err}</p>}

        <div className="mt-2 flex flex-wrap items-center justify-end border-t border-[var(--line)] pt-4">
          <ActionPill>
            <ActionPillBtn
              variant="danger"
              disabled={busy}
              icon={<Trash2 className="size-4" />}
              label={delConfirm ? '再按一次確定刪除' : '刪除項次'}
              onClick={() => void handleDelete()}
            />
            <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={onClose} />
            <ActionPillBtn
              className="hidden lg:inline-flex"
              icon={<LayoutGrid className="size-4" />}
              label={form.hasSchema ? '編輯欄位' : '建立填寫頁'}
              onClick={onOpenBuilder}
            />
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
      <p className="mt-0 text-[14px] text-[var(--mute)]">
        新增後會出現在表單列表，接著即可上傳範本或在電腦上開啟「編輯欄位」建立填寫頁。
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">項次代碼（選填，例如 A7）</span>
            <input
              value={item}
              onChange={(e) => setItem(e.target.value)}
              placeholder="例：A7"
              className="af-input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">週期</span>
            <input
              value={cycle}
              onChange={(e) => setCycle(e.target.value)}
              placeholder="例：每月、每年、發生時"
              className="af-input"
            />
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold">表單名稱（必填）</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} className="af-input" />
        </label>

        <AssigneeUnitPicker
          label="填寫人（負責單位）"
          hint="單位與指定同仁合併生效"
          units={respUnits}
          people={fillPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setRespUnits}
          onChangePeople={setFillPeople}
        />

        <AssigneeUnitPicker
          label="審核人（督促協助單位）"
          hint="單位與指定同仁合併生效"
          units={supUnits}
          people={reviewPeople}
          dutyTitles={dutyTitles}
          staffList={staffList}
          onChangeUnits={setSupUnits}
          onChangePeople={setReviewPeople}
        />

        {err && <p className="m-0 text-[15px] font-semibold text-[var(--coral)]">{err}</p>}
        <div className="mt-2 flex justify-end border-t border-[var(--line)] pt-4">
          <ActionPill>
            <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={onClose} />
            <ActionPillBtn
              type="submit"
              variant="primary"
              defaultOpen
              disabled={busy}
              icon={<Plus className="size-4" />}
              label={busy ? '新增中…' : '新增'}
            />
          </ActionPill>
        </div>
      </form>
    </ModalShell>
  )
}
