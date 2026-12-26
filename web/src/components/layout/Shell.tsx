import { Fragment, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { apiCall, clearDrafts, formatError, getAppVersion, setSession, storage } from '@/api/client'
import type { BootData } from '@/api/types'
import { Ask, Err, Ic, Menu, NavIc, Seg, useDrag, useSlide, type NavName } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { adminSub, adminSubs } from '@/features/admin/subs'
import { localDrafts, UNSAVED } from '@/lib/drafts'
import { useSwipe } from '@/lib/useSwipe'
import { usePrefs, type FontScalePref, type SkinPref, type ThemePref } from '@/stores/prefs'

/** 外框只需要身分和看得到哪些選單，後端還沒回覆時也能先畫 */
type Frame = Pick<BootData, 'who' | 'can' | 'perms'>

interface ShellProps {
  boot: Frame
  /** 後端還沒確認這個登入有效：先不要顯示名字，共用的電腦上可能是上一個人 */
  unsure?: boolean
  /** 目前在哪個主選單 */
  current: NavName
  /** 在管理的哪個項目 */
  sub?: string
  reviewCount: number
  offline: boolean
  /** 手機左右滑可不可以換頁：只有底部選單的那幾頁 */
  swipe: boolean
  /** 手指正要滑過去的那一頁，先畫在旁邊 */
  onPeek: (hash: string | null) => void
  onNavigate: (hash: string, swiped?: boolean) => void
  onLogout: () => void
  children: ReactNode
}

const HASH: Record<NavName, string> = { home: 'todo', forms: 'forms', review: 'review', overview: 'overview', admin: 'admin' }

/** 外框：電腦是左邊選單，手機是頁首加底部選單 */
export function Shell({ boot, unsure, current, sub, reviewCount, offline, swipe, onPeek, onNavigate, onLogout, children }: ShellProps) {
  /** 個人選單打開時，記住是從哪個按鍵打開的。out＝登出前先問 */
  const [dialog, setDialog] = useState<HTMLElement | 'pw' | 'out' | null>(null)
  /** 電腦版左邊的「管理」有沒有展開。進到管理時自動展開，之後照使用者按的 */
  const [open, setOpen] = useState(current === 'admin')
  const [was, setWas] = useState(current)
  if (current !== was) {
    setWas(current)
    if (current === 'admin') setOpen(true)
  }
  const sideRef = useSlide<HTMLElement>()
  const tabRef = useSlide<HTMLElement>()
  const nav: [NavName, string, boolean][] = [
    ['home', '首頁', true],
    ['forms', '表單中心', true],
    ['review', '審核', boot.can.review],
    ['overview', '總覽', boot.can.overview],
    ['admin', '管理', boot.can.admin],
  ]
  const { name, role, titles } = unsure ? { name: '', role: '' } : boot.who
  const opener = {
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': dialog instanceof HTMLElement,
    disabled: unsure,
    onClick: (e: MouseEvent<HTMLElement>) => setDialog(e.currentTarget),
  }
  const logout = () => {
    clearDrafts()
    storage.set('rf_frame', null)
    setSession(null)
    onLogout()
  }
  const seen = nav.filter((x) => x[2])
  /** 手機底部選單可以按著膠囊拖到別的項目 */
  const drag = useDrag(tabRef, (i) => {
    if (seen[i][0] !== current) onNavigate(HASH[seen[i][0]])
  })
  const shellRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  useSwipe({
    shell: shellRef,
    main: mainRef,
    bar: tabRef,
    at: swipe ? seen.findIndex((x) => x[0] === current) : -1,
    count: seen.length,
    onPeek: (i) => onPeek(i === null ? null : HASH[seen[i][0]]),
    onPick: (i) => onNavigate(HASH[seen[i][0]], true),
  })
  const items = seen.map(([k, label]) => (
      <button key={k} type="button" aria-current={k === current ? 'page' : undefined} onClick={() => onNavigate(HASH[k])}>
        <NavIc n={k} />
        <span className="lb">{label}</span>
        {k === 'review' && reviewCount > 0 && (
          <span key={reviewCount} className="n" aria-label={`${reviewCount} 份待審核`}>
            {reviewCount}
          </span>
        )}
      </button>
    ))
  const at = current === 'admin' ? adminSub(sub, boot.perms)?.id : undefined
  /** 電腦版：「管理」點了往下展開，直接列出每個項目 */
  const adminMenu = (
    <Fragment key="admin">
      <button
        type="button"
        className={current === 'admin' ? 'in' : undefined}
        aria-expanded={open}
        aria-controls="admin-subs"
        aria-current={current === 'admin' && !(open && at) ? 'page' : undefined}
        onClick={() => setOpen(!open)}
      >
        <NavIc n="admin" />
        管理
        <span className="fold">
          <Ic n="go" />
        </span>
      </button>
      <div id="admin-subs" className="subs" data-open={open || undefined} inert={!open}>
        <div>
          {adminSubs(boot.perms).map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={open && s.id === at ? 'page' : undefined}
              onClick={() => onNavigate(`admin/${s.id}`)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </Fragment>
  )
  const logo = (
    <button type="button" className="home" aria-label="回到首頁" onClick={() => onNavigate('todo')}>
      <img className="logo" src="./logo.svg" alt="雙福寶長照社團法人" />
    </button>
  )

  return (
    <div ref={shellRef} className="shell">
      {offline && (
        <div className="offline" role="status">
          <Ic n="warn" />
          現在沒有網路。填的內容會先留在這台裝置，連上後再送審。
        </div>
      )}
      <div className="side">
        {logo}
        <nav ref={sideRef} className="slide" aria-label="主選單">
          {items.map((x) => (x.key === 'admin' ? adminMenu : x))}
        </nav>
        <button type="button" className="me" {...opener}>
          <span className="who">{name[0]}</span>
          <span>
            {name}
            <small>{titles?.join('、') || role}</small>
          </span>
        </button>
      </div>
      <div className="top">
        {logo}
        <button type="button" className="who" aria-label={name ? `${name}，個人選單` : '個人選單'} {...opener}>
          {name[0]}
        </button>
      </div>
      <main ref={mainRef} className="main">{children}</main>
      <nav ref={tabRef} className="tabbar slide" aria-label="主選單" {...drag}>
        {items}
      </nav>

      {dialog instanceof HTMLElement && (
        <Me
          boot={boot}
          at={dialog}
          onClose={() => setDialog(null)}
          onPw={() => setDialog('pw')}
          onLogout={() => (localDrafts(name).count ? setDialog('out') : logout())}
        />
      )}
      {dialog === 'out' && (
        <Ask
          title={`有 ${localDrafts(name).count} 份草稿還沒存`}
          onClose={() => setDialog(null)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                先不要登出
              </button>
              <button type="button" className="btn warn" onClick={logout}>
                不留，登出
              </button>
            </>
          }
        >
          <p className="sub">登出會清掉這台裝置上還沒存的內容。要留著，請回到標著「{UNSAVED}」的表單按「存草稿」。</p>
        </Ask>
      )}
      {dialog === 'pw' && <ChangePw boot={boot} onClose={() => setDialog(null)} />}
    </div>
  )
}

/** 個人選單：手機從右上角的頭像往下展開，電腦從左下角的名字往上展開 */
function Me({
  boot,
  at,
  onClose,
  onPw,
  onLogout,
}: {
  boot: Frame
  at: HTMLElement
  onClose: () => void
  onPw: () => void
  onLogout: () => void
}) {
  const { theme, effectiveFs, isMobile, skin, setTheme, setFs, setSkin } = usePrefs()
  const sizes: [FontScalePref, string][] = [
    ...(isMobile ? ([['0.86', '小']] as [FontScalePref, string][]) : []),
    ['1', '標準'],
    ['1.12', '大'],
    ['1.25', '特大'],
  ]
  const looks: [ThemePref, string][] = [
    ['light', '淺色'],
    ['dark', '深色'],
    ['system', '跟隨系統'],
  ]
  return (
    <Menu label="個人選單" at={at} onClose={onClose}>
      <div className="id">
        <p className="sub">
          {boot.who.name}｜{boot.who.role}
        </p>
        <button type="button" className="btn sm" onClick={onPw}>
          改密碼
        </button>
      </div>
      <div>
        <span className="lab">外觀</span>
        <Seg label="外觀" value={theme} options={looks} onChange={(v) => setTheme(v as ThemePref)} />
      </div>
      <div>
        <span className="lab">介面風格</span>
        <Seg
          label="介面風格"
          value={skin}
          options={[
            ['plain', '一般'],
            ['glass', 'Liquid Glass'],
          ]}
          onChange={(v) => setSkin(v as SkinPref)}
        />
      </div>
      <div>
        <span className="lab">字體大小</span>
        <Seg label="字體大小" value={effectiveFs} options={sizes} onChange={(v) => setFs(v as FontScalePref)} />
      </div>
      <div className="acts">
        <button type="button" className="btn warn" onClick={onLogout}>
          登出
        </button>
        <span className="note">v{getAppVersion()}</span>
      </div>
    </Menu>
  )
}

function ChangePw({ boot, onClose }: { boot: Frame; onClose: () => void }) {
  const [p0, setP0] = useState('')
  const [p1, setP1] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!p0) return setErr('請輸入目前的密碼')
    if (p1.length < 6) return setErr('新密碼至少 6 個字')
    setErr('')
    setBusy(true)
    try {
      const up = await apiCall<{ token?: string }>('changePassword', p0, p1)
      if (up?.token) {
        const { id, name, role, level } = boot.who
        setSession({ token: up.token, id, name, role, level })
      }
      toast.success('密碼已更新')
      onClose()
    } catch (e) {
      setErr(formatError(e))
      setBusy(false)
    }
  }

  return (
    <Ask
      title="改密碼"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" form="pw-form" className="btn go" disabled={busy}>
            {busy ? '儲存中…' : '儲存'}
          </button>
        </>
      }
    >
      <form
        id="pw-form"
        noValidate
        style={{ display: 'grid', gap: 16 }}
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <PwInput id="p0" label="目前的密碼" value={p0} auto="current-password" onChange={setP0} />
        <PwInput id="p1" label="新密碼（至少 6 個字）" value={p1} auto="new-password" onChange={setP1} />
        {err && <Err>{err}</Err>}
      </form>
    </Ask>
  )
}

export function PwInput({
  id,
  label,
  value,
  auto,
  onChange,
}: {
  id: string
  label: string
  value: string
  auto: 'current-password' | 'new-password'
  onChange: (v: string) => void
}) {
  const [show, setShow] = useState(false)
  return (
    <div>
      <label className="lab" htmlFor={id}>
        {label}
      </label>
      <div className="pw">
        <input
          id={id}
          className="in"
          type={show ? 'text' : 'password'}
          autoComplete={auto}
          placeholder=" "
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="btn"
          aria-label={show ? `隱藏${label}` : `顯示${label}`}
          onClick={() => setShow((s) => !s)}
        >
          {show ? '隱藏' : '顯示'}
        </button>
      </div>
    </div>
  )
}
