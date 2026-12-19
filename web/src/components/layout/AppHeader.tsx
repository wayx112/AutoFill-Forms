import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  BarChart3,
  CheckSquare,
  FileText,
  KeyRound,
  LogOut,
  Save,
  Settings,
  ShieldCheck,
  User,
  WifiOff,
  X,
} from 'lucide-react'
import { ModalShell, SegmentedTabs } from '@/components/ui/Adaptive'
import { ActionPill, ActionPillBtn } from '@/components/ui/ActionPill'
import { toast } from '@/components/ui/toast'
import { apiCall, clearDrafts, formatError, getAppVersion, setSession } from '@/api/client'
import type { BootData } from '@/api/types'
import { usePrefs, type FontScalePref, type ThemePref } from '@/stores/prefs'

interface AppHeaderProps {
  boot: BootData
  activeTab: string
  reviewCount: number
  offline: boolean
  onNavigate: (hash: string) => void
  onLogout: () => void
}

export function AppHeader({
  boot,
  activeTab,
  reviewCount,
  offline,
  onNavigate,
  onLogout,
}: AppHeaderProps) {
  const { theme, effectiveFs, isMobile, setTheme, setFs } = usePrefs()
  const [pwOpen, setPwOpen] = useState(false)
  const [p0, setP0] = useState('')
  const [p1, setP1] = useState('')
  const [pwErr, setPwErr] = useState('')
  const [pwBusy, setPwBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [hideBrand, setHideBrand] = useState(false)
  const [hideOffset, setHideOffset] = useState(0)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const navRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  // 手機往下滑以 GPU transform 平滑收起品牌列（不改變文件高度，徹底消除大字體／觸底回彈捲動抖動）
  useEffect(() => {
    if (!isMobile || menuOpen) {
      setHideBrand(false)
      return
    }
    let anchorY = Math.max(0, window.scrollY)
    let prevY = anchorY
    let dir: -1 | 0 | 1 = 0
    let hidden = false
    let rafId = 0

    const update = () => {
      rafId = 0
      const y = Math.max(0, window.scrollY)
      const navTop = navRef.current?.offsetTop || 0
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)

      if (navTop <= 8 || maxScroll < navTop + 40 || y <= 16) {
        if (hidden) {
          hidden = false
          setHideBrand(false)
        }
        anchorY = y
        prevY = y
        dir = 0
        return
      }

      // 忽略底部彈性回彈區，避免滑到底部回彈誤觸展開
      if (y >= maxScroll - 24) {
        prevY = y
        return
      }

      const dy = y - prevY
      prevY = y
      if (Math.abs(dy) < 2) return

      const nextDir: -1 | 1 = dy > 0 ? 1 : -1
      if (nextDir !== dir) {
        dir = nextDir
        anchorY = y
      }

      if (!hidden && dir === 1 && y > navTop + 36 && y - anchorY >= 24) {
        hidden = true
        setHideOffset(navTop)
        setHideBrand(true)
        anchorY = y
      } else if (hidden && dir === -1 && anchorY - y >= 24) {
        hidden = false
        setHideBrand(false)
        anchorY = y
      }
    }

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [isMobile, menuOpen, effectiveFs])

  const tabItems: { value: string; label: string; icon: ReactNode; badge?: number; adminGroup?: boolean }[] = [
    { value: 'todo', label: '我的待辦', icon: <CheckSquare className="size-4" /> },
    { value: 'forms', label: '表單', icon: <FileText className="size-4" /> },
    ...(boot.can.review
      ? [
          {
            value: 'review',
            label: '審核',
            icon: <ShieldCheck className="size-4" />,
            badge: reviewCount > 0 ? reviewCount : undefined,
            adminGroup: true,
          },
        ]
      : []),
    ...(boot.can.overview
      ? [
          {
            value: 'overview',
            label: '總覽',
            icon: <BarChart3 className="size-4" />,
            adminGroup: true,
          },
        ]
      : []),
    ...(boot.can.admin
      ? [
          {
            value: 'admin',
            label: '管理',
            icon: <Settings className="size-4" />,
            adminGroup: true,
          },
        ]
      : []),
  ]
  const firstAdminIdx = tabItems.findIndex((t) => t.adminGroup)

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault()
    setPwErr('')
    setPwBusy(true)
    try {
      const updated = await apiCall<{ token?: string }>('changePassword', p0, p1)
      if (updated && updated.token) {
        setSession({
          token: updated.token,
          id: boot.who.id,
          name: boot.who.name,
          role: boot.who.role,
          level: boot.who.level,
        })
      }
      setPwOpen(false)
      setP0('')
      setP1('')
      toast.success('密碼已更新')
    } catch (er) {
      setPwErr(formatError(er))
    } finally {
      setPwBusy(false)
    }
  }

  function handleLogoutClick() {
    clearDrafts()
    setSession(null)
    onLogout()
  }

  const fsOptions = isMobile
    ? [
        { value: '0.86', label: '小' },
        { value: '1', label: '標準' },
        { value: '1.12', label: '大' },
        { value: '1.25', label: '特大' },
      ]
    : [
        { value: '1', label: '標準' },
        { value: '1.12', label: '大' },
        { value: '1.25', label: '特大' },
      ]

  return (
    <>
      <header
        className="no-print sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)] transition-transform duration-200 ease-out will-change-transform motion-reduce:transition-none"
        style={isMobile && hideBrand && hideOffset > 0 ? { transform: `translateY(-${hideOffset}px)` } : undefined}
      >
        <div className="h-[3px] w-full bg-gradient-to-r from-[#e07b7f] to-[#f5a65b]" />
        {offline && (
          <div className="flex items-center justify-center gap-2 bg-[var(--warnbg)] px-4 py-1.5 text-[0.875rem] font-semibold text-[var(--warn)]">
            <WifiOff className="size-4" />
            目前處於離線狀態：填寫內容會自動暫存在這台裝置，恢復連線後即可送出。
          </div>
        )}
        <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-0 px-[var(--gutter)] pt-2 lg:flex-nowrap">
          <button
            type="button"
            onClick={() => onNavigate('todo')}
            aria-label="回到首頁"
            aria-hidden={isMobile && hideBrand ? true : undefined}
            tabIndex={isMobile && hideBrand ? -1 : undefined}
            className="flex min-h-[2.75rem] shrink-0 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 pb-1.5 text-left lg:pb-2"
          >
            <img
              src="./logo.svg"
              alt="雙福寶長照社團法人"
              className="h-8 w-auto shrink-0 sm:h-10"
            />
            <div className="border-l border-[var(--line)] pl-2.5 sm:pl-3">
              <p className="m-0 hidden text-[0.8125rem] leading-tight text-[var(--mute)] sm:block">
                {boot.org || '雙福寶佛門老人長期照顧機構'}
              </p>
              <h1 className="m-0 text-[1.125rem] leading-tight font-bold text-[var(--ink)]">
                例行表單系統
              </h1>
            </div>
          </button>

          <nav
            ref={navRef}
            aria-label="主要功能"
            className="order-3 flex w-full items-center gap-0.5 overflow-x-auto lg:order-2 lg:w-auto lg:gap-1"
          >
            {tabItems.map((t, idx) => {
              const active = activeTab === t.value
              return (
                <div key={t.value} className="flex shrink-0 items-center">
                  {idx === firstAdminIdx && (
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      className="mx-1 h-[1.25rem] w-px bg-[var(--line)] sm:mx-1.5"
                    />
                  )}
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onNavigate(t.value)}
                    className={`af-tab relative inline-flex min-h-[3rem] cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2.5 text-[0.9375rem] leading-none whitespace-nowrap transition sm:px-3.5 sm:text-[1.0625rem] ${
                      active
                        ? 'font-semibold text-[var(--ink)]'
                        : 'font-normal text-[var(--mute)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span
                      className={`inline-flex shrink-0 items-center justify-center ${
                        active ? 'text-[var(--accent)]' : 'opacity-80'
                      }`}
                    >
                      {t.icon}
                    </span>
                    <span className="leading-none">{t.label}</span>
                    {t.badge != null && (
                      <span className="inline-block min-w-[1.25rem] rounded-full bg-[var(--coral)] px-1.5 text-center text-[0.75rem] leading-[1.25rem] font-bold text-white">
                        {t.badge}
                      </span>
                    )}
                  </button>
                </div>
              )
            })}
          </nav>

          <div
            ref={menuRef}
            aria-hidden={isMobile && hideBrand ? true : undefined}
            className="relative order-2 ml-auto shrink-0 lg:order-3"
          >
            <button
              type="button"
              aria-label="帳號與顯示設定"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
              className="inline-flex min-h-[2.75rem] min-w-[2.75rem] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-[0.9375rem] text-[var(--ink)] transition hover:bg-[var(--soft)]"
            >
              <User className="size-4" />
              <span className="hidden sm:inline">{boot.who.name}</span>
            </button>
            {menuOpen && (
              <div className="af-pop absolute right-0 z-40 mt-2 w-[min(20rem,calc(100vw-1.5rem))] rounded-[1.25rem] border border-[var(--popborder)] bg-[var(--surface)] p-5 shadow-[var(--popsh)]">
                <p className="m-0 text-[0.9375rem] text-[var(--mute)]">
                  {boot.who.name}｜{boot.who.role}
                </p>

                <div className="mt-3.5 flex flex-col gap-3.5">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[0.875rem] font-semibold text-[var(--ink)]">外觀</span>
                    <SegmentedTabs
                      ariaLabel="外觀模式"
                      value={theme}
                      onChange={(v) => setTheme(v as ThemePref)}
                      options={[
                        { value: 'light', label: '淺色' },
                        { value: 'dark', label: '深色' },
                        { value: 'system', label: '跟隨系統' },
                      ]}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[0.875rem] font-semibold text-[var(--ink)]">字體大小</span>
                    <SegmentedTabs
                      ariaLabel="字體大小"
                      value={effectiveFs}
                      onChange={(v) => setFs(v as FontScalePref)}
                      options={fsOptions}
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3.5">
                  <ActionPill sm>
                    <ActionPillBtn
                      icon={<KeyRound className="size-4" />}
                      label="改密碼"
                      defaultOpen
                      onClick={() => {
                        setMenuOpen(false)
                        setPwOpen(true)
                      }}
                    />
                    <ActionPillBtn
                      icon={<LogOut className="size-4" />}
                      label="登出"
                      variant="danger"
                      onClick={handleLogoutClick}
                    />
                  </ActionPill>
                  <span className="ml-auto text-[0.875rem] text-[var(--mute)]">v{getAppVersion()}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {pwOpen && (
        <ModalShell title="改密碼" onClose={() => setPwOpen(false)}>
          <form onSubmit={handleChangePassword} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[1rem] font-semibold">目前密碼</span>
              <input
                type="password"
                value={p0}
                onChange={(e) => setP0(e.target.value)}
                autoComplete="current-password"
                className="af-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[1rem] font-semibold">新密碼（至少 6 個字）</span>
              <input
                type="password"
                value={p1}
                onChange={(e) => setP1(e.target.value)}
                autoComplete="new-password"
                className="af-input"
              />
            </label>
            {pwErr && (
              <p role="alert" className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">
                {pwErr}
              </p>
            )}
            <div className="mt-2 flex justify-end">
              <ActionPill>
                <ActionPillBtn icon={<X className="size-4" />} label="取消" onClick={() => setPwOpen(false)} />
                <ActionPillBtn
                  type="submit"
                  icon={<Save className="size-4" />}
                  label={pwBusy ? '儲存中…' : '儲存'}
                  variant="primary"
                  defaultOpen
                  disabled={pwBusy}
                />
              </ActionPill>
            </div>
          </form>
        </ModalShell>
      )}
    </>
  )
}
