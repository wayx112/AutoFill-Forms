import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  Code2,
  Copy,
  FileCode2,
  Monitor,
  Plus,
  Save,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { apiCall, errorCode, formatError } from '@/api/client'
import type { FormSchemaPayload } from '@/api/types'
import {
  extractPlaceholders,
  FIELD_TYPE_LABELS,
  FIELD_TYPES,
  FormSchemaZ,
  schemaErrorText,
  nextFieldNumber,
  type FieldDef,
  type FieldType,
  type FormSchema,
  type RecordData,
} from '@/schemas/formSchema'
import { ActionBtn, PageSkeleton, useBodyScrollLock } from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { Ask, Ic } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { TagSheet } from '@/features/forms/Tags'
import { same } from '@/lib/merge'
import { DynamicFormRenderer } from '@/features/record/DynamicFormRenderer'

interface FormBuilderModalProps {
  formNo: string
  formName: string
  hasTpl?: boolean
  /** 沒給＝後端還是舊版，先不給寫 */
  tags?: string[]
  usedTags: string[]
  staffList?: { name: string; title: string }[]
  today: string
  onClose: () => void
  onSaved: () => void
}

function makeDefaultField(type: FieldType, k: string): FieldDef {
  const base: FieldDef = { k, label: FIELD_TYPE_LABELS[type], type }
  if (type === 'radio' || type === 'checks' || type === 'select') {
    return { ...base, options: ['選項一', '選項二'] }
  }
  if (type === 'checklist') {
    return {
      ...base,
      options: ['正常', '異常'],
      noteOn: '異常',
      req: true,
      items: [
        { k: 'c1', g: '檢查分組', label: '檢查項目一' },
        { k: 'c2', g: '檢查分組', label: '檢查項目二' },
      ],
    }
  }
  if (type === 'table') {
    return {
      ...base,
      add: true,
      wide: true,
      cols: [
        { k: 'col1', label: '項目', type: 'text' },
        { k: 'col2', label: '結果', type: 'select', options: ['✓', '✕'] },
      ],
    }
  }
  if (type === 'note') {
    return { ...base, label: '填寫說明', text: '請依實際巡檢結果填寫。', wide: true }
  }
  if (type === 'date') {
    return { ...base, label: '日期', auto: 'today' }
  }
  return base
}

export function FormBuilderModal({
  formNo,
  formName,
  hasTpl = false,
  tags,
  usedTags,
  staffList,
  today,
  onClose,
  onSaved,
}: FormBuilderModalProps) {
  const [payload, setPayload] = useState<FormSchemaPayload | null>(null)
  const [schema, setSchema] = useState<FormSchema>({
    sections: [{ title: '基本資料', fields: [] }],
  })
  const [enableReady, setEnableReady] = useState(true)
  const [selSec, setSelSec] = useState(0)
  const [selField, setSelField] = useState<number | null>(0)
  const [rightTab, setRightTab] = useState<'props' | 'tokens' | 'json'>('props')
  const [canvasMode, setCanvasMode] = useState<'desktop' | 'mobile'>('desktop')
  const [zoom, setZoom] = useState<60 | 75 | 85 | 100>(85)
  const [previewData, setPreviewData] = useState<RecordData>({})
  const [jsonDraft, setJsonDraft] = useState('')
  const [bulkChecklistText, setBulkChecklistText] = useState('')
  const [saving, setSaving] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [parseDone, setParseDone] = useState(0)
  const [err, setErr] = useState('')
  /** 存檔時發現別人也改了欄位：對方最新的那一份 */
  const [clash, setClash] = useState<FormSchemaPayload | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [tagging, setTagging] = useState(false)

  const readyOf = (p: FormSchemaPayload) => p.ready || !p.hasCustom
  const edited = !!payload && (!same(schema, payload.schema) || enableReady !== readyOf(payload))
  const close = () => (edited ? setLeaving(true) : onClose())
  const esc = useRef(close)
  useEffect(() => {
    esc.current = close
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open], .af-modal-sheet')) return
      // 不擋掉的話，同一下 Esc 會把剛打開的提醒也關掉
      e.preventDefault()
      esc.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  function show(res: FormSchemaPayload) {
    setPayload(res)
    setSchema(res.schema)
    setEnableReady(readyOf(res))
    setSelSec(0)
    setSelField(res.schema.sections[0]?.fields.length ? 0 : null)
    setJsonDraft(JSON.stringify(res.schema, null, 2))
  }

  useEffect(() => {
    let alive = true
    apiCall<FormSchemaPayload>('getFormSchema', formNo)
      .then((res) => {
        if (alive) show(res)
      })
      .catch((e) => {
        if (alive) setErr(formatError(e))
      })
    return () => {
      alive = false
    }
  }, [formNo])

  const allFieldsFlat = useMemo(
    () => schema.sections.flatMap((s) => s.fields),
    [schema],
  )

  const currentSection = schema.sections[selSec]
  const currentField =
    currentSection && selField != null ? currentSection.fields[selField] || null : null

  const previewStaff =
    staffList && staffList.length
      ? staffList
      : [
          { name: '王小明', title: '副主任' },
          { name: '林護理師', title: '護理師' },
        ]

  function updateSchema(next: FormSchema) {
    // 每次變更都更新 keySeq，確保已用過的代號不會因刪除而被重用（舊表單也一樣）
    const withSeq: FormSchema = { ...next, keySeq: nextFieldNumber(next) - 1 }
    setSchema(withSeq)
    setJsonDraft(JSON.stringify(withSeq, null, 2))
    setErr('')
  }

  function updateSection(si: number, patch: Partial<FormSchema['sections'][number]>) {
    const nextSecs = schema.sections.map((s, i) => (i === si ? { ...s, ...patch } : s))
    updateSchema({ ...schema, sections: nextSecs })
  }

  function moveSection(si: number, dir: -1 | 1) {
    const to = si + dir
    if (to < 0 || to >= schema.sections.length) return
    const next = [...schema.sections]
    ;[next[si], next[to]] = [next[to], next[si]]
    updateSchema({ ...schema, sections: next })
    if (selSec === si) setSelSec(to)
    else if (selSec === to) setSelSec(si)
  }

  function updateField(si: number, fi: number, patch: Partial<FieldDef>) {
    const sec = schema.sections[si]
    if (!sec) return
    const nextFields = sec.fields.map((f, i) => (i === fi ? { ...f, ...patch } : f))
    updateSection(si, { fields: nextFields })
  }

  function addSection() {
    const nextSecs = [...schema.sections, { title: `新區段 ${schema.sections.length + 1}`, fields: [] }]
    updateSchema({ ...schema, sections: nextSecs })
    setSelSec(nextSecs.length - 1)
    setSelField(null)
  }

  function removeSection(si: number) {
    if (schema.sections.length <= 1) {
      toast.error('至少需要保留一個區段')
      return
    }
    const nextSecs = schema.sections.filter((_, i) => i !== si)
    updateSchema({ ...schema, sections: nextSecs })
    setSelSec(Math.max(0, si - 1))
    setSelField(null)
  }

  function addField(type: FieldType) {
    const sec = schema.sections[selSec]
    if (!sec) return
    const n = nextFieldNumber(schema)
    const fd = makeDefaultField(type, `f${n}`)
    const nextFields = [...sec.fields, fd]
    const nextSecs = schema.sections.map((s, i) => (i === selSec ? { ...s, fields: nextFields } : s))
    updateSchema({ ...schema, keySeq: n, sections: nextSecs })
    setSelField(nextFields.length - 1)
    setRightTab('props')
  }

  function moveField(si: number, fi: number, dir: -1 | 1) {
    const sec = schema.sections[si]
    if (!sec) return
    const to = fi + dir
    if (to < 0 || to >= sec.fields.length) return
    const next = [...sec.fields]
    ;[next[fi], next[to]] = [next[to], next[fi]]
    updateSection(si, { fields: next })
    setSelField(to)
  }

  /** 停用：欄位保留在表單中（資料不遺失），填寫頁不再顯示，可隨時復原。 */
  function disableField(si: number, fi: number) {
    updateField(si, fi, { off: true })
  }

  function restoreField(si: number, fi: number) {
    updateField(si, fi, { off: undefined })
  }

  /** 永久刪除：只能刪除已停用的欄位，並需再次確認。 */
  function purgeField(si: number, fi: number) {
    const sec = schema.sections[si]
    const fd = sec?.fields[fi]
    if (!sec || !fd?.off) return
    if (!window.confirm(`永久刪除「${fd.label || fd.k}」？此操作無法復原，已填寫的舊資料仍會保留在表格中。`)) return
    // 先把已用過的最大編號寫入 keySeq，刪除後其代號也不會被新欄位重用
    const base: FormSchema = { ...schema, keySeq: nextFieldNumber(schema) - 1 }
    const nextSecs = base.sections.map((s, i) =>
      i === si ? { ...s, fields: s.fields.filter((_, j) => j !== fi) } : s,
    )
    const next = nextSecs[si].fields
    updateSchema({ ...base, sections: nextSecs })
    setSelField(next.length ? Math.min(fi, next.length - 1) : null)
  }

  function selectFieldByKey(key: string) {
    for (let si = 0; si < schema.sections.length; si++) {
      const fi = schema.sections[si].fields.findIndex((f) => f.k === key)
      if (fi >= 0) {
        setSelSec(si)
        setSelField(fi)
        setRightTab('props')
        return
      }
    }
  }

  function applyBulkChecklist() {
    if (!currentField || currentField.type !== 'checklist' || selField == null) return
    const lines = bulkChecklistText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (!lines.length) return
    const existing = currentField.items || []
    let idx = existing.length + 1
    let lastGroup = existing[existing.length - 1]?.g || ''
    const added = lines.map((line) => {
      const parts = line.split(/[｜|]/).map((s) => s.trim())
      let g = lastGroup
      let label = line
      if (parts.length >= 2) {
        g = parts[0]
        lastGroup = g
        label = parts.slice(1).join('｜')
      }
      return { k: `i${idx++}`, g: g || undefined, label }
    })
    updateField(selSec, selField, { items: [...existing, ...added] })
    setBulkChecklistText('')
    toast.success(`已批次加入 ${added.length} 個檢查項目`)
  }

  function applyJsonImport() {
    try {
      const raw = JSON.parse(jsonDraft)
      const parsed = FormSchemaZ.safeParse(raw)
      if (!parsed.success) {
        setErr(schemaErrorText(parsed.error, raw))
        return
      }
      setSchema(parsed.data)
      setSelSec(0)
      setSelField(parsed.data.sections[0]?.fields.length ? 0 : null)
      setErr('')
      toast.success('已套用 JSON 欄位設定')
    } catch {
      setErr('JSON 語法有誤，請檢查引號與逗號')
    }
  }

  async function handleParseTemplate() {
    setParsing(true)
    setErr('')
    try {
      const res = await apiCall<{ schema?: FormSchema; sections?: FormSchema['sections'] }>(
        'parseTemplateSchema',
        formNo,
      )
      const nextSchema = res?.schema || (res?.sections ? { sections: res.sections } : null)
      if (!nextSchema || !nextSchema.sections?.length) {
        toast.info('範本中未解析到可用欄位，請手動調整')
        return
      }
      updateSchema(nextSchema)
      setSelSec(0)
      setSelField(nextSchema.sections[0]?.fields.length ? 0 : null)
      setParseDone((n) => n + 1)
      const totalFields = nextSchema.sections.reduce((acc, s) => acc + s.fields.length, 0)
      toast.success(`已從範本解析 ${totalFields} 個欄位（尚未儲存）`)
    } catch (e) {
      const msg = formatError(e)
      setErr(msg)
      toast.error(msg)
    } finally {
      setParsing(false)
    }
  }

  /** over：看過提醒後，決定用自己的蓋過對方的那一份 */
  async function handleSave(over?: FormSchemaPayload) {
    const parsed = FormSchemaZ.safeParse(schema)
    if (!parsed.success) {
      const msg = schemaErrorText(parsed.error, schema)
      setErr(msg)
      toast.error(msg)
      return
    }
    setSaving(true)
    setErr('')
    setClash(null)
    const send = (rev?: string, open = enableReady) =>
      apiCall('saveFormSchema', { no: formNo, rev, schema: parsed.data, enableReady: open })
    try {
      try {
        await send((over || payload)?.rev)
      } catch (e) {
        if (errorCode(e) !== 'conflict') throw e
        const now = await apiCall<FormSchemaPayload>('getFormSchema', formNo)
        // 欄位、限制和表單設定共用一個版本：對方改的不是欄位，就接著存
        if (!same(now.schema, (over || payload)?.schema)) return setClash(now)
        await send(now.rev, payload && enableReady === readyOf(payload) ? readyOf(now) : enableReady)
      }
      toast.success(enableReady ? '已儲存欄位設定並開放填寫' : '已儲存欄位設定')
      onSaved()
      onClose()
    } catch (e) {
      const msg = formatError(e)
      setErr(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  useBodyScrollLock()

  const placeholders = useMemo(() => extractPlaceholders(schema), [schema])

  return createPortal(
    <div
      className="af-fade fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[4px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      {/* 小螢幕提醒：僅開放電腦端操作 */}
      <div className="af-pop flex max-w-[420px] flex-col items-center gap-3 rounded-[1.375rem] border border-[var(--popborder)] bg-[var(--surface)] p-6 text-center shadow-2xl lg:hidden">
        <Monitor className="size-10 text-[var(--accent)]" />
        <h3 className="m-0 text-[1.25rem] font-bold text-[var(--ink)]">請在電腦上使用欄位建構器</h3>
        <p className="m-0 text-[0.9375rem] text-[var(--mute)]">
          視覺化表單欄位建構器採用三欄創作視窗設計，需在寬度 1024px 以上的電腦螢幕操作。
        </p>
        <ActionBtn variant="primary" size="md" onClick={onClose}>
          返回
        </ActionBtn>
      </div>

      {/* 電腦端懸浮 Studio 創作視窗 */}
      <div className="af-pop hidden h-[min(90dvh,880px)] w-full max-w-[min(96vw,1520px)] flex-col overflow-hidden rounded-[1.375rem] border border-[var(--popborder)] bg-[var(--surface)] shadow-2xl lg:flex">
        {/* 頂部 Studio 標題列 */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--surface)] px-5 py-3">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2 className="m-0 truncate text-[1.125rem] font-bold text-[var(--ink)]">{formName}</h2>
            <span className="shrink-0 text-[0.875rem] tabular-nums text-[var(--mute)]">
              {schema.sections.length} 區段，{allFieldsFlat.length} 欄位
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {payload && payload.builtInPresets.length > 0 && (
              <select
                aria-label="從範本複製結構"
                defaultValue=""
                onChange={(e) => {
                  const preset = payload.builtInPresets.find((p) => p.name === e.target.value)
                  if (preset) {
                    updateSchema(JSON.parse(JSON.stringify(preset.schema)))
                    setSelSec(0)
                    setSelField(0)
                    toast.info(`已套用「${preset.name}」欄位結構`)
                  }
                  e.target.value = ''
                }}
                className="af-select"
                style={{ width: 'auto', maxWidth: '16rem', minHeight: '2.5rem', paddingBlock: '.25rem', fontSize: '.9375rem' }}
              >
                <option value="">複製既有表單結構…</option>
                {payload.builtInPresets.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <label className="flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--soft)] px-3 py-1.5 text-[0.875rem] font-semibold">
              <input
                type="checkbox"
                checked={enableReady}
                onChange={(e) => setEnableReady(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              開放填寫
            </label>

            {tags && (
              <button type="button" className="btn" onClick={() => setTagging(true)}>
                <Ic n="tag" />
                標籤{tags.length > 0 && ` ${tags.length}`}
              </button>
            )}

            <ActionPill sm>
              {hasTpl && (
                <ActionPillBtn
                  loading={parsing}
                  doneTick={parseDone}
                  doneLabel="已解析"
                  icon={<Wand2 className="size-4" />}
                  label={parsing ? '解析中…' : '從範本解析'}
                  onClick={() => void handleParseTemplate()}
                />
              )}
              <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={close} />
              <ActionPillBtn
                variant="primary"
                defaultOpen
                disabled={saving || !payload}
                icon={<Save className="size-4" />}
                label={saving ? '儲存中…' : '儲存'}
                onClick={() => void handleSave()}
              />
            </ActionPill>
          </div>
        </div>

        {payload?.hasRecords && (
          <div className="border-b border-[var(--line)] bg-[var(--warnbg)] px-5 py-1.5 text-[0.875rem] font-semibold text-[var(--warn)]">
            注意：此表單已有歷史填寫紀錄，建議保留既有欄位代碼（k），僅調整名稱、順序或新增欄位。
          </div>
        )}

        {err && (
          <div className="border-b border-[var(--coral)]/30 bg-[var(--coralbg)] px-5 py-2 text-[0.875rem] font-semibold text-[var(--coral)]">
            ！{err}
          </div>
        )}

        {!payload ? (
          <div className="p-6">
            <PageSkeleton />
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[248px_minmax(0,1fr)_336px]">
            {/* 左欄：區段與欄位大綱 */}
            <aside className="fb-side flex flex-col gap-3 overflow-y-auto border-r border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="flex items-center justify-between">
                <b className="text-[0.875rem] text-[var(--ink)]">區段與欄位</b>
                <button
                  type="button"
                  onClick={addSection}
                  className="af-btn af-btn-tinted min-h-[2rem] px-2.5 py-1 text-[0.875rem]"
                >
                  <Plus className="size-3.5" />
                  加區段
                </button>
              </div>

              <div className="flex flex-col gap-2.5">
                {schema.sections.map((sec, si) => (
                  <div
                    key={si}
                    className={`rounded-2xl border p-2.5 ${
                      si === selSec
                        ? 'border-[var(--accent)] bg-[var(--lime)]/30'
                        : 'border-[var(--line)] bg-[var(--card)]'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center gap-1">
                      <input
                        type="text"
                        value={sec.title}
                        onFocus={() => setSelSec(si)}
                        onChange={(e) => updateSection(si, { title: e.target.value })}
                        className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-[0.875rem] font-bold text-[var(--ink)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="區段上移"
                        disabled={si === 0}
                        onClick={() => moveSection(si, -1)}
                        className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-[var(--mute)] hover:bg-[var(--soft)] disabled:opacity-30"
                      >
                        <ArrowUp className="size-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="區段下移"
                        disabled={si === schema.sections.length - 1}
                        onClick={() => moveSection(si, 1)}
                        className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-[var(--mute)] hover:bg-[var(--soft)] disabled:opacity-30"
                      >
                        <ArrowDown className="size-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="刪除區段"
                        onClick={() => removeSection(si)}
                        className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-[var(--mute)] hover:bg-[var(--coralbg)] hover:text-[var(--coral)]"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>

                    <div className="flex flex-col gap-1">
                      {sec.fields.map((fd, fi) => {
                        const active = si === selSec && fi === selField
                        return (
                          <div
                            key={`${fd.k}-${fi}`}
                            onClick={() => {
                              setSelSec(si)
                              setSelField(fi)
                              setRightTab('props')
                            }}
                            className={`flex cursor-pointer items-center gap-1 rounded-xl px-2 py-1 text-[0.875rem] transition ${
                              active
                                ? 'bg-[var(--accent)] text-[var(--onaccent)]'
                                : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--soft)]'
                            }`}
                          >
                            <span className={`min-w-0 flex-1 truncate font-medium ${fd.off ? 'line-through opacity-60' : ''}`}>
                              {fd.label || fd.k}
                              {fd.req && <span className={`ml-0.5 ${active ? '' : 'text-[var(--coral)]'}`}>*</span>}
                              {fd.off && <span className="ml-1.5 text-[0.875rem] no-underline opacity-80">（已停用）</span>}
                            </span>
                            <button
                              type="button"
                              aria-label="上移"
                              disabled={fi === 0}
                              onClick={(e) => {
                                e.stopPropagation()
                                moveField(si, fi, -1)
                              }}
                              className="border-0 bg-transparent p-0.5 text-current opacity-70 hover:opacity-100 disabled:opacity-25"
                            >
                              <ArrowUp className="size-3" />
                            </button>
                            <button
                              type="button"
                              aria-label="下移"
                              disabled={fi === sec.fields.length - 1}
                              onClick={(e) => {
                                e.stopPropagation()
                                moveField(si, fi, 1)
                              }}
                              className="border-0 bg-transparent p-0.5 text-current opacity-70 hover:opacity-100 disabled:opacity-25"
                            >
                              <ArrowDown className="size-3" />
                            </button>
                            {fd.off ? (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    restoreField(si, fi)
                                  }}
                                  className={`shrink-0 rounded-full border-0 px-2 py-0.5 text-[0.875rem] font-semibold text-[var(--ink)] hover:bg-[var(--soft)] ${active ? 'bg-[var(--card)]' : 'bg-[var(--fill)]'}`}
                                >
                                  復原
                                </button>
                                <button
                                  type="button"
                                  aria-label="永久刪除欄位"
                                  title="永久刪除（無法復原）"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    purgeField(si, fi)
                                  }}
                                  className="border-0 bg-transparent p-0.5 text-current opacity-70 hover:opacity-100"
                                >
                                  <Trash2 className="size-3" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  disableField(si, fi)
                                }}
                                className={`shrink-0 rounded-full border-0 px-2 py-0.5 text-[0.875rem] font-semibold text-[var(--ink)] hover:bg-[var(--soft)] ${active ? 'bg-[var(--card)]' : 'bg-[var(--fill)]'}`}
                              >
                                停用
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* 新增欄位積木 */}
              <div className="border-t border-[var(--line)] pt-2.5">
                <p className="mt-0 mb-1.5 text-[0.875rem] font-semibold text-[var(--mute)]">
                  加入欄位到「{currentSection?.title}」：
                </p>
                <div className="flex flex-wrap gap-1">
                  {FIELD_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => addField(t)}
                      className="cursor-pointer rounded-full border border-[var(--line)] bg-[var(--card)] px-2 py-0.5 text-[0.875rem] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--lime)]"
                    >
                      ＋{FIELD_TYPE_LABELS[t].split('（')[0]}
                    </button>
                  ))}
                </div>
              </div>
            </aside>

            {/* 中欄：點陣畫布即時預覽（點欄位可直接選取並紅框高亮） */}
            <section
              className="flex min-w-0 flex-col overflow-hidden bg-[var(--bg)]"
              style={{
                backgroundImage: 'radial-gradient(var(--line) 1px, transparent 1px)',
                backgroundSize: '18px 18px',
              }}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface)]/90 px-4 py-2 text-[0.875rem]">
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCanvasMode('desktop')}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 px-2.5 py-1 font-semibold whitespace-nowrap ${
                      canvasMode === 'desktop'
                        ? 'bg-[var(--lime)] text-[var(--accent)]'
                        : 'bg-transparent text-[var(--mute)] hover:bg-[var(--soft)]'
                    }`}
                  >
                    <Monitor className="size-3.5" />
                    電腦
                  </button>
                  <button
                    type="button"
                    onClick={() => setCanvasMode('mobile')}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 px-2.5 py-1 font-semibold whitespace-nowrap ${
                      canvasMode === 'mobile'
                        ? 'bg-[var(--lime)] text-[var(--accent)]'
                        : 'bg-transparent text-[var(--mute)] hover:bg-[var(--soft)]'
                    }`}
                  >
                    <Smartphone className="size-3.5" />
                    手機
                  </button>
                </div>

                <span className="min-w-0 truncate text-[0.875rem] text-[var(--mute)]">
                  點選畫布欄位可切換右側屬性 · Esc 關閉
                </span>

                <div className="flex shrink-0 items-center gap-1">
                  {([60, 75, 85, 100] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoom(z)}
                      className={`shrink-0 cursor-pointer rounded-full border-0 px-2 py-0.5 text-[0.875rem] font-semibold whitespace-nowrap tabular-nums ${
                        zoom === z
                          ? 'bg-[var(--lime)] text-[var(--accent)]'
                          : 'bg-transparent text-[var(--mute)] hover:bg-[var(--soft)]'
                      }`}
                    >
                      {z}%
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="flex-1 overflow-y-auto overflow-x-hidden p-4"
                onClick={(e) => {
                  const node = (e.target as HTMLElement).closest<HTMLElement>('[data-field-key]')
                  const fk = node?.dataset.fieldKey?.split(':')[0]
                  if (fk) selectFieldByKey(fk)
                }}
              >
                <div
                  className="mx-auto w-full overflow-x-clip"
                  style={canvasMode === 'mobile' ? { maxWidth: '390px' } : undefined}
                >
                  <div
                    className="transition-transform"
                    style={
                      canvasMode === 'mobile'
                        ? {
                            width: '390px',
                            transform: zoom === 100 ? undefined : `scale(${zoom / 100})`,
                            transformOrigin: 'top center',
                          }
                        : zoom === 100
                          ? { width: '100%' }
                          : {
                              width: `${(100 / (zoom / 100)).toFixed(3)}%`,
                              transform: `scale(${zoom / 100})`,
                              transformOrigin: 'top left',
                            }
                    }
                  >
                    <DynamicFormRenderer
                      schema={schema}
                      data={previewData}
                      readOnly={false}
                      today={today}
                      staff={previewStaff}
                      selectedFieldKey={currentField?.k}
                      onChange={setPreviewData}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* 右欄：屬性檢查器 / Word 佔位符 / JSON */}
            <aside className="fb-side flex flex-col gap-3 overflow-y-auto border-l border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="flex items-center gap-1 rounded-full bg-[var(--fill)] p-1">
                {(
                  [
                    { k: 'props', label: '屬性', icon: SlidersHorizontal },
                    { k: 'tokens', label: '佔位符', icon: FileCode2 },
                    { k: 'json', label: 'JSON', icon: Code2 },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon
                  const active = rightTab === tab.k
                  return (
                    <button
                      key={tab.k}
                      type="button"
                      onClick={() => setRightTab(tab.k)}
                      className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-full border-0 py-1 text-[0.875rem] font-semibold transition ${
                        active
                          ? 'bg-[var(--segsel)] text-[var(--ink)] shadow-sm'
                          : 'bg-transparent text-[var(--mute)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon className="size-3.5" />
                      {tab.label}
                    </button>
                  )
                })}
              </div>

              {rightTab === 'props' && (
                <>
                  <label className="flex cursor-pointer items-start gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-2.5 text-[0.875rem]">
                    <input
                      type="checkbox"
                      checked={!!schema.monthExport}
                      onChange={(e) => updateSchema({ ...schema, monthExport: e.target.checked })}
                      className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
                    />
                    <span className="flex flex-col gap-0.5">
                      <span className="font-semibold text-[var(--ink)]">支援每月彙整成一份輸出</span>
                      <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                        勾選後，每日表單可把整個月的紀錄彙整匯出成單一月報表。
                      </span>
                    </span>
                  </label>

                  {!currentField || selField == null ? (
                    <div className="rounded-2xl bg-[var(--soft)] p-6 text-center text-[0.875rem] text-[var(--mute)]">
                      點選左側大綱或中間畫布上的任一欄位，即可在這裡調整欄位名稱、題型與填寫規則。
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <label className="flex flex-col gap-1">
                        <span className="text-[0.875rem] font-semibold">欄位標題（顯示在填寫頁）</span>
                        <input
                          type="text"
                          value={currentField.label}
                          placeholder="例：填寫日期、檢查結果"
                          onChange={(e) => updateField(selSec, selField, { label: e.target.value })}
                          className="af-input min-h-[2.5rem] text-[0.875rem]"
                        />
                      </label>

                      <div className="flex flex-col gap-1">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex flex-col gap-1">
                            <span className="text-[0.875rem] font-semibold">套版代號</span>
                            <input
                              type="text"
                              value={currentField.k}
                              placeholder="英文或數字"
                              onChange={(e) => updateField(selSec, selField, { k: e.target.value.trim() })}
                              className="af-input min-h-[2.5rem] font-mono text-[0.875rem]"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[0.875rem] font-semibold">題目類型</span>
                            <select
                              value={currentField.type || 'text'}
                              onChange={(e) =>
                                updateField(selSec, selField, { type: e.target.value as FieldType })
                              }
                              className="af-select min-h-[2.5rem] text-[0.875rem]"
                            >
                              {FIELD_TYPES.map((t) => (
                                <option key={t} value={t}>
                                  {FIELD_TYPE_LABELS[t].split('（')[0]}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                          Word／Excel 範本會用 <code className="font-mono text-[var(--ink)]">{`{{${currentField.k || '代號'}}}`}</code> 對應這欄；已有填寫紀錄時請勿隨意更改。
                        </span>
                      </div>

                      <label className="flex flex-col gap-1">
                        <span className="text-[0.875rem] font-semibold">開啟表單時自動預填</span>
                        <select
                          value={currentField.auto || ''}
                          onChange={(e) =>
                            updateField(selSec, selField, {
                              auto: (e.target.value || undefined) as FieldDef['auto'],
                            })
                          }
                          className="af-select min-h-[2.5rem] text-[0.875rem]"
                        >
                          <option value="">不自動預填（保持空白）</option>
                          <option value="me">自動帶入登入者姓名</option>
                          <option value="today">自動帶入今天日期</option>
                          <option value="now">自動帶入現在時間</option>
                        </select>
                        <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                          新建紀錄時先幫同仁填好預設值，送出前仍可手動修改。
                        </span>
                      </label>

                      <div className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-2.5">
                        <label className="flex cursor-pointer items-start gap-2 text-[0.875rem]">
                          <input
                            type="checkbox"
                            checked={!!currentField.req}
                            onChange={(e) => updateField(selSec, selField, { req: e.target.checked })}
                            className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
                          />
                          <span className="flex flex-col">
                            <span className="font-semibold text-[var(--ink)]">必填項目</span>
                            <span className="text-[0.875rem] text-[var(--mute)]">沒填寫這一欄就不能送審</span>
                          </span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-2 text-[0.875rem]">
                          <input
                            type="checkbox"
                            checked={!!currentField.wide}
                            onChange={(e) => updateField(selSec, selField, { wide: e.target.checked })}
                            className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
                          />
                          <span className="flex flex-col">
                            <span className="font-semibold text-[var(--ink)]">橫跨整列顯示</span>
                            <span className="text-[0.875rem] text-[var(--mute)]">讓這欄獨占一整行，不與其他欄位並排</span>
                          </span>
                        </label>
                        {currentField.type === 'staff' && (
                          <label className="flex cursor-pointer items-start gap-2 text-[0.875rem]">
                            <input
                              type="checkbox"
                              checked={!!currentField.multi}
                              onChange={(e) => updateField(selSec, selField, { multi: e.target.checked })}
                              className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
                            />
                            <span className="flex flex-col">
                              <span className="font-semibold text-[var(--ink)]">允許選擇多位同仁</span>
                              <span className="text-[0.875rem] text-[var(--mute)]">勾選後改成多選膠囊按鈕，可一次選多人</span>
                            </span>
                          </label>
                        )}
                      </div>

                      <label className="flex flex-col gap-1">
                        <span className="text-[0.875rem] font-semibold">填寫提示說明（選填）</span>
                        <input
                          type="text"
                          value={currentField.hint || ''}
                          placeholder="例：請依實際巡檢時間填寫"
                          onChange={(e) =>
                            updateField(selSec, selField, { hint: e.target.value || undefined })
                          }
                          className="af-input min-h-[2.5rem] text-[0.875rem]"
                        />
                        <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                          會以灰色小字顯示在欄位標題旁，提醒同仁這欄該怎麼填。
                        </span>
                      </label>

                      {currentField.type === 'note' && (
                        <label className="flex flex-col gap-1">
                          <span className="text-[0.875rem] font-semibold">唯讀說明文字內容</span>
                          <textarea
                            value={currentField.text || ''}
                            placeholder="輸入要顯示給填寫人閱讀的提醒或規範說明"
                            onChange={(e) => updateField(selSec, selField, { text: e.target.value })}
                            className="af-textarea min-h-[5.25rem] text-[0.875rem]"
                          />
                          <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                            僅供填寫人閱讀參考，不會要求輸入任何資料。
                          </span>
                        </label>
                      )}

                      {currentField.type === 'number' && (
                        <div className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3">
                          <span className="text-[0.875rem] font-semibold text-[var(--ink)]">
                            數字單位與範圍限制（留白＝不限制）
                          </span>
                          <div className="grid grid-cols-3 gap-2">
                            <label className="flex flex-col gap-1">
                              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">顯示單位</span>
                              <input
                                type="text"
                                value={currentField.unit || ''}
                                placeholder="℃、人"
                                onChange={(e) =>
                                  updateField(selSec, selField, { unit: e.target.value || undefined })
                                }
                                className="af-input min-h-[2.375rem] px-2 text-[0.875rem]"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">最小值</span>
                              <input
                                type="number"
                                step="any"
                                placeholder="不限"
                                value={currentField.min ?? ''}
                                onChange={(e) =>
                                  updateField(selSec, selField, {
                                    min: e.target.value === '' ? undefined : Number(e.target.value),
                                  })
                                }
                                className="af-input min-h-[2.375rem] px-2 text-[0.875rem]"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">最大值</span>
                              <input
                                type="number"
                                step="any"
                                placeholder="不限"
                                value={currentField.max ?? ''}
                                onChange={(e) =>
                                  updateField(selSec, selField, {
                                    max: e.target.value === '' ? undefined : Number(e.target.value),
                                  })
                                }
                                className="af-input min-h-[2.375rem] px-2 text-[0.875rem]"
                              />
                            </label>
                          </div>
                          <label className="flex cursor-pointer items-center gap-1.5 text-[0.875rem] font-semibold">
                            <input
                              type="checkbox"
                              checked={!!currentField.int}
                              onChange={(e) => updateField(selSec, selField, { int: e.target.checked })}
                              className="size-4 accent-[var(--accent)]"
                            />
                            只能填整數（不允許小數點）
                          </label>
                        </div>
                      )}

                      {currentField.type === 'date' && (
                        <div className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3">
                          <span className="text-[0.875rem] font-semibold text-[var(--ink)]">
                            可選日期範圍（留白＝不限制）
                          </span>
                          <div className="flex flex-col gap-2">
                            <label className="flex flex-col gap-1">
                              <span className="flex items-center justify-between text-[0.875rem] font-semibold text-[var(--mute)]">
                                <span>最早可選日期</span>
                                <span className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => updateField(selSec, selField, { min: 'today' })}
                                    className="cursor-pointer rounded-full border-0 bg-[var(--fill)] px-2 py-0.5 text-[0.875rem] font-semibold text-[var(--ink)] hover:bg-[var(--lime)] hover:text-[var(--accent)]"
                                  >
                                    設為今天
                                  </button>
                                  {currentField.min != null && (
                                    <button
                                      type="button"
                                      onClick={() => updateField(selSec, selField, { min: undefined })}
                                      className="cursor-pointer rounded-full border-0 bg-transparent px-1 text-[0.875rem] text-[var(--mute)] hover:text-[var(--coral)]"
                                    >
                                      清除
                                    </button>
                                  )}
                                </span>
                              </span>
                              <input
                                type="text"
                                value={currentField.min != null ? String(currentField.min) : ''}
                                placeholder="例：2026-01-01 或 today"
                                onChange={(e) =>
                                  updateField(selSec, selField, {
                                    min: e.target.value.trim() || undefined,
                                  })
                                }
                                className="af-input min-h-[2.375rem] px-3 text-[0.875rem]"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="flex items-center justify-between text-[0.875rem] font-semibold text-[var(--mute)]">
                                <span>最晚可選日期</span>
                                <span className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => updateField(selSec, selField, { max: 'today' })}
                                    className="cursor-pointer rounded-full border-0 bg-[var(--fill)] px-2 py-0.5 text-[0.875rem] font-semibold text-[var(--ink)] hover:bg-[var(--lime)] hover:text-[var(--accent)]"
                                  >
                                    設為今天
                                  </button>
                                  {currentField.max != null && (
                                    <button
                                      type="button"
                                      onClick={() => updateField(selSec, selField, { max: undefined })}
                                      className="cursor-pointer rounded-full border-0 bg-transparent px-1 text-[0.875rem] text-[var(--mute)] hover:text-[var(--coral)]"
                                    >
                                      清除
                                    </button>
                                  )}
                                </span>
                              </span>
                              <input
                                type="text"
                                value={currentField.max != null ? String(currentField.max) : ''}
                                placeholder="例：2026-12-31 或 today"
                                onChange={(e) =>
                                  updateField(selSec, selField, {
                                    max: e.target.value.trim() || undefined,
                                  })
                                }
                                className="af-input min-h-[2.375rem] px-3 text-[0.875rem]"
                              />
                            </label>
                          </div>
                          <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                            填 <code className="font-mono text-[var(--ink)]">today</code> 代表「填寫當天」（例如把最晚可選設為今天，可避免誤填未來日期）。
                          </span>
                        </div>
                      )}

                      {(!currentField.type ||
                        currentField.type === 'text' ||
                        currentField.type === 'textarea') && (
                        <div className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3">
                          <span className="text-[0.875rem] font-semibold text-[var(--ink)]">
                            文字長度與格式限制（留白＝不限制）
                          </span>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1">
                              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">最多可填字數</span>
                              <input
                                type="number"
                                min={1}
                                placeholder="例：200"
                                value={currentField.maxLen ?? ''}
                                onChange={(e) =>
                                  updateField(selSec, selField, {
                                    maxLen: e.target.value ? Number(e.target.value) : undefined,
                                  })
                                }
                                className="af-input min-h-[2.375rem] px-2.5 text-[0.875rem]"
                              />
                            </label>
                            {currentField.type !== 'textarea' && (
                              <label className="flex flex-col gap-1">
                                <span className="text-[0.875rem] font-semibold text-[var(--mute)]">後方顯示單位</span>
                                <input
                                  type="text"
                                  value={currentField.unit || ''}
                                  placeholder="例：公分、號"
                                  onChange={(e) =>
                                    updateField(selSec, selField, { unit: e.target.value || undefined })
                                  }
                                  className="af-input min-h-[2.375rem] px-2.5 text-[0.875rem]"
                                />
                              </label>
                            )}
                          </div>
                          {currentField.type !== 'textarea' && (
                            <label className="flex cursor-pointer items-center gap-1.5 text-[0.875rem] font-semibold">
                              <input
                                type="checkbox"
                                checked={!!currentField.digits}
                                onChange={(e) =>
                                  updateField(selSec, selField, { digits: e.target.checked })
                                }
                                className="size-4 accent-[var(--accent)]"
                              />
                              只能輸入純數字（0–9，例如電話或編號）
                            </label>
                          )}
                          <div className="flex flex-col gap-1.5 border-t border-[var(--line)] pt-2">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="text-[0.875rem] font-semibold text-[var(--mute)]">
                                進階格式檢查（選填）
                              </span>
                              <div className="flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateField(selSec, selField, {
                                      pattern: '^09\\d{8}$',
                                      patternMsg: '請輸入 10 碼手機號碼（09 開頭）',
                                    })
                                  }
                                  className="cursor-pointer rounded-full border-0 bg-[var(--fill)] px-2 py-0.5 text-[0.875rem] font-semibold text-[var(--ink)] hover:bg-[var(--lime)] hover:text-[var(--accent)]"
                                >
                                  手機
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateField(selSec, selField, {
                                      pattern: '^[A-Z][12]\\d{8}$',
                                      patternMsg: '請輸入正確的身分證字號',
                                    })
                                  }
                                  className="cursor-pointer rounded-full border-0 bg-[var(--fill)] px-2 py-0.5 text-[0.875rem] font-semibold text-[var(--ink)] hover:bg-[var(--lime)] hover:text-[var(--accent)]"
                                >
                                  身分證
                                </button>
                                {(currentField.pattern || currentField.patternMsg) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateField(selSec, selField, {
                                        pattern: undefined,
                                        patternMsg: undefined,
                                      })
                                    }
                                    className="cursor-pointer rounded-full border-0 bg-transparent px-1 text-[0.875rem] text-[var(--mute)] hover:text-[var(--coral)]"
                                  >
                                    清除
                                  </button>
                                )}
                              </div>
                            </div>
                            <input
                              type="text"
                              value={currentField.pattern || ''}
                              placeholder="比對規則（例：^09\d{8}$）"
                              onChange={(e) =>
                                updateField(selSec, selField, {
                                  pattern: e.target.value.trim() || undefined,
                                })
                              }
                              className="af-input min-h-[2.25rem] px-2.5 font-mono text-[0.875rem]"
                            />
                            <input
                              type="text"
                              value={currentField.patternMsg || ''}
                              placeholder="格式不符時顯示的提醒文字"
                              onChange={(e) =>
                                updateField(selSec, selField, {
                                  patternMsg: e.target.value.trim() || undefined,
                                })
                              }
                              className="af-input min-h-[2.25rem] px-2.5 text-[0.875rem]"
                            />
                          </div>
                        </div>
                      )}

                      {(currentField.type === 'radio' ||
                        currentField.type === 'checks' ||
                        currentField.type === 'select' ||
                        currentField.type === 'checklist') && (
                        <label className="flex flex-col gap-1">
                          <span className="text-[0.875rem] font-semibold">可供選擇的項目（用「、」隔開）</span>
                          <input
                            type="text"
                            value={(currentField.options || []).join('、')}
                            placeholder="例：正常、異常"
                            onChange={(e) =>
                              updateField(selSec, selField, {
                                options: e.target.value
                                  .split(/[、,，\n]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="af-input min-h-[2.5rem] text-[0.875rem]"
                          />
                          {currentField.type === 'radio' && (
                            <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                              2 個選項會呈現為滑動開關；3 個以上會自動改為並排膠囊按鈕。
                            </span>
                          )}
                        </label>
                      )}

                      {currentField.type === 'checklist' && (
                        <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3">
                          <label className="flex flex-col gap-1">
                            <span className="text-[0.875rem] font-semibold">選到哪個值時必須補充說明</span>
                            <input
                              type="text"
                              value={currentField.noteOn || ''}
                              onChange={(e) =>
                                updateField(selSec, selField, { noteOn: e.target.value || undefined })
                              }
                              placeholder="例：異常"
                              className="af-input min-h-[2.25rem] text-[0.875rem]"
                            />
                            <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                              同仁點選該選項時，下方會自動展開說明欄要求填寫原因或處理方式。
                            </span>
                          </label>
                          <div className="flex items-center justify-between">
                            <span className="text-[0.875rem] font-semibold text-[var(--mute)]">
                              檢查項目清單（共 {currentField.items?.length || 0} 項）
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const items = currentField.items || []
                                let n = items.length + 1
                                while (items.some((x) => x.k === `i${n}`)) n++
                                updateField(selSec, selField, {
                                  items: [...items, { k: `i${n}`, g: '', label: '新檢查項目' }],
                                })
                              }}
                              className="af-btn af-btn-tinted min-h-[1.75rem] px-2 py-0.5 text-[0.875rem]"
                            >
                              ＋ 新增項目
                            </button>
                          </div>
                          <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
                            {(currentField.items || []).map((it, ii) => {
                              const items = currentField.items || []
                              const moveItem = (dir: -1 | 1) => {
                                const j = ii + dir
                                if (j < 0 || j >= items.length) return
                                const next = [...items]
                                ;[next[ii], next[j]] = [next[j], next[ii]]
                                updateField(selSec, selField, { items: next })
                              }
                              return (
                                <div
                                  key={`${it.k}-${ii}`}
                                  className="flex flex-col gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1.5"
                                >
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={it.g || ''}
                                      placeholder="分組標題（選填）"
                                      onChange={(e) => {
                                        const next = items.map((x, idx) =>
                                          idx === ii ? { ...x, g: e.target.value || undefined } : x,
                                        )
                                        updateField(selSec, selField, { items: next })
                                      }}
                                      className="af-input min-h-[1.875rem] flex-1 px-2 py-0.5 text-[0.875rem]"
                                    />
                                    <input
                                      type="text"
                                      value={it.k}
                                      placeholder="代號"
                                      onChange={(e) => {
                                        const next = items.map((x, idx) =>
                                          idx === ii ? { ...x, k: e.target.value.trim() } : x,
                                        )
                                        updateField(selSec, selField, { items: next })
                                      }}
                                      className="af-input min-h-[1.875rem] w-14! px-2! py-0.5 font-mono text-[0.875rem]"
                                    />
                                    <button
                                      type="button"
                                      aria-label="項目上移"
                                      disabled={ii === 0}
                                      onClick={() => moveItem(-1)}
                                      className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--mute)] disabled:opacity-30"
                                    >
                                      <ArrowUp className="size-3" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="項目下移"
                                      disabled={ii === items.length - 1}
                                      onClick={() => moveItem(1)}
                                      className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--mute)] disabled:opacity-30"
                                    >
                                      <ArrowDown className="size-3" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="刪除項目"
                                      onClick={() => {
                                        const next = items.filter((_, idx) => idx !== ii)
                                        updateField(selSec, selField, { items: next })
                                      }}
                                      className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--mute)] hover:text-[var(--coral)]"
                                    >
                                      <Trash2 className="size-3" />
                                    </button>
                                  </div>
                                  <input
                                    type="text"
                                    value={it.label}
                                    placeholder="輸入這項檢查的文字內容"
                                    onChange={(e) => {
                                      const next = items.map((x, idx) =>
                                        idx === ii ? { ...x, label: e.target.value } : x,
                                      )
                                      updateField(selSec, selField, { items: next })
                                    }}
                                    className="af-input min-h-[1.875rem] px-2 py-0.5 text-[0.875rem]"
                                  />
                                </div>
                              )
                            })}
                          </div>
                          <textarea
                            value={bulkChecklistText}
                            onChange={(e) => setBulkChecklistText(e.target.value)}
                            placeholder={'批次貼上多項（每行一項；要加分組可寫「分組｜項目」）'}
                            className="af-textarea min-h-[4rem] text-[0.875rem]"
                          />
                          <ActionBtn variant="tinted" size="sm" onClick={applyBulkChecklist}>
                            批次加入項目
                          </ActionBtn>
                        </div>
                      )}

                      {currentField.type === 'table' && (
                        <div className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[0.875rem] font-semibold">
                              表格各欄設定（共 {currentField.cols?.length || 0} 欄）
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const cols = currentField.cols || []
                                let n = cols.length + 1
                                while (cols.some((x) => x.k === `c${n}`)) n++
                                updateField(selSec, selField, {
                                  cols: [
                                    ...cols,
                                    { k: `c${n}`, label: `欄位 ${n}`, type: 'text' },
                                  ],
                                })
                              }}
                              className="af-btn af-btn-tinted min-h-[1.875rem] px-2.5 py-0.5 text-[0.875rem]"
                            >
                              ＋ 新增一欄
                            </button>
                          </div>
                          {(currentField.cols || []).map((c, ci) => {
                            const cols = currentField.cols || []
                            const moveCol = (dir: -1 | 1) => {
                              const j = ci + dir
                              if (j < 0 || j >= cols.length) return
                              const next = [...cols]
                              ;[next[ci], next[j]] = [next[j], next[ci]]
                              updateField(selSec, selField, { cols: next })
                            }
                            const patchCol = (patch: Partial<(typeof cols)[number]>) => {
                              const next = cols.map((x, i) => (i === ci ? { ...x, ...patch } : x))
                              updateField(selSec, selField, { cols: next })
                            }
                            return (
                              <div
                                key={`${c.k}-${ci}`}
                                className="flex flex-col gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-2"
                              >
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    value={c.k}
                                    placeholder="代號"
                                    onChange={(e) => patchCol({ k: e.target.value.trim() })}
                                    className="af-input min-h-[1.875rem] w-14! px-2! py-0.5 font-mono text-[0.875rem]"
                                  />
                                  <input
                                    type="text"
                                    value={c.label}
                                    placeholder="欄位標題"
                                    onChange={(e) => patchCol({ label: e.target.value })}
                                    className="af-input min-h-[1.875rem] flex-1 px-2 py-0.5 text-[0.875rem]"
                                  />
                                  <button
                                    type="button"
                                    aria-label="欄上移"
                                    disabled={ci === 0}
                                    onClick={() => moveCol(-1)}
                                    className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--mute)] disabled:opacity-30"
                                  >
                                    <ArrowUp className="size-3" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="欄下移"
                                    disabled={ci === cols.length - 1}
                                    onClick={() => moveCol(1)}
                                    className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--mute)] disabled:opacity-30"
                                  >
                                    <ArrowDown className="size-3" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="刪欄"
                                    disabled={cols.length <= 1}
                                    onClick={() =>
                                      updateField(selSec, selField, {
                                        cols: cols.filter((_, i) => i !== ci),
                                      })
                                    }
                                    className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-[var(--fill)] text-[var(--mute)] hover:text-[var(--coral)] disabled:opacity-30"
                                  >
                                    <Trash2 className="size-3" />
                                  </button>
                                </div>
                                <div className="flex items-center gap-2">
                                  <select
                                    value={c.type || 'text'}
                                    onChange={(e) => {
                                      const t = e.target.value as 'text' | 'number' | 'date' | 'time' | 'select'
                                      patchCol({
                                        type: t,
                                        options: t === 'select' ? c.options || ['✓', '✕'] : undefined,
                                      })
                                    }}
                                    className="af-select min-h-[2rem] flex-1 px-2 py-0.5 text-[0.875rem]"
                                  >
                                    <option value="text">文字輸入</option>
                                    <option value="number">數字輸入</option>
                                    <option value="date">日期選擇</option>
                                    <option value="time">時間選擇</option>
                                    <option value="select">選項／打勾</option>
                                  </select>
                                  <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[0.875rem]">
                                    <input
                                      type="checkbox"
                                      checked={!!c.req}
                                      onChange={(e) => patchCol({ req: e.target.checked })}
                                      className="size-3.5 accent-[var(--accent)]"
                                    />
                                    必填
                                  </label>
                                </div>
                                {c.type === 'select' && (
                                  <input
                                    type="text"
                                    value={(c.options || []).join('、')}
                                    placeholder="選項以「、」隔開，例：✓、✕ 或 上午、下午"
                                    onChange={(e) =>
                                      patchCol({
                                        options: e.target.value
                                          .split(/[、,，]+/)
                                          .map((s) => s.trim())
                                          .filter(Boolean),
                                      })
                                    }
                                    className="af-input min-h-[1.875rem] px-2 py-0.5 text-[0.875rem]"
                                  />
                                )}
                                {c.type === 'number' && (
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <input
                                      type="number"
                                      step="any"
                                      placeholder="最小值（選填）"
                                      value={c.min ?? ''}
                                      onChange={(e) =>
                                        patchCol({
                                          min: e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                      }
                                      className="af-input min-h-[1.875rem] px-2 py-0.5 text-[0.875rem]"
                                    />
                                    <input
                                      type="number"
                                      step="any"
                                      placeholder="最大值（選填）"
                                      value={c.max ?? ''}
                                      onChange={(e) =>
                                        patchCol({
                                          max: e.target.value === '' ? undefined : Number(e.target.value),
                                        })
                                      }
                                      className="af-input min-h-[1.875rem] px-2 py-0.5 text-[0.875rem]"
                                    />
                                  </div>
                                )}
                              </div>
                            )
                          })}
                          <label className="flex flex-col gap-1 pt-1">
                            <span className="text-[0.875rem] font-semibold text-[var(--ink)]">
                              固定列名稱（留白＝可動態新增列）
                            </span>
                            <input
                              type="text"
                              value={(currentField.rows || []).join('、')}
                              onChange={(e) => {
                                const arr = e.target.value
                                  .split(/[、,，]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean)
                                updateField(selSec, selField, {
                                  rows: arr.length ? arr : undefined,
                                  add: arr.length ? undefined : true,
                                })
                              }}
                              placeholder="例：1樓、2樓、3樓（留白則出現「＋加一列」）"
                              className="af-input min-h-[2.25rem] text-[0.875rem]"
                            />
                          </label>
                        </div>
                      )}

                      {/* 條件顯示 */}
                      <div className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3">
                        <label className="flex flex-col gap-1">
                          <span className="text-[0.875rem] font-semibold text-[var(--ink)]">
                            條件顯示（連動其他題目）
                          </span>
                          <span className="text-[0.875rem] leading-snug text-[var(--mute)]">
                            可設定「當另一題選了指定答案時，這欄才出現」（例如勾選異常才出現說明欄）。
                          </span>
                          <select
                            value={currentField.show?.k || ''}
                            onChange={(e) => {
                              const k = e.target.value
                              updateField(selSec, selField, {
                                show: k ? { k, eq: currentField.show?.eq || '' } : undefined,
                              })
                            }}
                            className="af-select mt-1 min-h-[2.25rem] text-[0.875rem]"
                          >
                            <option value="">永遠顯示（不設條件）</option>
                            {allFieldsFlat
                              .filter((x) => x.k !== currentField.k && x.type !== 'note')
                              .map((x) => (
                                <option key={x.k} value={x.k}>
                                  依「{x.label}」的答案決定
                                </option>
                              ))}
                          </select>
                        </label>
                        {currentField.show && (
                          <label className="flex flex-col gap-1">
                            <span className="text-[0.875rem] font-semibold text-[var(--mute)]">
                              當該欄位填寫或選到以下內容時顯示（多個用「、」隔開）：
                            </span>
                            <input
                              type="text"
                              placeholder="例：異常、其他"
                              value={
                                currentField.show.in
                                  ? currentField.show.in.join('、')
                                  : currentField.show.eq || ''
                              }
                              onChange={(e) => {
                                const vals = e.target.value
                                  .split(/[、,，]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean)
                                updateField(selSec, selField, {
                                  show:
                                    vals.length > 1
                                      ? { k: currentField.show!.k, in: vals }
                                      : { k: currentField.show!.k, eq: vals[0] || '' },
                                })
                              }}
                              className="af-input min-h-[2.25rem] text-[0.875rem]"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {rightTab === 'tokens' && (
                <div className="flex flex-col gap-2">
                  <p className="m-0 rounded-xl bg-[var(--card)] p-2.5 text-[0.875rem] leading-relaxed text-[var(--mute)]">
                    把下方任一 <code className="font-mono text-[var(--ink)]">{'{{代碼}}'}</code> 點一下複製，貼到 Word 或 Google 文件範本裡；日後匯出表單時，系統就會自動把同仁填好的內容填進對應位置。
                  </p>
                  {placeholders.map((p) => (
                    <button
                      key={p.token}
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(p.token)
                        toast.success(`已複製 ${p.token}`)
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-left hover:bg-[var(--soft)]"
                    >
                      <code className="font-mono text-[0.875rem] font-bold text-[var(--accent)]">
                        {p.token}
                      </code>
                      <span className="flex-1 truncate text-[0.875rem] text-[var(--mute)]">{p.desc}</span>
                      <Copy className="size-3.5 shrink-0 text-[var(--mute)]" />
                    </button>
                  ))}
                </div>
              )}

              {rightTab === 'json' && (
                <div className="flex flex-col gap-2.5">
                  <p className="m-0 rounded-xl bg-[var(--card)] p-2.5 text-[0.875rem] leading-relaxed text-[var(--mute)]">
                    進階備份與匯入：可「複製」這份表單的完整結構做備份，或貼上另一張表單的 JSON 後按「套用 JSON」快速套用。
                  </p>
                  <textarea
                    value={jsonDraft}
                    onChange={(e) => setJsonDraft(e.target.value)}
                    className="af-textarea min-h-[420px]! font-mono text-[0.875rem]"
                  />
                  <div className="flex justify-end gap-2">
                    <ActionBtn
                      variant="clear"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(jsonDraft)
                        toast.success('已複製 JSON')
                      }}
                    >
                      複製
                    </ActionBtn>
                    <ActionBtn variant="primary" size="sm" onClick={applyJsonImport}>
                      套用 JSON
                    </ActionBtn>
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
      {clash && (
        <Ask
          title="別人剛剛也改了這張表的欄位"
          onClose={() => setClash(null)}
          foot={
            <>
              <button
                type="button"
                className="btn warn"
                onClick={() => {
                  show(clash)
                  setClash(null)
                }}
              >
                放棄我的，看最新的
              </button>
              <button type="button" className="btn go" onClick={() => void handleSave(clash)}>
                用我的蓋過去
              </button>
            </>
          }
        >
          <p className="sub">所以這次沒有存，你改的還在畫面上。兩個人的欄位沒辦法自動合在一起，請選一份。</p>
        </Ask>
      )}
      {tagging && <TagSheet form={{ no: formNo, name: formName, tags }} used={usedTags} onClose={() => setTagging(false)} />}
      {leaving && (
        <Ask
          title="要放棄修改嗎？"
          onClose={() => setLeaving(false)}
          foot={
            <>
              <button type="button" className="btn warn" onClick={onClose}>
                放棄修改
              </button>
              <button type="button" className="btn go" onClick={() => setLeaving(false)}>
                繼續編輯
              </button>
            </>
          }
        >
          <p>改的欄位還沒儲存，關掉就會不見。</p>
        </Ask>
      )}
    </div>,
    document.body,
  )
}
