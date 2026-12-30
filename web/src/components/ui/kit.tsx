import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { formatError } from '@/api/client'
import { fadeAway, fadeNext } from '@/lib/motion'
import { useBodyScrollLock } from './Adaptive'

/** 新版畫面的共用小元件：圖示、狀態字、清單列、篩選膠囊、對話框。樣式在 styles/ui.css。 */

const P = {
  home: 'M3.5 10.5 12 3.5l8.5 7V20a.5.5 0 0 1-.5.5h-5.5v-6h-5v6H4a.5.5 0 0 1-.5-.5Z',
  forms: 'M6 3.5h8.5L19 8v12.5H6ZM14 3.5V8.5h5M9 13h7M9 16.5h5',
  review: 'M8.5 5H5.5v15.5h13V5h-3M8.5 3.5h7v3.5h-7ZM8.5 13.5l2.5 2.5 4.5-5',
  overview: 'M4 4v16h16.5M8.5 16v-4M13 16V7M17.5 16v-6.5',
  admin: 'M4 7h9M17.5 7H20M4 17h2.5M11 17h9M13 4.8h4.5v4.4H13ZM6.5 14.8H11v4.4H6.5Z',
  go: 'm9 5.5 6.5 6.5L9 18.5',
  back: 'M15 5.5 8.5 12l6.5 6.5',
  ok: 'm5 12.5 4.5 4.5L19 7.5',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  warn: 'M12 7.5v5.5M12 16.5v.1M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
  clock: 'M12 7.5V12l3 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
  undo: 'M9 14.5 4.5 10 9 5.5M4.5 10H15a4.5 4.5 0 0 1 0 9h-3',
  pen: 'M4.5 19.5l1-4L16 5l3 3L8.5 18.5ZM14 7l3 3',
  up: 'M12 19V5.5M6.5 11 12 5.5l5.5 5.5',
  down: 'M12 5v12.5M6.5 12l5.5 5.5 5.5-5.5M5 20.5h14',
  chat: 'M5 5h14v10.5h-7.5L7.5 19v-3.5H5Z',
  find: 'M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 15l5 5',
  plus: 'M12 5v14M5 12h14',
  folder: 'M3.5 18V6.5A1.5 1.5 0 0 1 5 5h4.2l2.3 2.7H19a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18Z',
  tag: 'M4 5.2A1.2 1.2 0 0 1 5.2 4h6.1a1.8 1.8 0 0 1 1.3.5l7 7a1.5 1.5 0 0 1 0 2.1l-6 6a1.5 1.5 0 0 1-2.1 0l-7-7a1.8 1.8 0 0 1-.5-1.3ZM8.4 8.4v.1',
  trash: 'M5 7h14M9.5 7V4.5h5V7M7 7l.8 13h8.4L17 7M10.5 10.5v6M13.5 10.5v6',
} as const
export type IcName = keyof typeof P

/** 選中時的實心圖示，拆成一塊一塊：[路徑, class]。cut 是挖空的線；class 決定切換時怎麼動（motion.css） */
const SOLID = {
  home: [
    ['M12 3.2 3.2 10.3v9.2A1.3 1.3 0 0 0 4.5 20.8h4.7v-6h5.6v6h4.7a1.3 1.3 0 0 0 1.3-1.3v-9.2Z', 'house'],
  ],
  forms: [
    ['M7 3.2h7.2L19.2 8.2v11.1a1.5 1.5 0 0 1-1.5 1.5H7a1.5 1.5 0 0 1-1.5-1.5V4.7A1.5 1.5 0 0 1 7 3.2Z'],
    ['M9 12.7h6.7', 'cut ink'],
    ['M9 16.4h4.5', 'cut ink'],
  ],
  review: [
    [
      'M9 3h6a1 1 0 0 1 1 1v.8h1.5A1.5 1.5 0 0 1 19 6.3v13a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.3v-13a1.5 1.5 0 0 1 1.5-1.5H8V4a1 1 0 0 1 1-1Z',
    ],
    ['M8.7 13.2l2.4 2.4 4.3-4.7', 'cut ink'],
  ],
  overview: [
    ['M4.2 12.5h2.6a.7.7 0 0 1 .7.7v6.6a.7.7 0 0 1-.7.7H4.2a.7.7 0 0 1-.7-.7v-6.6a.7.7 0 0 1 .7-.7Z', 'bar'],
    ['M10.7 4h2.6a.7.7 0 0 1 .7.7v15.1a.7.7 0 0 1-.7.7h-2.6a.7.7 0 0 1-.7-.7V4.7a.7.7 0 0 1 .7-.7Z', 'bar'],
    ['M17.2 8.8h2.6a.7.7 0 0 1 .7.7v10.3a.7.7 0 0 1-.7.7h-2.6a.7.7 0 0 1-.7-.7V9.5a.7.7 0 0 1 .7-.7Z', 'bar'],
  ],
  admin: [
    ['M4 7h16M4 17h16'],
    ['M15.25 4.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z', 'knob'],
    ['M8.75 14.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z', 'knob back'],
  ],
} as const satisfies Record<string, readonly (readonly [d: string, cls?: string])[]>
export type NavName = keyof typeof SOLID

export function Ic({ n }: { n: IcName }) {
  return (
    <svg className="u-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path d={P[n]} />
    </svg>
  )
}

/** 主選單圖示：線條版和實心版都畫，由 aria-current 決定顯示哪一個 */
export function NavIc({ n }: { n: NavName }) {
  return (
    <span className="nic">
      <svg className="u-svg li" viewBox="0 0 24 24" aria-hidden="true">
        <path d={P[n]} />
      </svg>
      <svg className="u-svg so" viewBox="0 0 24 24" aria-hidden="true">
        {SOLID[n].map(([d, cls]) => (
          <path key={d} d={d} className={cls} pathLength={cls?.startsWith('cut') ? 1 : undefined} />
        ))}
      </svg>
    </span>
  )
}

/* ---------- 狀態 ---------- */
const STATUS_WORD: Record<string, string> = { 送審: '待審核', 核可: '已核可', '': '未填' }
const STATUS_LOOK: Record<string, [string, IcName?]> = {
  退回: ['bad', 'undo'],
  逾期: ['bad', 'clock'],
  草稿: ['now', 'pen'],
  待審核: ['now', 'clock'],
  待複核: ['now', 'clock'],
  已核可: ['ok', 'ok'],
  今天到期: ['now', 'clock'],
  未指派: ['bad', 'warn'],
}
/** 後端狀態換成畫面用的白話 */
export const statusWord = (s?: string) => STATUS_WORD[s || ''] ?? s ?? ''

export function St({ s }: { s?: string }) {
  const text = statusWord(s)
  const [tone, icon] = STATUS_LOOK[text.split(' ')[0]] || ['']
  return (
    <span className={`st ${tone}`}>
      {icon && <Ic n={icon} />}
      {text}
    </span>
  )
}

/* ---------- 清單 ---------- */
export function Row({
  title,
  info,
  children,
  current,
  href,
  onClick,
  side,
}: {
  title: ReactNode
  info?: ReactNode
  /** 名稱下面的一行，例如退回的意見 */
  children?: ReactNode
  current?: boolean
  /** 開新分頁的連結 */
  href?: string
  /** 沒有給（也沒有 href）就只是一行資料，不能點 */
  onClick?: () => void
  /** 右邊另外一顆按鍵，取代箭頭；點其他地方還是打開這一列 */
  side?: ReactNode
}) {
  if (href)
    return (
      <li>
        <a className="lrow" href={href} target="_blank" rel="noopener noreferrer">
          <b>{title}</b>
          <span className="info">{info}</span>
          {children}
          <span className="chev">
            <Ic n="go" />
          </span>
        </a>
      </li>
    )
  if (!onClick)
    return (
      <li>
        <div className="lrow still">
          <b>{title}</b>
          <span className="info">{info}</span>
          {children}
        </div>
      </li>
    )
  return (
    <li className={side ? 'sided' : undefined}>
      <button type="button" className="lrow" aria-current={current || undefined} onClick={onClick}>
        <b>{title}</b>
        <span className="info">{info}</span>
        {children}
        {!side && (
          <span className="chev">
            <Ic n="go" />
          </span>
        )}
      </button>
      {side}
    </li>
  )
}

export function Group({ title, n, children }: { title: string; n?: number; children: ReactNode }) {
  return (
    <section className="grp">
      <h2 className="t2">
        {title}
        {n != null && <span>{n}</span>}
      </h2>
      <ul className="rows card">{children}</ul>
    </section>
  )
}

/** 選中的那一格 */
const PICKED = '[aria-current=page], [aria-pressed=true], .opt:has(:checked)'

/** 選中的膠囊：量出選中那一格離四邊多遠，交給 CSS（ui.css 的 .slide），換選項時才能滑過去 */
export function useSlide<T extends HTMLElement>(fit?: (box: T) => void) {
  const ref = useRef<T>(null)
  const went = useRef(-1e4)
  const put = useCallback((move: boolean) => {
    const box = ref.current
    // 手指正在拖，位置由手指決定
    if (!box || 'drag' in box.dataset) return
    fit?.(box)
    const on = box.querySelector<HTMLElement>(PICKED)
    // 沒有顯示（例如手機上的左選單）就先不畫，等顯示時直接出現在正確位置
    box.toggleAttribute('data-on', !!on?.offsetWidth)
    if (!on?.offsetWidth) return
    const l = on.offsetLeft
    const t = on.offsetTop
    const old = parseFloat(box.style.getPropertyValue('--l')) + parseFloat(box.style.getPropertyValue('--t'))
    // 前面那一邊走得快、後面那一邊跟上來
    if (move && l + t !== old) {
      box.dataset.go = l + t > old ? 'next' : 'prev'
      if (old >= 0) went.current = performance.now()
    }
    // 只是大小變了就直接對齊；剛按下去還在滑的（例如改字體大小），讓它滑完
    if (!move && performance.now() - went.current > 500) box.dataset.go = ''
    box.style.setProperty('--l', `${l}px`)
    box.style.setProperty('--t', `${t}px`)
    box.style.setProperty('--w', `${on.offsetWidth}px`)
    box.style.setProperty('--r', `${box.clientWidth - l - on.offsetWidth}px`)
    box.style.setProperty('--b', `${box.clientHeight - t - on.offsetHeight}px`)
  }, [fit])
  useLayoutEffect(() => put(true))
  useEffect(() => {
    const ro = new ResizeObserver(() => put(false))
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [put])
  return ref
}

/**
 * 按著膠囊左右拖：膠囊緊跟著手指，放開時選那一格。搭配 useSlide，每個子元素是一格、每格一樣寬。
 * 拖的時候每一格畫面直接寫位置，不靠 CSS 的 transition，才不會慢半拍。
 */
export function useDrag(ref: RefObject<HTMLElement | null>, onPick: (index: number) => void) {
  /** x＝手指、off＝膠囊中心離手指還有多遠（剛按下時會很快歸零）、v＝手指的速度（px/ms） */
  const grab = useRef<{ id: number; x: number; t: number; v: number; off: number; to: number; raf: number } | null>(null)
  const dragged = useRef(false)

  const centers = (box: HTMLElement) => ([...box.children] as HTMLElement[]).map((c) => c.offsetLeft + c.offsetWidth / 2)
  const nearest = (all: number[], x: number) =>
    all.reduce((best, c, i) => (Math.abs(c - x) < Math.abs(all[best] - x) ? i : best), 0)

  function draw(box: HTMLElement) {
    const g = grab.current!
    const all = centers(box)
    const mid = Math.min(Math.max(g.x - box.getBoundingClientRect().left + g.off, all[0]), all[all.length - 1])
    box.style.setProperty('--l', `${mid - (box.children[0] as HTMLElement).offsetWidth / 2}px`)
    const to = nearest(all, mid)
    if (to === g.to) return
    g.to = to
    ;[...box.children].forEach((c, i) => c.toggleAttribute('data-near', i === to))
  }

  function follow(e: ReactPointerEvent) {
    const g = grab.current
    const box = ref.current
    if (!g || !box || e.pointerId !== g.id) return
    if (g.to < 0) {
      if (Math.abs(e.clientX - g.x) < 4) return
      box.setPointerCapture(g.id)
      box.dataset.drag = ''
      const l = parseFloat(box.style.getPropertyValue('--l')) + (box.children[0] as HTMLElement).offsetWidth / 2
      g.off = l - (e.clientX - box.getBoundingClientRect().left)
      let then = performance.now()
      const close = (now: number) => {
        g.off *= Math.exp(-(now - then) / 40)
        then = now
        if (Math.abs(g.off) < 0.5) g.off = 0
        draw(box)
        if (g.off) g.raf = requestAnimationFrame(close)
      }
      g.raf = requestAnimationFrame(close)
    }
    if (e.timeStamp > g.t) g.v = (e.clientX - g.x) / (e.timeStamp - g.t)
    g.x = e.clientX
    g.t = e.timeStamp
    draw(box)
  }

  function drop(e: ReactPointerEvent, done: boolean) {
    const g = grab.current
    const box = ref.current
    if (!g || e.pointerId !== g.id) return
    grab.current = null
    cancelAnimationFrame(g.raf)
    if (g.to < 0 || !box) return
    const cells = [...box.children] as HTMLElement[]
    const was = cells.findIndex((c) => c.matches(PICKED))
    // 放開前還在滑的話，往那個方向多算一點，最多不到半格
    const half = cells[0].offsetWidth * 0.45
    const flick = e.timeStamp - g.t < 60 ? Math.min(Math.max(g.v * 70, -half), half) : 0
    const to = done ? nearest(centers(box), g.x - box.getBoundingClientRect().left + flick) : was
    delete box.dataset.drag
    // 不是空的，放開後才會滑進那一格（剛開頁時是空的，直接對齊）
    box.dataset.go = 'next'
    const calm = () => cells.forEach((c) => c.removeAttribute('data-near'))
    // 放開後瀏覽器還會補一次點擊，不要算
    dragged.current = true
    setTimeout(() => (dragged.current = false), 60)
    if (cells[to]) box.style.setProperty('--l', `${cells[to].offsetLeft}px`)
    // 膠囊先動起來，下一格畫面才換頁；新頁排版要花時間，不能讓膠囊等它
    // data-near 留到換完頁才拿掉，圖示的動畫才不會因為中間斷掉又跑一次
    cells.forEach((c, i) => c.toggleAttribute('data-near', i === to))
    if (to === was) calm()
    else
      requestAnimationFrame(() =>
        setTimeout(() => {
          onPick(to)
          setTimeout(calm)
        }),
      )
  }

  return {
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button === 0 && e.isPrimary)
        grab.current = { id: e.pointerId, x: e.clientX, t: e.timeStamp, v: 0, off: 0, to: -1, raf: 0 }
    },
    onPointerMove: follow,
    onPointerUp: (e: ReactPointerEvent) => drop(e, true),
    onPointerCancel: (e: ReactPointerEvent) => drop(e, false),
    onClickCapture: (e: ReactMouseEvent) => {
      if (!dragged.current) return
      e.stopPropagation()
      e.preventDefault()
    },
  }
}

/** 篩選或切換用的一整條膠囊 */
/** 一行放不下時先收起張數，文字才不會擠到邊緣或要左右捲才看得到 */
function hideCounts(box: HTMLElement) {
  box.removeAttribute('data-tight')
  const end = box.lastElementChild as HTMLElement | null
  box.toggleAttribute('data-tight', !!end && end.offsetLeft + end.offsetWidth > box.clientWidth)
}

export function Pills({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: { v: string; t?: string; n?: number }[]
  onChange: (v: string) => void
}) {
  const ref = useSlide<HTMLDivElement>(hideCounts)
  return (
    <div ref={ref} className="pills slide" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" className="pill" aria-pressed={o.v === value} onClick={() => onChange(o.v)}>
          {o.t ?? o.v}
          {o.n != null && <i>{o.n}</i>}
        </button>
      ))}
    </div>
  )
}

/** 二選一、多選一的滑動膠囊：點哪一格就滑過去，也可以用手指按著拖 */
export function Seg({
  label,
  value,
  options,
  onChange,
  small,
}: {
  label: string
  value: string
  options: [value: string, text: string][]
  onChange: (v: string) => void
  /** 放在一行文字旁邊的小顆版本 */
  small?: boolean
}) {
  const ref = useSlide<HTMLDivElement>()
  const drag = useDrag(ref, (i) => {
    if (options[i][0] !== value) onChange(options[i][0])
  })

  return (
    <div
      ref={ref}
      className={`pills slide seg${small ? ' sm' : ''}`}
      role="group"
      aria-label={label}
      {...drag}
    >
      {options.map(([v, t]) => (
        <button key={v} type="button" className="pill" aria-pressed={v === value} onClick={() => onChange(v)}>
          {t}
        </button>
      ))}
    </div>
  )
}

export function Search({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  return (
    <div className="search">
      <Ic n="find" />
      <input
        className="in"
        type="search"
        value={value}
        placeholder={label}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

/** 單選或複選的膠囊；tone="no" 是「異常」那一格 */
export function Opt({
  type,
  name,
  value,
  checked,
  disabled,
  tone,
  onChange,
}: {
  type: 'radio' | 'checkbox'
  name: string
  value: string
  checked: boolean
  disabled?: boolean
  tone?: 'no'
  onChange: (on: boolean) => void
}) {
  return (
    <label className={`opt ${tone || ''}`}>
      <input
        type={type}
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <Ic n={tone === 'no' ? 'warn' : 'ok'} />
        {value}
      </span>
    </label>
  )
}

/**
 * 填表的開關：只有兩個選項的題目，膠囊滑到選的那一邊，點或左右拖都可以。
 * 還沒選的時候沒有膠囊，不會被當成已經選了「否」。bad＝「異常」那一邊
 */
export function Flip({
  name,
  value,
  options,
  bad,
  onChange,
}: {
  name: string
  value: unknown
  options: string[]
  bad?: string
  onChange: (v: string) => void
}) {
  const ref = useSlide<HTMLDivElement>()
  const drag = useDrag(ref, (i) => onChange(options[i]))
  const set = options.includes(value as string)
  return (
    <div ref={ref} className={`flip slide seg${set && value === bad ? ' no' : ''}`} {...(set && drag)}>
      {options.map((o) => (
        <Opt key={o} type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} />
      ))}
    </div>
  )
}

/* ---------- 載入中、空白、連不上 ---------- */
/** title＝標題也還沒出來，先留一個標題的位置（home＝標題上面還有日期），載入後內容才不會往下跳 */
export function Loading({ title, onRetry }: { title?: boolean | 'home'; onRetry?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(t)
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    return () => fadeNext(el)
  }, [])
  return (
    <div ref={ref} role="status" aria-label="載入中">
      {title === 'home' && <div className="sk s" />}
      {title && <div className="sk t" />}
      {slow && (
        <p className="slow">
          連線比較慢，還在讀取。
          {onRetry && (
            <button type="button" className="btn" onClick={onRetry}>
              重新整理
            </button>
          )}
        </p>
      )}
      <div className={title === 'home' ? 'two' : undefined}>
        <div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="sk" />
          ))}
        </div>
        {/* 首頁右邊那一欄（快速入口）；窄螢幕那一欄在最下面，先不畫 */}
        {title === 'home' && (
          <aside className="w-only">
            <div className="sk" />
            <div className="sk" />
          </aside>
        )}
      </div>
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card empty">
      <b>{title}</b>
      {children}
    </div>
  )
}

export function Fail({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const offline = /timeout|network/.test(String((error as { message?: string })?.message || ''))
  return (
    <div className="card empty" role="alert">
      <b>{offline ? '現在連不上' : '打不開這一頁'}</b>
      {offline ? '請確認網路後再試一次。填到一半的內容還留在這台裝置。' : formatError(error)}
      {onRetry && (
        <>
          <br />
          <button type="button" className="btn" onClick={onRetry}>
            重新載入
          </button>
        </>
      )}
    </div>
  )
}

/** 還沒接上後端、只能看不能存的地方，一定要掛這一條 */
export function DemoNote({ children }: { children: ReactNode }) {
  return (
    <p className="demo-note" role="note">
      <Ic n="warn" />
      <span>{children}</span>
    </p>
  )
}

export function Err({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p className="err" id={id} role="alert">
      <Ic n="warn" />
      <span>{children}</span>
    </p>
  )
}

export function Meter({ done, total, full }: { done: number; total: number; full?: boolean }) {
  return (
    <span className={`meter ${full ? 'full' : ''}`} aria-hidden="true">
      <i style={{ transform: `translateX(${total ? (done / total) * 100 - 100 : 0}%)` }} />
    </span>
  )
}

/** 對話框和選單共用：打開、焦點、關掉後焦點回到原來的按鍵 */
function useDialog(back?: HTMLElement) {
  const ref = useRef<HTMLDialogElement>(null)
  useBodyScrollLock()
  useLayoutEffect(() => {
    const d = ref.current
    return () => {
      if (d?.open) fadeAway(d)
    }
  }, [])
  useEffect(() => {
    const d = ref.current
    if (!d) return
    const from = back ?? (document.activeElement as HTMLElement | null)
    d.showModal()
    const first = d.querySelector<HTMLElement>('[data-first]')
    if (first) first.focus()
    // 瀏覽器會自動停在第一個按鍵，iPhone 會多畫一圈外框，看起來像選了兩個；不是打字的欄位就停在視窗本身
    else if (!document.activeElement?.matches('input:not([type=radio], [type=checkbox]), textarea')) d.focus()
    return () => {
      d.close()
      if (from?.isConnected) from.focus({ preventScroll: true })
    }
  }, [back])
  return ref
}

/** 對話框：游標留在框內、Esc 可關、關掉後回到原本的按鍵 */
export function Ask({
  title,
  children,
  foot,
  onClose,
}: {
  title: string
  children?: ReactNode
  foot: ReactNode
  onClose: () => void
}) {
  const ref = useDialog()
  const titleId = useId()
  return (
    <dialog
      ref={ref}
      className="ask"
      tabIndex={-1}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <h2 id={titleId} className="t2">
        {title}
      </h2>
      {children}
      <div className="acts foot">{foot}</div>
    </dialog>
  )
}

/** 從按鍵旁邊展開的選單；點外面或按 Esc 關掉 */
export function Menu({
  label,
  at,
  onClose,
  children,
}: {
  label: string
  at: HTMLElement
  onClose: () => void
  children: ReactNode
}) {
  const ref = useDialog(at)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    const place = () => {
      const r = at.getBoundingClientRect()
      const down = r.top < innerHeight / 2
      const left = r.left < innerWidth / 2
      d.style.top = down ? `${r.bottom + 8}px` : 'auto'
      d.style.bottom = down ? 'auto' : `${innerHeight - r.top + 8}px`
      d.style.left = left ? `${r.left}px` : 'auto'
      d.style.right = left ? 'auto' : `${document.documentElement.clientWidth - r.right}px`
      d.style.maxHeight = `${(down ? innerHeight - r.bottom : r.top) - 20}px`
      d.style.transformOrigin = `${left ? 'left' : 'right'} ${down ? 'top' : 'bottom'}`
    }
    place()
    // 改字體大小時按鍵和選單都會變，跟著重新對齊
    const ro = new ResizeObserver(place)
    ro.observe(d)
    ro.observe(at)
    window.addEventListener('resize', place)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [at, ref])
  return (
    <dialog
      ref={ref}
      className="menu"
      aria-label={label}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div>
        {children}
        <button type="button" className="sr-only" tabIndex={-1} onClick={onClose}>
          關閉選單
        </button>
      </div>
    </dialog>
  )
}

/** 管理頁編輯視窗最下面那一排按鍵：手機平均分，電腦靠右 */
export function Foot({ children }: { children: ReactNode }) {
  return <div className="acts foot mt-2 border-t border-[var(--line)] pt-4 sm:justify-end">{children}</div>
}

/** 填寫、審核時專心做一件事：手機收起頁首和底部選單 */
export function useFocusPage(on = true) {
  useEffect(() => {
    if (!on) return
    document.body.classList.add('focus-page')
    return () => document.body.classList.remove('focus-page')
  }, [on])
}

/** 不在畫面上才捲過去；不點進欄位，手機才不會跳出鍵盤 */
export function showAt(pos: string) {
  const el = document.querySelector<HTMLElement>(`[data-pos="${CSS.escape(pos)}"]`)
  if (!el) return
  const { top, bottom } = el.getBoundingClientRect()
  if (top < 0 || bottom > window.innerHeight - 90) el.scrollIntoView({ block: 'center' })
}

/** 捲到某個欄位並把游標放進去；readOnly 時只把焦點放在那一格 */
export function jumpTo(pos: string, readOnly = false) {
  const el = document.querySelector<HTMLElement>(`[data-pos="${CSS.escape(pos)}"]`)
  if (!el) return
  el.scrollIntoView({ block: 'center' })
  const input = readOnly
    ? null
    : el.querySelector<HTMLElement>('.more input:not([type=radio])') ||
      el.querySelector<HTMLElement>('input:checked') ||
      el.querySelector<HTMLElement>('input, textarea, select, .tick')
  if (!input) el.tabIndex = -1
  ;(input || el).focus({ preventScroll: true })
}
