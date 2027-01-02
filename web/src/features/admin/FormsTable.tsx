import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { LayoutGrid, SlidersHorizontal } from 'lucide-react'
import type { FormConfigItem } from '@/api/types'
import { TplUploadBtn } from '@/components/ui/ActionPill'
import { StatusPill } from '@/components/ui/Adaptive'
import { Ic } from '@/components/ui/kit'
import { Tips } from '@/components/ui/Tips'
import { Tag, TagPick } from '@/features/forms/Tags'

export const TPL_ACCEPT = '.doc,.docx,.odt,.xls,.xlsx,.pdf,.png,.jpg,.jpeg'

interface Acts {
  onOpen: (f: FormConfigItem) => void
  /** 改這一張的審核人 */
  onWho: (f: FormConfigItem) => void
  onBuild: (f: FormConfigItem) => void
  onUpload: (no: string, file: File) => Promise<boolean>
}

/** 正在列印：紙張的寬度和視窗不同，看不到的、還沒畫的都要先補上，印完再收掉 */
export function usePrinting(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const start = () => flushSync(() => setOn(true))
    const end = () => setOn(false)
    window.addEventListener('beforeprint', start)
    window.addEventListener('afterprint', end)
    return () => {
      window.removeEventListener('beforeprint', start)
      window.removeEventListener('afterprint', end)
    }
  }, [])
  return on
}

/**
 * 一列的按鍵佔了整列三分之二的元素，一百多列一起畫會停頓。
 * 文字每一列都先畫好（瀏覽器的頁內搜尋找得到），按鍵等那一列快捲到畫面時才畫。
 */
const wake = new WeakMap<Element, () => void>()
const seen =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(
        (list) => {
          for (const e of list) if (e.isIntersecting) wake.get(e.target)?.()
        },
        { rootMargin: '900px 0px' },
      )

/** 還沒畫按鍵時的底：同樣的膠囊和格子，寬高一樣，換上按鍵時不會移動 */
function PillHold({ onNear }: { onNear: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!seen) return onNear()
    wake.set(el, onNear)
    seen.observe(el)
    return () => seen.unobserve(el)
  }, [onNear])
  return (
    <div ref={ref} className="apill sm icos" aria-hidden="true">
      <span className="apb" />
      <span className="apb" />
      <span className="apb" />
    </div>
  )
}

/** 只有圖示的按鍵，名稱由 Tips 顯示在上方。short＝沒有滑鼠的平板直接寫在圖示下面的兩個字 */
function IconBtn({ icon, label, short, onClick }: { icon: ReactNode; label: string; short: string; onClick: () => void }) {
  return (
    <button type="button" className="apb" data-tip={label} aria-label={label} onClick={onClick}>
      <span className="apb-i" aria-hidden="true">
        <span className="apb-ic">{icon}</span>
      </span>
      <span className="apb-t">{short}</span>
    </button>
  )
}

function Names({ list }: { list: string[] }) {
  return list.map((n) => (
    <span key={n} className="nm">
      {n}
    </span>
  ))
}

const FormRow = memo(function FormRow({
  f,
  first,
  all,
  acts,
}: {
  f: FormConfigItem
  /** 一打開就看得到的列，按鍵直接畫 */
  first: boolean
  /** 列印時每一列的按鍵都要畫 */
  all: boolean
  acts: RefObject<Acts>
}) {
  const [near, setNear] = useState(first)
  const [onNear] = useState(() => () => setNear(true))

  return (
    <tr
      onClick={() => acts.current.onOpen(f)}
      className="go cursor-pointer transition hover:bg-[var(--soft)]/60"
    >
      <td>
        <div className="fc-title">
          <span className="fc-code">
            {f.item ? `${f.item}・${f.no}` : f.no}
          </span>
          <span className="fc-name" title={f.name}>
            {f.name}
          </span>
          {near ? <TagPick form={f} /> : <Tag t={f.tag} />}
        </div>
      </td>
      <td title={`${f.cycles.join('、')}${f.schedText ? `（${f.schedText}）` : ''}`}>
        <div>{f.cycles.join('、') || '—'}</div>
        {f.schedText && <div className="note text-[0.875rem] text-[var(--mute)]">{f.schedText}</div>}
      </td>
      <td>
        <StatusPill
          status={f.kai ? '凱琳連結' : f.hasSchema ? (f.ready ? '啟用' : '停用') : '尚未建立'}
        />
      </td>
      <td>
        {f.assignees.length ? (
          <div className="names" title={f.assignees.join('、')}>
            <Names list={f.assignees} />
            {f.assign?.fill && (
              <span className="ml-1 text-[0.875rem] text-[var(--mute)]">（指定）</span>
            )}
          </div>
        ) : (
          <StatusPill status="未對應" />
        )}
      </td>
      <td
        className="whoc"
        onClick={(e) => {
          e.stopPropagation()
          acts.current.onWho(f)
        }}
      >
        <button type="button" className="who-b" title="改審核人" aria-label={`改審核人，現在是${f.reviewers.join('、') || '沒有人'}`}>
          <span className="names">
            {f.reviewers.length ? <Names list={f.reviewers} /> : '選審核人'}
          </span>
          <Ic n="pen" />
        </button>
      </td>
      <td
        className="tplc text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="tpl-wrap inline-flex items-center justify-end gap-2">
          <StatusPill status={f.tpl ? '✓ 已上傳' : '未上傳'} />
          {near || all ? (
            <div className="apill sm icos">
              <TplUploadBtn
                hasTpl={!!f.tpl}
                tplName={f.tplName || ''}
                formName={f.name}
                accept={TPL_ACCEPT}
                onUpload={(file) => acts.current.onUpload(f.no, file)}
              />
              <IconBtn
                icon={<LayoutGrid />}
                label={f.hasSchema ? '編輯欄位' : '建立填寫頁'}
                short={f.hasSchema ? '欄位' : '建立'}
                onClick={() => acts.current.onBuild(f)}
              />
              <IconBtn icon={<SlidersHorizontal />} label="設定" short="設定" onClick={() => acts.current.onOpen(f)} />
            </div>
          ) : (
            <PillHold onNear={onNear} />
          )}
        </div>
      </td>
    </tr>
  )
})

/** 電腦版的表單設定清單。先畫第一屏，其餘的分批接上；打字搜尋、打開設定時，沒變的列不重畫 */
export function FormsTable({ rows, all, ...now }: { rows: FormConfigItem[]; all: boolean } & Acts) {
  const acts = useRef<Acts>(now)
  useLayoutEffect(() => {
    acts.current = now
  })

  /** 一次最多新畫幾列：剛好蓋滿第一屏 */
  const [room] = useState(() => Math.ceil(window.innerHeight / 68) + 4)
  /** 已經畫好的列；清掉搜尋時多出來的列也一樣分批 */
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set())
  let left = room
  const end = all ? -1 : rows.findIndex((f) => !done.has(f.no) && left-- <= 0)
  const show = end < 0 ? rows : rows.slice(0, end)
  // 用序號比，不能比列數：試算表有兩列序號相同時，列數永遠比較多，會停不下來
  const shown = new Set(show.map((f) => f.no))
  const settled = shown.size === done.size && [...shown].every((no) => done.has(no))
  useEffect(() => {
    if (settled) return
    const t = setTimeout(() => setDone(shown))
    return () => clearTimeout(t)
  })

  const box = useRef<HTMLDivElement>(null)

  return (
    <div id="fcl" ref={box} className="rounded-[1.375rem] bg-[var(--card)]">
      <table className="w-full border-collapse text-left text-[0.9375rem]">
        <thead>
          <tr className="border-b border-[var(--line)] bg-[var(--soft)] text-[0.875rem] text-[var(--mute)]">
            <th className="px-4 py-3">
              <div className="fc-title">
                <span className="fc-name">表單</span>
                <span className="fc-tagh">標籤</span>
              </div>
            </th>
            <th className="px-4 py-3">週期</th>
            <th className="px-4 py-3">填寫頁</th>
            <th className="px-4 py-3">填寫人</th>
            <th className="px-4 py-3">審核人</th>
            <th className="px-4 py-3 text-right">範本</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--line)]">
          {show.map((f, i) => (
            <FormRow key={f.no} f={f} first={i < room} all={all} acts={acts} />
          ))}
        </tbody>
      </table>
      <Tips box={box} />
    </div>
  )
}
