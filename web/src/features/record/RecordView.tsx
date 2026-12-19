import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Download,
  FileText,
  History,
  MessageSquare,
  PenLine,
  RotateCcw,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import { apiCall, formatError, storage } from '@/api/client'
import type { BootData, ExportFileItem, OpenRecordData, RecordHistoryItem } from '@/api/types'
import {
  badOptionOf,
  checkRecordData,
  type RecordData,
} from '@/schemas/formSchema'
import {
  ActionBtn,
  ModalShell,
  PageSkeleton,
  StatusPill,
} from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { toast } from '@/components/ui/toast'
import { DynamicFormRenderer, type UploadedFile } from './DynamicFormRenderer'

export interface RecordQueryTarget {
  id?: string
  no?: string
  cycle?: string
  label?: string
  pa?: string
  isNew?: boolean
}

interface RecordViewProps {
  boot: BootData
  target: RecordQueryTarget
  onNavigate: (hash: string) => void
}

function nowHM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function historyAccent(act: string): { border: string; badge: string } {
  if (act.includes('退回')) return { border: 'border-l-[var(--coral)]', badge: 'bg-[var(--coralbg)] text-[var(--coral)]' }
  if (act.includes('核可') || act.includes('複核')) return { border: 'border-l-[var(--ok)]', badge: 'bg-[var(--okbg)] text-[var(--ok)]' }
  if (act.includes('代修')) return { border: 'border-l-[var(--warn)]', badge: 'bg-[var(--warnbg)] text-[var(--warn)]' }
  if (act.includes('留言')) return { border: 'border-l-[var(--accent)]', badge: 'bg-[var(--lime)] text-[var(--accent)]' }
  return { border: 'border-l-[var(--line)]', badge: 'bg-[var(--soft)] text-[var(--mute)]' }
}

export function RecordView({ boot, target, onNavigate }: RecordViewProps) {
  const qc = useQueryClient()
  const [recordState, setRecordState] = useState<OpenRecordData | null>(null)
  const [data, setData] = useState<RecordData>({})
  const [dirty, setDirty] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [missKeys, setMissKeys] = useState<Set<string>>(new Set())
  const [probsModal, setProbsModal] = useState<{ text: string }[] | null>(null)
  const [showPrev, setShowPrev] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectComment, setRejectComment] = useState('')
  const [commentOpen, setCommentOpen] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [coeditOpen, setCoeditOpen] = useState(false)
  const [coeditNote, setCoeditNote] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [filesModal, setFilesModal] = useState<ExportFileItem[] | null>(null)
  const [draftOffer, setDraftOffer] = useState<{ data: RecordData; at: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [doneTicks, setDoneTicks] = useState<Record<string, number>>({})
  const draftTimer = useRef<number | null>(null)

  const bumpDone = (key: string) => setDoneTicks((p) => ({ ...p, [key]: (p[key] || 0) + 1 }))

  const targetKey = JSON.stringify(target)
  const { data: fetched, isLoading, error } = useQuery({
    queryKey: ['openRecord', targetKey],
    queryFn: () => apiCall<OpenRecordData>('openRecord', target),
  })

  const draftKey = useMemo(() => {
    if (!recordState) return ''
    const r = recordState.rec
    return `rf_d_${boot.who.name}_${r.id || [recordState.form.no, r.cycle, r.label].join('/')}`
  }, [recordState, boot.who.name])

  useEffect(() => {
    if (!fetched) return
    const nextData: RecordData = { ...(fetched.data || {}) }
    if (!fetched.rec.id && fetched.can.edit) {
      fetched.schema.sections.forEach((sec) =>
        sec.fields.forEach((fd) => {
          if (nextData[fd.k] != null) return
          if (fd.auto === 'me') nextData[fd.k] = boot.who.name
          else if (fd.auto === 'today') nextData[fd.k] = boot.today
          else if (fd.auto === 'now') nextData[fd.k] = nowHM()
        }),
      )
    }
    setRecordState(fetched)
    setData(nextData)
    setDirty(false)
    setMissKeys(new Set())
    setStatusMsg(
      fetched.rec.id
        ? `${fetched.rec.byName || ''} ${String(fetched.rec.updated || '').slice(0, 16)} 更新`
        : '尚未儲存',
    )

    // 檢查 24 小時內的本機暫存草稿
    if (fetched.can.edit) {
      const dk = `rf_d_${boot.who.name}_${
        fetched.rec.id || [fetched.form.no, fetched.rec.cycle, fetched.rec.label].join('/')
      }`
      const saved = storage.get<{ data: RecordData; at: number }>(dk)
      const updTs = fetched.rec.updated
        ? new Date(String(fetched.rec.updated).replace(' ', 'T')).getTime()
        : 0
      if (
        saved &&
        Date.now() - saved.at < 86_400_000 &&
        (!updTs || saved.at > updTs) &&
        JSON.stringify(saved.data) !== JSON.stringify(nextData)
      ) {
        setDraftOffer(saved)
      } else {
        setDraftOffer(null)
      }
    }
  }, [fetched, boot.today, boot.who.name])

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  function handleDataChange(next: RecordData) {
    setData(next)
    setDirty(true)
    setStatusMsg('尚未儲存（已暫存在這台裝置）')
    if (draftKey) {
      if (draftTimer.current) window.clearTimeout(draftTimer.current)
      draftTimer.current = window.setTimeout(() => {
        storage.set(draftKey, { data: next, at: Date.now() })
      }, 600)
    }
  }

  async function handleUploadFile(fieldKey: string, files: FileList) {
    if (!recordState) return
    let curData = { ...data }
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name} 超過 10 MB`)
        continue
      }
      setStatusMsg(`上傳中：${file.name}`)
      const b64 = await new Promise<string>((resolve) => {
        const fr = new FileReader()
        fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '')
        fr.readAsDataURL(file)
      })
      try {
        const uploaded = await apiCall<UploadedFile>('uploadFile', {
          no: recordState.form.no,
          name: file.name,
          type: file.type,
          b64,
        })
        const list = Array.isArray(curData[fieldKey]) ? [...(curData[fieldKey] as UploadedFile[])] : []
        list.push(uploaded)
        curData = { ...curData, [fieldKey]: list }
        handleDataChange(curData)
        toast.success(`已加入附件：${file.name}`)
      } catch (e) {
        toast.error(formatError(e))
      }
    }
  }

  if (isLoading || !recordState) return <PageSkeleton />
  if (error) {
    return (
      <div className="rounded-2xl bg-[var(--coralbg)] p-5 text-[var(--coral)]">
        {formatError(error)}
      </div>
    )
  }

  const f = recordState.form
  const r = recordState.rec
  const c = recordState.can
  const editable = !!(c.edit || c.coedit)
  const alias = boot.aliases?.[f.no] || f.no
  const check = checkRecordData(recordState.schema, data, {
    today: boot.today,
    allReq: boot.opts.allReq,
  })
  const pct = check.total ? Math.round((check.done / check.total) * 100) : 100
  const firstChecklist = recordState.schema.sections
    .flatMap((s) => s.fields)
    .find((fd) => fd.type === 'checklist')
  const badWord = firstChecklist ? badOptionOf(firstChecklist) : '異常'
  const historyList: RecordHistoryItem[] = Array.isArray(r.history) ? r.history : []

  async function save(action: 'draft' | 'submit' | 'coedit', editNote?: string) {
    if (!recordState) return
    if (action === 'submit' && check.probs.length > 0) {
      const nextMiss = new Set(check.probs.map((p) => p.row || p.k))
      setMissKeys(nextMiss)
      setProbsModal(check.probs)
      setStatusMsg(`還有 ${check.probs.length} 個地方要補`)
      const firstKey = check.probs[0]?.row || check.probs[0]?.k
      const targetEl = document.querySelector(`[data-field-key="${firstKey}"]`)
      if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    setBusy(true)
    setStatusMsg(action === 'submit' ? '送審中…' : action === 'coedit' ? '儲存代修中…' : '儲存中…')
    try {
      const updated = await apiCall<OpenRecordData>('saveRecord', {
        id: r.id,
        no: f.no,
        cycle: r.cycle,
        label: r.label,
        data,
        action,
        editNote: editNote || undefined,
      })
      if (draftKey) storage.set(draftKey, null)
      setRecordState(updated)
      setData(updated.data || data)
      setDirty(false)
      setMissKeys(new Set())
      setCoeditOpen(false)
      setCoeditNote('')
      setStatusMsg(
        action === 'submit' ? '已送審' : action === 'coedit' ? '已儲存代修' : '已儲存草稿',
      )
      bumpDone(action)
      toast.success(
        action === 'submit' ? '已送出審核' : action === 'coedit' ? '已儲存代修並寫入歷程' : '已儲存草稿',
      )
      void qc.invalidateQueries({ queryKey: ['myTodo'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
      void qc.invalidateQueries({ queryKey: ['reviewQueue'] })
    } catch (e) {
      const msg = formatError(e)
      setStatusMsg(msg)
      toast.error(msg)
    } finally {
      setBusy(false)
    }
  }

  async function handleReview(action: boolean | 'comment', comment: string) {
    if (!r.id) return
    if (action === false && !comment.trim()) {
      toast.error('退回時請填寫退回意見')
      return
    }
    if (action === 'comment' && !comment.trim()) {
      toast.error('請輸入留言內容')
      return
    }
    setBusy(true)
    try {
      const updated = await apiCall<OpenRecordData>('reviewRecord', r.id, action, comment.trim())
      setRecordState(updated)
      setRejectOpen(false)
      setRejectComment('')
      setCommentOpen(false)
      setCommentText('')
      if (action === 'comment') {
        bumpDone('comment')
        toast.success('已送出留言')
      } else if (action === true) {
        bumpDone('approve')
        toast.success(
          updated.rec.status === '待複核'
            ? '已審核，等待另一位管理員複核'
            : '已核可',
        )
      } else {
        toast.success('已退回')
      }
      void qc.invalidateQueries({ queryKey: ['reviewQueue'] })
      void qc.invalidateQueries({ queryKey: ['reviewHistory'] })
      void qc.invalidateQueries({ queryKey: ['myTodo'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleExport(fmt: 'PDF' | 'Word') {
    if (!r.id) return
    if (dirty) {
      toast.error('請先存檔再輸出')
      return
    }
    setBusy(true)
    setStatusMsg('輸出中，約需 10–20 秒…')
    try {
      const files = await apiCall<ExportFileItem[]>('exportRecord', r.id, fmt)
      setStatusMsg('已輸出')
      bumpDone(`export-${fmt}`)
      setFilesModal(files)
    } catch (e) {
      setStatusMsg('輸出失敗')
      toast.error(formatError(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!r.id) return
    setBusy(true)
    try {
      await apiCall('deleteRecord', r.id)
      setDeleteOpen(false)
      toast.success('已刪除')
      void qc.invalidateQueries({ queryKey: ['myTodo'] })
      onNavigate(`form/${alias}`)
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      setBusy(false)
    }
  }

  const titleMeta = f.event
    ? r.label && r.id
      ? r.label
      : '新增一筆'
    : `${r.label || ''}${r.due ? `（${r.due} 到期）` : ''}`

  // 決定底部 ActionPill 的預設展開主按鈕
  const defSubmit = !!c.edit
  const defCoedit = !defSubmit && !!c.coedit
  const defApprove = !defSubmit && !defCoedit && !!c.review
  const defComment = !defSubmit && !defCoedit && !defApprove && !!c.comment
  const defPdf = !defSubmit && !defCoedit && !defApprove && !defComment && !!c.export

  return (
    <div className="flex w-full flex-col gap-5 pb-28">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate(`form/${alias}`)}
          className="min-h-[2.75rem] cursor-pointer border-0 bg-transparent px-0 text-[1rem] text-[var(--accent)] hover:underline"
        >
          ‹ 返回紀錄列表
        </button>
        {recordState.prev && (
          <ActionPill sm>
            <ActionPillBtn
              defaultOpen
              icon={<History className="size-4" />}
              label={`看上一份（${recordState.prev.label}）`}
              onClick={() => setShowPrev(true)}
            />
          </ActionPill>
        )}
      </div>

      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="m-0 text-[1.625rem] font-bold text-[var(--ink)]">{f.name}</h2>
        <span className="text-[0.9375rem] text-[var(--mute)]">{titleMeta}</span>
        <StatusPill status={r.status} />
      </div>

      {/* 狀態橫幅 */}
      {r.status === '退回' && (
        <div className="rounded-2xl bg-[var(--coralbg)] px-5 py-3.5 text-[1rem]">
          <b className="text-[var(--coral)]">被 {r.reviewer} 退回：</b>
          {r.comment}
        </div>
      )}
      {r.status === '核可' && (
        <div className="rounded-2xl bg-[var(--okbg)] px-5 py-3.5 text-[1rem] text-[var(--ok)]">
          {r.reviewer
            ? `${r.checker ? `已由 ${r.reviewer} 審核、${r.checker} 複核` : `已由 ${r.reviewer}`} 於 ${String(r.checked || r.reviewed || '').slice(0, 16)} 核可。${r.comment ? `意見：${r.comment}` : ''}`
            : `已送出，免審核（${String(r.submitted || '').slice(0, 16)}）。`}
        </div>
      )}
      {r.status === '待複核' && (
        <div className="rounded-2xl bg-[var(--lime)] px-5 py-3.5 text-[1rem] text-[var(--accent)]">
          已由 {r.reviewer} 審核，等待另一位管理員複核。
        </div>
      )}
      {!editable && !r.status && (
        <div className="rounded-2xl bg-[var(--soft)] px-5 py-3.5 text-[1rem] text-[var(--mute)]">
          你可以檢視這張表，但不是負責填寫的人。
        </div>
      )}
      {c.coedit && !c.edit && (
        <div className="rounded-2xl bg-[var(--warnbg)] px-5 py-3 text-[0.9375rem] text-[var(--warn)]">
          管理者代修模式：可直接修改欄位內容，完成後按底部「儲存代修」，系統會自動記錄修改前後差異。
        </div>
      )}

      {/* 已送出紀錄的異常摘要 */}
      {r.status && r.status !== '草稿' && check.flags.length > 0 && (
        <div className="rounded-2xl bg-[var(--coralbg)] px-5 py-4 text-[1rem]">
          <b className="text-[var(--coral)]">
            有 {check.flags.length} 項{badWord}
          </b>
          <ul className="mt-2 mb-0 pl-5">
            {check.flags.map((fl) => (
              <li key={fl.label}>
                {fl.label}
                {fl.note ? `：${fl.note}` : <span className="text-[var(--mute)]">（未說明）</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 本機暫存還原提示 */}
      {draftOffer && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--lime)] px-5 py-3.5">
          <span className="flex-1 text-[0.9375rem]">
            這台裝置有{' '}
            {new Date(draftOffer.at).toLocaleString('zh-TW', {
              month: 'numeric',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })}{' '}
            還沒存檔的內容。
          </span>
          <ActionPill sm>
            <ActionPillBtn
              variant="primary"
              defaultOpen
              icon={<RotateCcw className="size-4" />}
              label="還原草稿"
              onClick={() => {
                setData(draftOffer.data)
                setDirty(true)
                setDraftOffer(null)
                setStatusMsg('已還原，記得存檔')
                toast.success('已還原暫存內容')
              }}
            />
            <ActionPillBtn
              variant="danger"
              icon={<X className="size-4" />}
              label="捨棄"
              onClick={() => {
                if (draftKey) storage.set(draftKey, null)
                setDraftOffer(null)
              }}
            />
          </ActionPill>
        </div>
      )}

      {/* 動態欄位內容 */}
      <DynamicFormRenderer
        schema={recordState.schema}
        data={data}
        readOnly={!editable}
        today={boot.today}
        allReq={boot.opts.allReq}
        tickAllEnabled={boot.opts.tickAll !== false}
        staff={recordState.staff}
        missKeys={missKeys}
        onChange={handleDataChange}
        onUploadFile={handleUploadFile}
      />

      {/* 審核與修改歷程時間軸 (v2.18.0) */}
      {historyList.length > 0 && (
        <section className="rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <History className="size-5 text-[var(--accent)]" />
            <h3 className="m-0 text-[1.1875rem] font-bold text-[var(--ink)]">
              審核與修改歷程（{historyList.length}）
            </h3>
          </div>
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {historyList.map((h, i) => {
              const sty = historyAccent(h.act || '')
              return (
                <li
                  key={`${h.at}-${i}`}
                  className={`rounded-xl border border-[var(--line)] border-l-4 ${sty.border} bg-[var(--bg)]/60 px-4 py-3`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[0.875rem]">
                    <span className={`rounded-full px-2.5 py-0.5 text-[0.75rem] font-bold ${sty.badge}`}>
                      {h.act}
                    </span>
                    <b className="text-[var(--ink)]">{h.by}</b>
                    {h.role && <span className="text-[var(--mute)]">（{h.role}）</span>}
                    <span className="ml-auto tabular-nums text-[0.8125rem] text-[var(--mute)]">
                      {String(h.at || '').slice(0, 16)}
                    </span>
                  </div>
                  {h.msg && (
                    <p className="mt-1.5 mb-0 whitespace-pre-wrap text-[0.9375rem] text-[var(--ink)]">
                      {h.msg}
                    </p>
                  )}
                  {h.diffs && h.diffs.length > 0 && (
                    <ul className="mt-2 mb-0 flex flex-col gap-1 pl-5 text-[0.875rem] text-[var(--mute)]">
                      {h.diffs.map((d, di) => (
                        <li key={di}>{d}</li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {/* 底部貼底工具列（Morphing Action Pill） */}
      <div className="no-print sticky bottom-0 z-20 -mx-[clamp(16px,2vw,32px)]">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-[16px] border-t border-[var(--line)] bg-[var(--bg)]/90 px-[clamp(16px,2vw,32px)] py-3 backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-3">
            {editable && check.total > 0 && (
              <div className="flex items-center gap-2.5">
                <span className="block h-2.5 w-24 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
                  <span
                    className="block h-full rounded-full bg-[var(--ok)] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </span>
                <span className="tabular-nums text-[0.9375rem] font-semibold">
                  必填 {check.done}／{check.total}
                </span>
              </div>
            )}
            {check.flags.length > 0 && (
              <span className="text-[0.875rem] font-bold text-[var(--coral)]">
                {check.flags.length} 項{badWord}
              </span>
            )}
            <span className="text-[0.875rem] text-[var(--mute)]">{statusMsg}</span>
          </div>

          {(c.del || c.export || c.review || c.comment || c.coedit || c.edit) && (
            <ActionPill>
              {c.del && (
                <ActionPillBtn
                  variant="danger"
                  disabled={busy}
                  icon={<Trash2 className="size-4" />}
                  label="刪除"
                  onClick={() => setDeleteOpen(true)}
                />
              )}
              {c.export && (
                <>
                  <ActionPillBtn
                    defaultOpen={defPdf}
                    disabled={busy}
                    doneTick={doneTicks['export-PDF']}
                    doneLabel="已輸出"
                    icon={<Download className="size-4" />}
                    label="輸出 PDF"
                    onClick={() => void handleExport('PDF')}
                  />
                  <ActionPillBtn
                    disabled={busy}
                    doneTick={doneTicks['export-Word']}
                    doneLabel="已輸出"
                    icon={<FileText className="size-4" />}
                    label="輸出 Word"
                    onClick={() => void handleExport('Word')}
                  />
                </>
              )}
              {c.comment && (
                <ActionPillBtn
                  defaultOpen={defComment}
                  disabled={busy}
                  doneTick={doneTicks.comment}
                  doneLabel="已留言"
                  icon={<MessageSquare className="size-4" />}
                  label="留言"
                  onClick={() => setCommentOpen(true)}
                />
              )}
              {c.coedit && !c.edit && (
                <ActionPillBtn
                  variant="primary"
                  defaultOpen={defCoedit}
                  disabled={busy}
                  doneTick={doneTicks.coedit}
                  doneLabel="已儲存代修"
                  icon={<PenLine className="size-4" />}
                  label="儲存代修"
                  onClick={() => {
                    if (!dirty) {
                      toast.info('尚未修改任何欄位')
                      return
                    }
                    setCoeditOpen(true)
                  }}
                />
              )}
              {c.review && (
                <>
                  <ActionPillBtn
                    variant="danger"
                    disabled={busy}
                    icon={<X className="size-4" />}
                    label="退回"
                    onClick={() => setRejectOpen(true)}
                  />
                  <ActionPillBtn
                    variant="ok"
                    defaultOpen={defApprove}
                    disabled={busy}
                    doneTick={doneTicks.approve}
                    doneLabel="已核可"
                    icon={<Check className="size-4" />}
                    label="核可"
                    onClick={() => void handleReview(true, '')}
                  />
                </>
              )}
              {c.edit && (
                <>
                  <ActionPillBtn
                    disabled={busy}
                    doneTick={doneTicks.draft}
                    doneLabel="已儲存"
                    icon={<Save className="size-4" />}
                    label="儲存草稿"
                    onClick={() => void save('draft')}
                  />
                  <ActionPillBtn
                    variant="primary"
                    defaultOpen={defSubmit}
                    disabled={busy}
                    doneTick={doneTicks.submit}
                    doneLabel="已送審"
                    icon={<Send className="size-4" />}
                    label={r.status === '送審' ? '更新並送出審核' : '送出審核'}
                    onClick={() => void save('submit')}
                  />
                </>
              )}
            </ActionPill>
          )}
        </div>
      </div>

      {/* 缺漏欄位提示彈窗 */}
      {probsModal && (
        <ModalShell title={`還有 ${probsModal.length} 個地方要補`} onClose={() => setProbsModal(null)}>
          <p className="mt-0 text-[0.9375rem] text-[var(--mute)]">
            補好之後再按「送出審核」。內容可以先按「儲存草稿」保留。
          </p>
          <ul className="my-3 flex flex-col gap-1.5 pl-5 text-[1rem]">
            {probsModal.slice(0, 10).map((p, i) => (
              <li key={i}>{p.text}</li>
            ))}
            {probsModal.length > 10 && <li>…還有 {probsModal.length - 10} 項</li>}
          </ul>
          <div className="mt-4 flex justify-end">
            <ActionBtn variant="primary" size="md" onClick={() => setProbsModal(null)}>
              去補填
            </ActionBtn>
          </div>
        </ModalShell>
      )}

      {/* 退回意見彈窗 */}
      {rejectOpen && (
        <ModalShell title="退回這份表單" onClose={() => setRejectOpen(false)}>
          <label className="flex flex-col gap-2">
            <span className="text-[1rem] font-semibold">退回意見（必填）</span>
            <textarea
              value={rejectComment}
              onChange={(e) => setRejectComment(e.target.value)}
              placeholder="請說明需要修改或補充的地方"
              className="af-textarea"
            />
          </label>
          <div className="mt-4 flex justify-end">
            <ActionPill>
              <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={() => setRejectOpen(false)} />
              <ActionPillBtn
                variant="danger"
                defaultOpen
                disabled={busy}
                icon={<X className="size-4" />}
                label="確認退回"
                onClick={() => void handleReview(false, rejectComment)}
              />
            </ActionPill>
          </div>
        </ModalShell>
      )}

      {/* 審核留言彈窗 */}
      {commentOpen && (
        <ModalShell title="新增留言" onClose={() => setCommentOpen(false)}>
          <label className="flex flex-col gap-2">
            <span className="text-[1rem] font-semibold">留言內容</span>
            <textarea
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="留給填寫人或審核主管的補充說明（不會變更審核狀態）"
              className="af-textarea"
            />
          </label>
          <div className="mt-4 flex justify-end">
            <ActionPill>
              <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={() => setCommentOpen(false)} />
              <ActionPillBtn
                variant="primary"
                defaultOpen
                disabled={busy}
                icon={<MessageSquare className="size-4" />}
                label="送出留言"
                onClick={() => void handleReview('comment', commentText)}
              />
            </ActionPill>
          </div>
        </ModalShell>
      )}

      {/* 管理者代修備註彈窗 */}
      {coeditOpen && (
        <ModalShell title="儲存管理者代修" onClose={() => setCoeditOpen(false)}>
          <label className="flex flex-col gap-2">
            <span className="text-[1rem] font-semibold">代修說明（選填）</span>
            <textarea
              value={coeditNote}
              onChange={(e) => setCoeditNote(e.target.value)}
              placeholder="例：補登遺漏數據、更正日期（系統會自動記錄修改前後的欄位差異）"
              className="af-textarea"
            />
          </label>
          <div className="mt-4 flex justify-end">
            <ActionPill>
              <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={() => setCoeditOpen(false)} />
              <ActionPillBtn
                variant="primary"
                defaultOpen
                disabled={busy}
                icon={<Save className="size-4" />}
                label="確認儲存代修"
                onClick={() => void save('coedit', coeditNote)}
              />
            </ActionPill>
          </div>
        </ModalShell>
      )}

      {/* 刪除確認彈窗 */}
      {deleteOpen && (
        <ModalShell title="刪除這份紀錄？" onClose={() => setDeleteOpen(false)}>
          <p className="mt-0 text-[1rem]">刪除後無法復原。</p>
          <div className="mt-4 flex justify-end">
            <ActionPill>
              <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={() => setDeleteOpen(false)} />
              <ActionPillBtn
                variant="danger"
                defaultOpen
                disabled={busy}
                icon={<Trash2 className="size-4" />}
                label="確認刪除"
                onClick={() => void handleDelete()}
              />
            </ActionPill>
          </div>
        </ModalShell>
      )}

      {/* 輸出結果彈窗 */}
      {filesModal && (
        <ModalShell title="已輸出" onClose={() => setFilesModal(null)}>
          <p className="mt-0 text-[0.9375rem] text-[var(--mute)]">
            檔案已存到雲端「例行表單輸出」資料夾。
          </p>
          <div className="my-4 flex flex-col gap-2">
            {filesModal.map((file) => (
              <a
                key={file.url}
                href={file.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
              >
                {file.name}
              </a>
            ))}
          </div>
          <div className="flex justify-end">
            <ActionBtn variant="primary" size="md" onClick={() => setFilesModal(null)}>
              關閉
            </ActionBtn>
          </div>
        </ModalShell>
      )}

      {/* 上一份紀錄彈窗 */}
      {showPrev && recordState.prev && (
        <ModalShell
          title={`上一份：${recordState.prev.label}（${recordState.prev.by}）`}
          wide
          onClose={() => setShowPrev(false)}
        >
          <DynamicFormRenderer
            schema={recordState.schema}
            data={recordState.prev.data}
            readOnly
            today={boot.today}
            staff={recordState.staff}
            onChange={() => undefined}
          />
        </ModalShell>
      )}
    </div>
  )
}
