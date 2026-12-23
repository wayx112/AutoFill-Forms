import { useState, type ReactNode } from 'react'
import { apiCall, clearDrafts, formatError, getAppVersion, setSession } from '@/api/client'
import type { BootData } from '@/api/types'
import { Ask, Err, Ic, NavIc, Opt, useSlide, type NavName } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { usePrefs, type FontScalePref, type ThemePref } from '@/stores/prefs'

interface ShellProps {
  boot: BootData
  /** 目前在哪個主選單 */
  current: NavName
  reviewCount: number
  offline: boolean
  onNavigate: (hash: string) => void
  onLogout: () => void
  children: ReactNode
}

const HASH: Record<NavName, string> = { home: 'todo', forms: 'forms', review: 'review', overview: 'overview', admin: 'admin' }

/** 外框：電腦是左邊選單，手機是頁首加底部選單 */
export function Shell({ boot, current, reviewCount, offline, onNavigate, onLogout, children }: ShellProps) {
  const [dialog, setDialog] = useState<'me' | 'pw' | null>(null)
  const sideRef = useSlide<HTMLElement>()
  const tabRef = useSlide<HTMLElement>()
  const nav: [NavName, string, boolean][] = [
    ['home', '首頁', true],
    ['forms', '表單中心', true],
    ['review', '審核', boot.can.review],
    ['overview', '總覽', boot.can.overview],
    ['admin', '管理', boot.can.admin],
  ]
  const { name, role, titles } = boot.who
  const items = nav
    .filter((x) => x[2])
    .map(([k, label]) => (
      <button key={k} type="button" aria-current={k === current ? 'page' : undefined} onClick={() => onNavigate(HASH[k])}>
        <NavIc n={k} />
        {label}
        {k === 'review' && reviewCount > 0 && (
          <span key={reviewCount} className="n" aria-label={`${reviewCount} 份待審核`}>
            {reviewCount}
          </span>
        )}
      </button>
    ))
  const logo = (
    <button type="button" className="home" aria-label="回到首頁" onClick={() => onNavigate('todo')}>
      <img className="logo" src="./logo.svg" alt="雙福寶長照社團法人" />
    </button>
  )

  return (
    <div className="shell">
      {offline && (
        <div className="offline" role="status">
          <Ic n="warn" />
          現在沒有網路。填的內容會先留在這台裝置，連上後再送審。
        </div>
      )}
      <div className="side">
        {logo}
        <nav ref={sideRef} className="slide" aria-label="主選單">
          {items}
        </nav>
        <button type="button" className="me" onClick={() => setDialog('me')}>
          <span className="who">{name[0]}</span>
          <span>
            {name}
            <small>{titles?.join('、') || role}</small>
          </span>
        </button>
      </div>
      <div className="top">
        {logo}
        <button type="button" className="who" aria-label={`${name}，個人選單`} onClick={() => setDialog('me')}>
          {name[0]}
        </button>
      </div>
      <main className="main">{children}</main>
      <nav ref={tabRef} className="tabbar slide" aria-label="主選單">
        {items}
      </nav>

      {dialog === 'me' && (
        <Me
          boot={boot}
          onClose={() => setDialog(null)}
          onPw={() => setDialog('pw')}
          onLogout={() => {
            clearDrafts()
            setSession(null)
            onLogout()
          }}
        />
      )}
      {dialog === 'pw' && <ChangePw boot={boot} onClose={() => setDialog(null)} />}
    </div>
  )
}

function Me({
  boot,
  onClose,
  onPw,
  onLogout,
}: {
  boot: BootData
  onClose: () => void
  onPw: () => void
  onLogout: () => void
}) {
  const { theme, effectiveFs, isMobile, setTheme, setFs } = usePrefs()
  const sizes: [FontScalePref, string][] = [
    ...(isMobile ? ([['0.86', '小']] as [FontScalePref, string][]) : []),
    ['1', '標準'],
    ['1.12', '大'],
    ['1.25', '特大'],
  ]
  const looks: [ThemePref, string][] = [
    ['system', '跟著裝置'],
    ['light', '淺色'],
    ['dark', '深色'],
  ]
  return (
    <Ask
      title={boot.who.name}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onLogout}>
            登出
          </button>
          <button type="button" className="btn" onClick={onPw}>
            改密碼
          </button>
          <button type="button" className="btn go" onClick={onClose}>
            關閉
          </button>
        </>
      }
    >
      <p className="sub">{[boot.who.role, boot.who.titles?.join('、')].filter(Boolean).join('，')}</p>
      <fieldset className="f" style={{ marginTop: 18 }}>
        <legend className="lab">字的大小</legend>
        <div className="opts">
          {sizes.map(([v, t]) => (
            <Opt key={v} type="radio" name="fs" value={t} checked={effectiveFs === v} onChange={() => setFs(v)} />
          ))}
        </div>
      </fieldset>
      <fieldset className="f" style={{ marginTop: 18 }}>
        <legend className="lab">顏色</legend>
        <div className="opts">
          {looks.map(([v, t]) => (
            <Opt key={v} type="radio" name="theme" value={t} checked={theme === v} onChange={() => setTheme(v)} />
          ))}
        </div>
      </fieldset>
      <p className="note" style={{ marginTop: 18 }}>
        例行表單系統 v{getAppVersion()}
      </p>
    </Ask>
  )
}

function ChangePw({ boot, onClose }: { boot: BootData; onClose: () => void }) {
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
