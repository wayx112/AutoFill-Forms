import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, apiCall, errorCode, formatError, storage } from '@/api/client'
import {
  approveRecord,
  COMMENT_MAX,
  commentRecord,
  deleteRecord,
  foldMarks,
  NOTE_MAX,
  saveRecord,
  sendBackRecord,
} from '@/api/flow'
import type { BootData, ExportFileItem, OpenRecordData } from '@/api/types'
import { ModalShell } from '@/components/ui/Sheet'
import { Ask, Empty, Err, Fail, Ic, jumpTo, Loading, Meter, showAt, St, useFocusPage } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { names, nowHM, periodText, stampText } from '@/lib/format'
import { merge, same } from '@/lib/merge'
import { Steps, typing } from '@/lib/steps'
import { badItems, checkItems, cleanForSubmit, isFieldShown, type RecordData } from '@/schemas/formSchema'
import { DynamicFormRenderer, type UploadedFile } from './DynamicFormRenderer'
import {
  diffCount,
  diffData,
  fixedAfterSend,
  flipWhy,
  hasWhy,
  historyOf,
  isGone,
  labelAt,
  lastSend,
  markOf,
  pendingBack,
  posOf,
  WHYS,
  withRowIds,
} from './flow'
import { KAI_DONE, KaiBox } from './KaiBox'
import { keepTyped } from './keepTyped'
import { DiffList, NoteAsk, RecordFlow } from './RecordFlow'
import { ChangesAsk } from './Undo'

export interface RecordQueryTarget {
  id?: string
  no?: string
  cycle?: string
  label?: string
  pa?: string
  isNew?: boolean
  /** 哪個院區的；沒給就是自己的院區。pa 裡面已經有了 */
  campus?: string
}

interface RecordViewProps {
  boot: BootData
  target: RecordQueryTarget
  /** 回到上一頁；沒有上一頁時去 fallback */
  onBack: (fallback: string) => void
  /** 審核頁右側：不用返回鍵，也不收起選單 */
  embedded?: boolean
  /** 核可或退回之後（審核頁用來接下一份） */
  onReviewed?: () => void
  /** 退回寫到一半時，審核頁不要換到別份 */
  onHold?: (hold: boolean) => void
  /** 整頁審核時，不用回清單就能看上一份、下一份：第幾份（從 0 開始）、共幾份 */
  step?: { at: number; n: number; go: (to: number) => void }
}

type Dialog = 'resend' | 'coedit' | 'talk' | 'del' | 'export' | 'prev' | 'drop' | 'clash' | 'changes' | null
interface Kept {
  data: RecordData
  at: number
  /** 開始填的時候後端的內容，才知道哪些格子是自己改的 */
  base?: RecordData
}
interface Marks {
  marks: Record<string, string>
  why: string
  showErr: boolean
}

const DAY_MS = 86_400_000

const savedText = (r: OpenRecordData['rec']) =>
  !r.id ? '還沒存' : r.status === '草稿' ? `草稿已存 ${stampText(r.updated)}` : ''

export function RecordView({ boot, target, onBack, embedded, onReviewed, onHold, step: near }: RecordViewProps) {
  const qc = useQueryClient()
  const [rec, setRec] = useState<OpenRecordData | null>(null)
  const [data, setData] = useState<RecordData>({})
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState('')
  const [tried, setTried] = useState(false)
  const [editing, setEditing] = useState(false)
  const [marking, setMarking] = useState<Marks | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [files, setFiles] = useState<ExportFileItem[] | null>(null)
  const [offer, setOffer] = useState<Kept | null>(null)
  /** 存檔被擋下：打開之後有別人改過這一份 */
  const [clash, setClash] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  /** 正在送審或代為修改：欄位先鎖住，免得打了字卻沒送到 */
  const [locked, setLocked] = useState(false)
  const uploading = useRef(0)
  const timer = useRef<number | null>(null)
  const latest = useRef<RecordData>({})
  latest.current = data
  /** 目前這份內容打開（或上次存好）時的樣子 */
  const opened = useRef<RecordData>({})
  const [moves] = useState(() => new Steps<RecordData>())

  const { data: fetched, error, refetch } = useQuery({
    queryKey: ['openRecord', JSON.stringify(target)],
    queryFn: () => apiCall<OpenRecordData>('openRecord', target),
    // 別人可能剛改過；進頁面一律重抓，但填到一半不會自己換掉
    staleTime: Infinity,
    gcTime: 0,
  })

  const keyOf = (r: OpenRecordData) =>
    `rf_d_${boot.who.name}_${r.rec.id || [r.form.no, r.rec.cycle, r.rec.label, ...(boot.campuses ? [r.rec.campus] : [])].join('/')}`

  /** 換成剛讀到的內容。kept、marks 是被別人先改過、重新讀取時要留著的 */
  function load(fetched: OpenRecordData, kept?: Kept | null, marks?: Marks | null) {
    const next: RecordData = { ...(fetched.data || {}) }
    if (!fetched.rec.id && fetched.can.edit) {
      fetched.schema.sections.forEach((s) =>
        s.fields.forEach((fd) => {
          if (next[fd.k] != null) return
          if (fd.auto === 'me') next[fd.k] = fd.multi ? [boot.who.name] : boot.who.name
          else if (fd.auto === 'today') next[fd.k] = boot.today
          else if (fd.auto === 'now') next[fd.k] = nowHM()
        }),
      )
    }
    setRec(fetched)
    setData(next)
    opened.current = next
    moves.clear()
    setDirty(false)
    setTried(false)
    setEditing(false)
    setMarking(marks && fetched.can.review ? stillThere(marks, fetched) : null)
    setSaved(savedText(fetched.rec))

    // 這台裝置 24 小時內填到一半、還沒存的內容
    setOffer(null)
    if (fetched.can.edit || fetched.can.coedit) {
      if (kept) storage.set(keyOf(fetched), kept)
      const mine = kept || storage.get<Kept>(keyOf(fetched))
      const upd = fetched.rec.updated ? new Date(String(fetched.rec.updated).replace(' ', 'T')).getTime() : 0
      if (mine && Date.now() - mine.at < DAY_MS && (kept || !upd || mine.at > upd)) {
        // 只放回自己改過的，別人剛存的留著
        const back = merge(mine.base || {}, mine.data, next)
        if (JSON.stringify(back) !== JSON.stringify(next)) setOffer({ data: back, at: mine.at })
      }
    } else if (kept) toast.info('這一份現在不能改了，你剛才填的沒有存進去')
  }

  useEffect(() => {
    if (fetched) load(fetched)
    // 只在重新讀取這張表時跑。日期跨過午夜也不能重來，畫面上填的會被一開始的內容蓋掉
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetched])

  useEffect(() => {
    if (!dirty) return
    const stop = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [dirty])

  const hold = !!marking && (Object.keys(marking.marks).length > 0 || !!marking.why.trim())
  useEffect(() => {
    onHold?.(hold)
    return () => onHold?.(false)
  }, [hold, onHold])

  useFocusPage(!embedded)

  const view = useMemo(() => {
    if (!rec) return null
    const hist = historyOf(rec.rec)
    const back = pendingBack(hist)
    const status = rec.rec.status || ''
    // 退回當下的內容：新版後端會給；舊版只有狀態還是「退回」時，打開的內容就是那一份
    const base = rec.base || (status === '退回' ? rec.data : null)
    const send = lastSend(hist)
    /** 退回之後到現在改過的地方 */
    const delta = rec.base && !back && send ? diffData(rec.schema, rec.base, rec.data) : []
    // 重新送審後審核的人又代為修改過：兩個人改的混在一起，填寫的人改了哪些要看歷程
    const mixed = fixedAfterSend(hist)
    const sent = mixed ? [] : delta
    const sentN = mixed ? diffCount(send?.diffs || []) : sent.length
    return { hist, back, status, base, delta, sent, sentN }
  }, [rec])

  if (error && !rec) {
    return (
      <>
        {!embedded && <BackBar onClick={() => onBack('todo')} />}
        <Fail error={error} onRetry={() => void refetch()} />
      </>
    )
  }
  if (!rec || !view) {
    return (
      <>
        {!embedded && <BackBar onClick={() => onBack('todo')} />}
        <Loading title />
      </>
    )
  }

  const { form: f, rec: r, can, schema, staff, prev } = rec
  const { hist, back, status, base, delta, sent, sentN } = view
  const alias = boot.aliases?.[f.no] || f.no
  /** 看得到不只一個院區的人，要看得出這一份是哪個院區的 */
  const campus = boot.campuses ? r.campus : ''
  const listHash = `form/${alias}${campus ? `/${campus}` : ''}`
  // 在凱琳系統做的表沒有要填的欄位，只有連結和確認
  if (f.kai && ['', KAI_DONE].includes(status)) {
    return (
      <>
        {!embedded && <BackBar onClick={() => onBack(listHash)} />}
        <div className="head">
          <h1 className="t1" tabIndex={-1}>
            {f.name}
          </h1>
          <p className="sub">
            {[
              campus,
              !f.event && r.cycle,
              f.event && !r.id ? '新的一筆' : periodText(r.label),
              !r.id && r.due && r.due !== r.label && `${periodText(r.due)}到期`,
            ]
              .filter(Boolean)
              .join('，')}
          </p>
        </div>
        <KaiBox form={f} kai={f.kai} rec={r} canFill={can.edit} canDel={can.del} onDone={() => onBack(listHash)} />
      </>
    )
  }
  const flowOn = !!boot.features?.flow
  const openStatus = ['', '草稿', '退回'].includes(status)
  // 別人被退回的表先只能看，按「接手修改」才改：一存檔，填寫人就會換成自己
  const others = status === '退回' && !!r.by && r.by !== boot.who.id
  const filling = (can.edit && openStatus && !others) || editing
  // 改別人送審中的內容一律算代為修改：狀態不變，過程留下改了哪裡
  const coedit = editing && !!can.coedit
  const checks = checkItems(schema, data, { today: boot.today, allReq: boot.opts.allReq })
  const steps = checks.filter((c) => !c.extra)
  const doneN = steps.filter((c) => c.done).length
  const left = checks.filter((c) => !c.done)
  const errs = new Map(tried ? left.map((c) => [c.pos, c.msg]) : [])
  const now = base && filling ? diffData(schema, base, data) : []
  const moved = (pos: string) => now.some((d) => d.pos === pos)
  const canTalk = !!can.comment && ['送審', '待複核', '退回'].includes(status)
  const who = names(f.reviewers || [], '主管')
  const wait = filling
    ? back
      ? '等你修改後重新送審'
      : ''
    : status === '送審'
      ? can.review
        ? '等你審核'
        : `等${who}審核`
      : status === '待複核'
        ? can.review
          ? '等你複核'
          : '等另一位管理員複核'
        : back
          ? `等${r.byName || '填寫的人'}修改後重新送審`
          : ''

  /* ---------- 填寫 ---------- */
  function change(next: RecordData) {
    if (moves.more) toast.hide() // 又改了新的，就不能「重做」了
    moves.add(latest.current, next, typing())
    put(next)
  }
  function put(next: RecordData) {
    setData(next)
    latest.current = next
    setDirty(!same(next, opened.current))
    if (timer.current) window.clearTimeout(timer.current)
    const key = keyOf(rec!)
    timer.current = window.setTimeout(() => {
      storage.set(key, { data: next, at: Date.now(), base: opened.current })
      setSaved(`已暫存在這台裝置 ${nowHM()}`)
    }, 500)
  }

  /** 上一步（again＝退錯了，再做一次）：只動這一步改過的格子，並帶到那個位置 */
  function step(again = false) {
    const cur = latest.current
    const next = again ? moves.again(cur) : moves.back(cur)
    if (!next) return
    put(next)
    const list = diffData(schema, cur, next)
    const what = list[0]?.label || ''
    toast.success(
      `${again ? '已重做' : '已回到上一步'}${what && `：${what.length > 20 ? `${what.slice(0, 20)}…` : what}`}${list.length > 1 ? `等 ${list.length} 處` : ''}`,
      moves.more ? { label: '重做', run: () => step(true) } : undefined,
    )
    const pos = list.find((d) => d.pos)?.pos
    if (pos) requestAnimationFrame(() => showAt(pos))
  }

  async function upload(k: string, list: FileList) {
    for (const file of Array.from(list)) {
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name} 超過 10 MB`)
        continue
      }
      setSaved(`上傳中：${file.name}`)
      uploading.current++
      try {
        const b64 = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader()
          fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '')
          fr.onerror = () => reject(new Error('network'))
          fr.readAsDataURL(file)
        })
        const up = await apiCall<UploadedFile>('uploadFile', { no: f.no, campus: r.campus, name: file.name, type: file.type, b64 })
        // 上傳要一段時間，這中間可能又填了別的格子，所以接在最新的內容後面
        const cur = latest.current
        change({ ...cur, [k]: [...(Array.isArray(cur[k]) ? (cur[k] as UploadedFile[]) : []), up] })
        toast.success(`已加入 ${file.name}`)
      } catch (e) {
        setSaved('有檔案沒有傳上去')
        toast.error(formatError(e))
      } finally {
        uploading.current--
      }
    }
  }

  const refreshLists = () =>
    ['myTodo', 'overview', 'reviewQueue', 'reviewHistory', 'openForm', 'myRecords'].forEach(
      (k) => void qc.invalidateQueries({ queryKey: [k] }),
    )

  async function run(job: () => Promise<OpenRecordData>, done: (u: OpenRecordData) => void) {
    setBusy(true)
    try {
      const u = await job()
      setDialog(null)
      refreshLists()
      done(u)
    } catch (e) {
      refused(e)
    } finally {
      setBusy(false)
    }
  }

  /** 後端沒有收：別人先改過、已經核可，或整份被刪掉了，就請他先看最新的內容 */
  function refused(e: unknown) {
    if (e instanceof ApiError && ['conflict', 'locked_rec'].includes(e.code)) {
      setClash(e)
      return setDialog('clash')
    }
    if (errorCode(e) === 'no_rec') {
      refreshLists()
      // 代為修改別人的那一份時不重開：重開會變成自己填的
      if (filling && !coedit) {
        setClash(e as ApiError)
        return setDialog('clash')
      }
      toast.error('這一份已經被刪掉了')
      setDialog(null)
      return embedded ? onReviewed?.() : onBack(listHash)
    }
    toast.error(formatError(e))
  }

  /** 重新讀取。填到一半的先留著，看過最新的內容再決定要不要放回來。undone＝剛剛還原了一次修改 */
  async function reload(undone = false) {
    // 整份被刪掉了：照同一期重新開一份，原本存過的也要一起放回來
    const gone = clash?.code === 'no_rec'
    const kept =
      filling && (dirty || gone) ? { data: latest.current, at: Date.now(), base: gone ? {} : opened.current } : null
    const old = keyOf(rec!)
    if (timer.current) window.clearTimeout(timer.current)
    if (kept) storage.set(old, kept)
    setBusy(true)
    try {
      // 新的一份還沒有 id，照同一期打開，會拿到別人先開的那一份
      const again = { no: f.no, campus: r.campus, ...(f.event ? { isNew: true } : { cycle: r.cycle, label: r.label }) }
      const now = await apiCall<OpenRecordData>('openRecord', gone ? again : r.id ? { id: r.id } : target)
      load(now, kept, marking)
      if (keyOf(now) !== old) storage.set(old, null)
      setClash(null)
      setDialog(null)
      refreshLists()
    } catch (e) {
      // 還原的是「開新的一份」，整份就沒有了
      if (undone && errorCode(e) === 'no_rec') {
        storage.set(old, null)
        refreshLists()
        return embedded ? onReviewed?.() : onBack(listHash)
      }
      toast.error(formatError(e))
    } finally {
      setBusy(false)
    }
  }

  async function save(action: 'draft' | 'submit' | 'coedit', note?: string) {
    if (action !== 'draft' && uploading.current) {
      setDialog(null)
      return toast.info('檔案還在上傳，傳完再送')
    }
    setLocked(action !== 'draft')
    // 新加的列先補上代號，畫面和送出的是同一份，存檔途中再改也認得出是同一列
    const sending = flowOn ? withRowIds(schema, data) : data
    if (sending !== data) {
      setData(sending)
      latest.current = sending
    }
    await run(
      () =>
        saveRecord({
          id: r.id,
          rev: r.rev,
          no: f.no,
          campus: r.campus,
          cycle: r.cycle,
          label: r.label,
          data: action === 'draft' ? sending : cleanForSubmit(schema, sending),
          action,
          note,
        }),
      (u) => {
        if (timer.current) window.clearTimeout(timer.current)
        storage.set(keyOf(rec!), null)
        // 後端這次沒帶 base 時沿用原本的，存草稿後才比對得出改了哪裡
        setRec({ ...u, base: u.base ?? (action === 'draft' ? base : u.base) })
        setOffer(null)
        opened.current = u.data || sending
        // 等後端回應時又填了別的：留在畫面上，也先暫存在這台裝置
        if (action === 'draft' && latest.current !== sending) {
          const next = keepTyped(sending, latest.current, u.data || sending)
          setData(next)
          storage.set(keyOf(u), { data: next, at: Date.now(), base: opened.current })
          setSaved(`已存 ${nowHM()}，之後填的還沒存`)
          toast.success('已存。剛剛又填的還沒存，請再存一次')
          return
        }
        setData(u.data || sending)
        setDirty(false)
        if (action === 'draft' && openStatus) {
          setEditing(false)
          setSaved(`草稿已存 ${nowHM()}`)
          toast.success('草稿已存，換一台裝置也能繼續填')
          return
        }
        moves.clear()
        setEditing(false)
        setTried(false)
        toast.success(
          action === 'draft'
            ? '已儲存修改'
            : action === 'coedit'
              ? '已儲存修改，處理過程會留下紀錄'
              : `「${f.name}」已${back ? '重新' : ''}${u.rec.status === '核可' ? '送出' : '送審'}`,
        )
        if (action === 'submit' && !embedded) onBack(listHash)
      },
    )
    setLocked(false)
  }

  function submit() {
    if (left.length) {
      setTried(true)
      requestAnimationFrame(() => {
        const box = document.getElementById('todo-left')
        box?.focus()
        box?.scrollIntoView({ block: 'center' })
      })
      return
    }
    if (back) setDialog('resend')
    else void save('submit')
  }

  function stopEditing() {
    if (timer.current) window.clearTimeout(timer.current)
    storage.set(keyOf(rec!), null)
    setData(rec!.data)
    opened.current = rec!.data
    moves.clear()
    setDirty(false)
    setTried(false)
    setEditing(false)
    setDialog(null)
    setSaved(savedText(r))
  }

  /* ---------- 審核 ---------- */
  function afterReview(u: OpenRecordData, text: string) {
    setMarking(null)
    toast.success(text)
    if (onReviewed) return onReviewed()
    setRec(u)
    setData(u.data)
    if (!embedded) onBack('review')
  }

  const approve = () =>
    run(
      () => approveRecord(r.id!, r.rev),
      (u) => afterReview(u, u.rec.status === '待複核' ? '已審核，等另一位管理員複核' : `已核可「${f.name}」`),
    )

  function sendBack() {
    const m = marking!
    const list = Object.entries(m.marks).map(([pos, text]) => ({
      ...markOf(schema, pos, text.trim()),
      label: labelAt(schema, pos, data),
    }))
    const empty = Object.keys(m.marks).find((pos) => !m.marks[pos].trim())
    if (empty || (!list.length && !m.why.trim())) {
      setMarking({ ...m, showErr: true })
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(
          empty ? `[data-mark="${CSS.escape(empty)}"]` : '#back-why',
        )
        el?.focus({ preventScroll: true })
        el?.scrollIntoView({ block: 'center' })
      })
      return
    }
    if (!flowOn && foldMarks(m.why.trim(), list).length > COMMENT_MAX) {
      toast.error(`退回意見合起來超過 ${COMMENT_MAX} 字，請寫短一點`)
      return
    }
    void run(
      () => sendBackRecord(r.id!, m.why.trim(), list, flowOn, r.rev),
      (u) => afterReview(u, `已退回給${r.byName}${list.length ? '，對方會看到你標的地方' : ''}`),
    )
  }

  async function exportAs(fmt: 'PDF' | 'Word') {
    setBusy(true)
    try {
      setFiles(await apiCall<ExportFileItem[]>('exportRecord', r.id, fmt))
      setDialog(null)
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await deleteRecord(r.id!, r.rev)
      storage.set(keyOf(rec!), null)
      refreshLists()
      toast.success('已刪除')
      onBack(listHash)
    } catch (e) {
      refused(e)
      setBusy(false)
    }
  }

  /* ---------- 畫面 ---------- */
  const reviewing = can.review && !filling
  const flags = !filling && !marking ? badItems(schema, rec.data) : []
  const cycle = f.event ? '' : r.cycle || ''
  const dueText = filling && r.due && r.due !== r.label && openStatus ? `${periodText(r.due)}到期` : ''
  const sub = [
    campus,
    cycle,
    f.event && !r.id ? '新的一筆' : periodText(r.label),
    filling ? dueText : r.byName && `${r.byName}填寫`,
  ].filter(Boolean)
  const flowTitle = !filling
    ? sentN && reviewing
      ? `${lastSend(hist)?.by || ''}改了 ${sentN} 處，重新送審`
      : '處理過程'
    : back
      ? `${back.by}退回，請修改${back.marks?.length ? ` ${back.marks.length} 處` : ''}`
      : '處理過程'
  const sendWord = back ? '重新送審' : openStatus ? '送審' : '更新並送審'

  const stepBtn = (
    <button
      type="button"
      className="btn step"
      aria-label="上一步"
      title="上一步"
      disabled={busy || !moves.size}
      onClick={() => step()}
    >
      <Ic n="undo" />
    </button>
  )
  const fillActs = coedit ? (
    <button type="button" className="btn go" disabled={busy || !dirty} onClick={() => setDialog('coedit')}>
      儲存修改
    </button>
  ) : (
    <>
      <button type="button" className="btn" disabled={busy} onClick={() => void save('draft')}>
        {openStatus ? '存草稿' : '儲存修改'}
      </button>
      <button type="button" className="btn go" disabled={busy} onClick={submit}>
        {busy ? '傳送中…' : sendWord}
      </button>
    </>
  )
  const progress = (
    <>
      {steps.length ? (
        <>
          必填 <span className="whitespace-nowrap">{`${doneN}／${steps.length}`}</span>
        </>
      ) : (
        '沒有必填'
      )}
      {steps.length > 0 && <Meter done={doneN} total={steps.length} />}
    </>
  )

  const tools = (
    <>
      {prev && filling && (
        <button type="button" className="btn quiet" onClick={() => setDialog('prev')}>
          看上一份
        </button>
      )}
      {!filling && !marking && (can.edit || can.coedit) && (
        <button type="button" className="btn quiet" onClick={() => setEditing(true)}>
          <Ic n="pen" />
          {can.coedit ? '代為修改' : others ? '接手修改' : '修改'}
        </button>
      )}
      {!filling && !marking && can.export && (
        <button type="button" className="btn quiet" onClick={() => setDialog('export')}>
          <Ic n="down" />
          輸出
        </button>
      )}
      {can.del && !marking && (!filling || !!r.id) && !editing && (
        <button type="button" className="btn quiet warn" onClick={() => setDialog('del')}>
          刪除
        </button>
      )}
    </>
  )

  const body = (
    <DynamicFormRenderer
      schema={schema}
      data={data}
      readOnly={!filling}
      flat={embedded}
      today={boot.today}
      allReq={boot.opts.allReq}
      tickAllEnabled={boot.opts.tickAll !== false}
      staff={staff}
      errs={errs}
      notes={new Map(back?.marks?.map((m) => [posOf(m), { by: back.by || '', text: m.text }]) || [])}
      changed={new Set(!filling ? delta.map((d) => d.pos || '') : [])}
      marking={
        marking
          ? {
              marks: marking.marks,
              showErr: marking.showErr,
              onToggle: (pos) => {
                const marks = { ...marking.marks }
                const on = !(pos in marks)
                if (on) marks[pos] = ''
                else delete marks[pos]
                setMarking({ ...marking, marks })
                if (on) {
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>(`[data-mark="${CSS.escape(pos)}"]`)
                      ?.focus({ preventScroll: true }),
                  )
                }
              },
              onText: (pos, text) => setMarking({ ...marking, marks: { ...marking.marks, [pos]: text } }),
            }
          : undefined
      }
      onChange={change}
      onUploadFile={upload}
    />
  )

  const main = (
    <>
      {marking ? (
        <section className="card flow">
          <h2 className="t2" id="back-title" tabIndex={-1}>
            退回給{r.byName}
          </h2>
          <p style={{ margin: 0 }}>往下看內容，在有問題的地方按「要改這裡」，寫要改什麼。</p>
          <label className="lab" htmlFor="back-why" style={{ marginTop: 14 }}>
            整體說明<small>可以不填</small>
          </label>
          <textarea
            id="back-why"
            className="in low"
            maxLength={500}
            value={marking.why}
            onChange={(e) => setMarking({ ...marking, why: e.target.value })}
          />
          <div className="acts whys" role="group" aria-label="常用的退回原因">
            {WHYS.map((w) => (
              <button
                key={w}
                type="button"
                className="btn sm"
                aria-pressed={hasWhy(marking.why, w)}
                onClick={() => setMarking({ ...marking, why: flipWhy(marking.why, w) })}
              >
                {w}
              </button>
            ))}
          </div>
          {marking.showErr && !Object.keys(marking.marks).length && !marking.why.trim() && (
            <Err>請標出要改的地方，或寫整體說明</Err>
          )}
        </section>
      ) : (
        hist.length > 0 && (
          <RecordFlow
            title={flowTitle}
            schema={schema}
            data={data}
            hist={hist}
            wait={wait}
            sentDiffs={filling ? undefined : sent}
            markState={
              filling && base
                ? (pos) =>
                    moved(pos)
                      ? { done: true, text: '已修改' }
                      : { done: false, text: isGone(schema, pos, data) ? '現在不用填' : '還沒改' }
                : undefined
            }
            onJump={(pos) => jumpTo(pos, !filling)}
            onTalk={canTalk ? () => setDialog('talk') : undefined}
          />
        )
      )}

      {flags.map((t) => (
        <p key={t} className="st bad long" style={{ margin: '0 2px 10px', display: 'flex' }}>
          <Ic n="warn" />
          <span>異常：{t}</span>
        </p>
      ))}

      {!can.edit && !can.coedit && !r.id && (
        <Empty title="這一期還沒有人填">你可以看這張表的內容，但不是負責填寫的人。</Empty>
      )}

      {offer && (can.edit || can.coedit) && (
        <div className="card offer">
          <span>
            這台裝置有 {new Date(offer.at).getHours()}:{String(new Date(offer.at).getMinutes()).padStart(2, '0')}{' '}
            填到一半、還沒存的內容。
          </span>
          <div className="acts">
            <button
              type="button"
              className="btn"
              onClick={() => {
                storage.set(keyOf(rec), null)
                setOffer(null)
              }}
            >
              不用了
            </button>
            <button
              type="button"
              className="btn go"
              onClick={() => {
                if (!openStatus || others) setEditing(true)
                change(offer.data)
                setOffer(null)
                toast.success('已接回上次的內容，記得存檔')
              }}
            >
              接著填
            </button>
          </div>
        </div>
      )}

      {filling && tried && left.length > 0 && (
        <div className="card sum" id="todo-left" tabIndex={-1} role="alert">
          <b>
            <Ic n="warn" />
            還有 {left.length} 項要補，才能送審
          </b>
          <ul>
            {left.slice(0, 6).map((x, i) => (
              <li key={`${x.pos}-${i}`}>
                <button type="button" onClick={() => jumpTo(x.pos)}>
                  {x.text.length > 24 ? `${x.text.slice(0, 24)}…` : x.text}（{x.msg}）
                </button>
              </li>
            ))}
          </ul>
          {left.length > 6 && <p className="sub">另外還有 {left.length - 6} 項</p>}
        </div>
      )}

      <div inert={locked}>{body}</div>
    </>
  )

  const head = (
    <div className="head">
      <h1 className="t1" tabIndex={-1}>
        {f.name}
      </h1>
      <p className="sub">
        {[...sub, filling && saved].filter(Boolean).join('，')}
        {!filling && !!r.id && (
          <>
            {'　'}
            <St s={status} />
            {status === '核可' && !r.reviewer && '　免審核'}
          </>
        )}
        {boot.features?.undo && !!r.id && !editing && !marking && (
          <>
            <span className="gap"> </span>
            <button type="button" className="btn sm" onClick={() => setDialog('changes')}>
              修改紀錄
            </button>
          </>
        )}
      </p>
      {embedded && <div className="acts">{tools}</div>}
    </div>
  )

  return (
    <>
      {!embedded && (
        <div className="fillbar">
          {editing ? (
            <button
              type="button"
              className="btn quiet"
              onClick={() => (dirty ? setDialog('drop') : stopEditing())}
            >
              <Ic n="x" />
              不改了
            </button>
          ) : marking ? (
            <span />
          ) : (
            <button type="button" className="btn quiet" onClick={() => onBack(reviewing ? 'review' : listHash)}>
              <Ic n="back" />
              返回
            </button>
          )}
          <div className="acts">{tools}</div>
        </div>
      )}
      {head}
      {embedded && editing && (
        <div className="acts" style={{ marginBottom: 14 }}>
          <button type="button" className="btn" onClick={() => (dirty ? setDialog('drop') : stopEditing())}>
            不改了
          </button>
        </div>
      )}

      {filling && !embedded ? (
        <div className="two">
          <div>{main}</div>
          <aside className="card panel" aria-label="填寫進度">
            <div className="tabular-nums">{progress}</div>
            <ol>
              {schema.sections.map((s, i) => {
                const mine = checks.filter((c) => c.si === i)
                const lack = mine.filter((c) => !c.done).length
                if (!s.fields.some((x) => isFieldShown(x, data))) return null
                return (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => document.getElementById(`sec-${i}`)?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      <span>{s.title}</span>
                      {lack ? (
                        <span className="note">差 {lack} 項</span>
                      ) : mine.length ? (
                        <span className="st ok">
                          <Ic n="ok" />
                          <span className="sr-only">完成</span>
                        </span>
                      ) : (
                        <span className="note">選填</span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ol>
            <div className="acts">
              {stepBtn}
              {fillActs}
            </div>
          </aside>
        </div>
      ) : (
        main
      )}

      {filling && (
        <div className={`act ${embedded ? '' : 'm'}`}>
          <div className="grow">{progress}</div>
          <div className="acts">
            {stepBtn}
            {fillActs}
          </div>
        </div>
      )}
      {marking && (
        <div className="act">
          <span className="grow">標了 {Object.keys(marking.marks).length} 處</span>
          <button type="button" className="btn" disabled={busy} onClick={() => setMarking(null)}>
            取消
          </button>
          <button type="button" className="btn go" disabled={busy} onClick={sendBack}>
            退回給{r.byName}
          </button>
        </div>
      )}
      {reviewing && !marking && (
        <div className="act">
          {near && near.n > 1 && (
            <span className="near">
              <button
                type="button"
                className="btn step"
                aria-label="上一份"
                disabled={busy || !near.at}
                onClick={() => near.go(near.at - 1)}
              >
                <Ic n="back" />
              </button>
              <span>
                {near.at + 1}／{near.n}
              </span>
              <button
                type="button"
                className="btn step"
                aria-label="下一份"
                disabled={busy || near.at === near.n - 1}
                onClick={() => near.go(near.at + 1)}
              >
                <Ic n="go" />
              </button>
            </span>
          )}
          <span className="grow">
            <span className="w-only block truncate text-[var(--mute)]">
              {r.byName}，{f.name}
            </span>
          </span>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              setMarking({ marks: {}, why: '', showErr: false })
              requestAnimationFrame(() => {
                const el = document.getElementById('back-title')
                el?.focus({ preventScroll: true })
                el?.scrollIntoView({ block: 'center' })
              })
            }}
          >
            退回
          </button>
          <button type="button" className="btn go" disabled={busy} onClick={() => void approve()}>
            {busy ? '傳送中…' : status === '待複核' ? '複核通過' : '核可'}
          </button>
        </div>
      )}

      {dialog === 'resend' && (() => {
        const stay = base
          ? (back?.marks || []).map(posOf).filter((pos) => !moved(pos) && !isGone(schema, pos, data))
          : []
        return (
          <NoteAsk
            title="重新送審"
            label="給審核人的說明"
            tag={stay.length ? '必填' : '可以不填'}
            must={stay.length ? '請寫為什麼不用改' : undefined}
            max={NOTE_MAX}
            ok="確認送審"
            cancel="繼續修改"
            busy={busy}
            onClose={() => setDialog(null)}
            onOk={(text) => void save('submit', text)}
          >
            {base &&
              (now.length ? (
                <>
                  <p className="sub">這次改了 {now.length} 處{flowOn ? '，審核的人會直接看到這些' : ''}。</p>
                  <DiffList list={now} />
                </>
              ) : (
                <p className="sub">內容和退回時一樣，還沒有改。</p>
              ))}
            {stay.length > 0 && (
              <Err>
                「{stay.map((pos) => labelAt(schema, pos, data)).join('」「')}」還沒改。不用改的話，請說明原因。
              </Err>
            )}
          </NoteAsk>
        )
      })()}

      {dialog === 'coedit' && (
        <NoteAsk
          title="儲存代為修改的內容"
          label="說明"
          tag="可以不填"
          max={NOTE_MAX}
          ok="儲存"
          busy={busy}
          hint={`${r.byName}會在處理過程看到你改了哪裡。`}
          onClose={() => setDialog(null)}
          onOk={(text) => void save('coedit', text)}
        />
      )}

      {dialog === 'talk' && (
        <NoteAsk
          title="留言"
          label="想說的話"
          tag="雙方都看得到"
          must="還沒寫內容"
          max={COMMENT_MAX}
          ok="留言"
          busy={busy}
          hint="只是留言，不會退回，也不會送審。"
          onClose={() => setDialog(null)}
          onOk={(text) =>
            void run(
              () => commentRecord(r.id!, text, r.rev),
              (u) => {
                // 只更新過程，填到一半的內容不動。版本也留原本的：畫面上還是舊內容，換了就看不出別人改過
                setRec({ ...rec, rec: { ...u.rec, rev: r.rev }, can: u.can })
                toast.success('留言已送出')
              },
            )
          }
        />
      )}

      {dialog === 'clash' && clash && (
        <Ask
          title={
            clash.code === 'no_rec'
              ? '這一份被別人刪掉了'
              : clash.code === 'conflict'
                ? '這一份剛剛有人改過'
                : '這一份不能再改了'
          }
          onClose={() => setDialog(null)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                先不要
              </button>
              <button type="button" className="btn go" disabled={busy} onClick={() => void reload()}>
                {busy ? '讀取中…' : clash.code === 'no_rec' ? '重新開一份' : '看最新的內容'}
              </button>
            </>
          }
        >
          <p className="sub">
            {clash.code === 'no_rec'
              ? '所以這次沒有存。你填的還在，可以重新開一份再放回去。'
              : clash.detail?.by
              ? `${clash.detail.by}在 ${stampText(clash.detail.at)} 改過，所以這次沒有存。`
              : formatError(clash)}
          </p>
          {filling && clash.code === 'no_rec' ? (
            <p className="sub">重新開好後按「接著填」，再存一次就好。</p>
          ) : filling && dirty && (
            <p className="sub">
              你填的會先留在這台裝置。看過最新的內容後，按「接著填」會放回你改過的地方，對方改的其他地方也會留著。
            </p>
          )}
        </Ask>
      )}

      {dialog === 'drop' && (
        <Ask
          title="不要這次的修改？"
          onClose={() => setDialog(null)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                繼續修改
              </button>
              <button type="button" className="btn warn" onClick={stopEditing}>
                不要修改
              </button>
            </>
          }
        >
          <p className="sub">內容會回到上次存的樣子。</p>
        </Ask>
      )}

      {dialog === 'del' && (
        <Ask
          title="刪除這份紀錄？"
          onClose={() => setDialog(null)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button type="button" className="btn warn" disabled={busy} onClick={() => void remove()}>
                {busy ? '刪除中…' : '刪除'}
              </button>
            </>
          }
        >
          <p className="sub">
            「{f.name}」{periodText(r.label)}。
            {boot.features?.undo ? '刪除後要救回來，請系統管理員到「操作紀錄」還原。' : '刪除後不能復原。'}
          </p>
        </Ask>
      )}

      {dialog === 'changes' && r.id && (
        <ChangesAsk
          id={r.id}
          onClose={() => setDialog(null)}
          onUndone={() => {
            setDialog(null)
            void reload(true)
          }}
        />
      )}

      {dialog === 'export' && (
        <Ask
          title="輸出"
          onClose={() => setDialog(null)}
          foot={
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => void exportAs('Word')}>
                Word
              </button>
              <button type="button" className="btn go" disabled={busy} onClick={() => void exportAs('PDF')}>
                PDF
              </button>
            </>
          }
        >
          <p className="sub">{busy ? '輸出中，大約要 10 到 20 秒…' : '要輸出成哪一種檔案？'}</p>
        </Ask>
      )}

      {files && <FilesAsk files={files} onClose={() => setFiles(null)} />}

      {dialog === 'prev' && prev && (
        <ModalShell title={`上一份：${periodText(prev.label)}，${prev.by}填寫`} wide onClose={() => setDialog(null)}>
          <DynamicFormRenderer
            schema={schema}
            data={prev.data}
            readOnly
            flat
            today={boot.today}
            staff={staff}
            onChange={() => undefined}
          />
        </ModalShell>
      )}
    </>
  )
}

/** 重新讀取後，標過的地方如果不在了，寫好的意見併進整體說明，不要不見 */
function stillThere(m: Marks, o: OpenRecordData): Marks {
  const gone = Object.keys(m.marks).filter((pos) => isGone(o.schema, pos, o.data))
  return {
    ...m,
    marks: Object.fromEntries(Object.entries(m.marks).filter(([pos]) => !gone.includes(pos))),
    why: [m.why, ...gone.map((pos) => m.marks[pos])].filter((t) => t.trim()).join('\n'),
  }
}

export function BackBar({
  onClick,
  label = '返回',
  phone,
  children,
}: {
  onClick: () => void
  label?: string
  /** 只有手機才有 */
  phone?: boolean
  /** 右邊的按鍵 */
  children?: ReactNode
}) {
  return (
    <div className={phone ? 'fillbar m-only' : 'fillbar'}>
      <button type="button" className="btn quiet" onClick={onClick}>
        <Ic n="back" />
        {label}
      </button>
      {children}
    </div>
  )
}

export function FilesAsk({ files, onClose }: { files: ExportFileItem[]; onClose: () => void }) {
  return (
    <Ask
      title="已輸出"
      onClose={onClose}
      foot={
        <button type="button" className="btn go" onClick={onClose}>
          關閉
        </button>
      }
    >
      <p className="sub">檔案已存到雲端「例行表單輸出」資料夾。</p>
      <ul className="lst">
        {files.map((x) => (
          <li key={x.url}>
            <a className="link" href={x.url} target="_blank" rel="noopener noreferrer">
              {x.name}
            </a>
          </li>
        ))}
      </ul>
    </Ask>
  )
}
