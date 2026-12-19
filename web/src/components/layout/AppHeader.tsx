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
  const { theme, effectiveFs, isMobile, isSmall, setTheme, setFs } = usePrefs()
  const [pwOpen, setPwOpen] = useState(false)
  const [p0, setP0] = useState('')
  const [p1, setP1] = useState('')
  const [pwErr, setPwErr] = useState('')
  const [pwBusy, setPwBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [hideBrand, setHideBrand] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const lastY = useRef(0)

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

  // 手機往下滑收起品牌列，保留頁籤（v2.18.1）
  useEffect(() => {
    if (!isMobile) {
      setHideBrand(false)
      return
    }
    const onScroll = () => {
      const y = window.scrollY
      if (y < 24 || y < lastY.current - 6) setHideBrand(false)
      else if (y > 60 && y > lastY.current + 6 && !menuOpen) setHideBrand(true)
      lastY.current = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [isMobile, menuOpen])

  const tabItems: { value: string; label: string; icon: ReactNode; badge?: number; adminGroup?: boolean }[] = [
    { value: 'todo', label: '我的待辦', icon: <CheckSquare className={isSmall ? 'size-3.5' : 'size-4'} /> },
    { value: 'forms', label: '表單', icon: <FileText className={isSmall ? 'size-3.5' : 'size-4'} /> },
    ...(boot.can.review
      ? [
          {
            value: 'review',
            label: '審核',
            icon: <ShieldCheck className={isSmall ? 'size-3.5' : 'size-4'} />,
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
            icon: <BarChart3 className={isSmall ? 'size-3.5' : 'size-4'} />,
            adminGroup: true,
          },
        ]
      : []),
    ...(boot.can.admin
      ? [
          {
            value: 'admin',
            label: '管理',
            icon: <Settings className={isSmall ? 'size-3.5' : 'size-4'} />,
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
      <header className="no-print sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]">
        <div className="h-[3px] w-full bg-gradient-to-r from-[#e07b7f] to-[#f5a65b]" />
        {offline && (
          <div className="flex items-center justify-center gap-2 bg-[var(--warnbg)] px-4 py-1.5 text-[14px] font-semibold text-[var(--warn)]">
            <WifiOff className="size-4" />
            目前處於離線狀態：填寫內容會自動暫存在這台裝置，恢復連線後即可送出。
          </div>
        )}
        <div
          className={`flex w-full flex-wrap items-center gap-x-5 gap-y-0 px-[clamp(16px,2vw,32px)] ${
            isSmall ? 'pt-1.5' : 'pt-2'
          } lg:flex-nowrap`}
        >
          <button
            type="button"
            onClick={() => onNavigate('todo')}
            aria-label="回到首頁"
            className={`flex shrink-0 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left transition-all ${
              hideBrand ? 'hidden lg:flex' : ''
            } ${isSmall ? 'min-h-[36px] pb-1' : 'min-h-[44px] pb-1.5 lg:pb-2'}`}
          >
            <img
              src="./logo.svg"
              alt="雙福寶長照社團法人"
              className={`w-auto shrink-0 ${isSmall ? 'h-6' : 'h-8 sm:h-10'}`}
            />
            <div className="border-l border-[var(--line)] pl-2.5 sm:pl-3">
              <p className="m-0 hidden text-[13px] leading-tight text-[var(--mute)] sm:block">
                {boot.org || '雙福寶佛門老人長期照顧機構'}
              </p>
              <h1
                className="m-0 leading-tight font-bold text-[var(--ink)]"
                style={{ fontSize: isSmall ? '15.5px' : 'calc(18px * var(--k, 1))' }}
              >
                例行表單系統
              </h1>
            </div>
          </button>

          <nav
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
                      className="mx-1 h-[20px] w-px bg-[var(--line)] sm:mx-1.5"
                    />
                  )}
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onNavigate(t.value)}
                    className={`af-tab relative inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent leading-none whitespace-nowrap transition ${
                      isSmall ? 'min-h-[38px] px-2 text-[13px]' : 'min-h-[48px] px-2.5 text-[15px] sm:px-3.5 sm:text-[17px]'
                    } ${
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
                      <span className="inline-block min-w-[20px] rounded-full bg-[var(--coral)] px-1.5 text-center text-[12px] leading-[20px] font-bold text-white">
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
            className={`relative order-2 ml-auto shrink-0 lg:order-3 ${hideBrand ? 'hidden lg:block' : ''}`}
          >
            <button
              type="button"
              aria-label="帳號與顯示設定"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
              className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-[15px] text-[var(--ink)] transition hover:bg-[var(--soft)] ${
                isSmall ? 'min-h-[36px] min-w-[36px]' : 'min-h-[44px] min-w-[44px]'
              }`}
            >
              <User className="size-4" />
              <span className="hidden sm:inline">{boot.who.name}</span>
            </button>
            {menuOpen && (
              <div className="af-pop absolute right-0 z-40 mt-2 w-[min(320px,calc(100vw-32px))] rounded-[20px] border border-[var(--popborder)] bg-[var(--surface)] p-5 shadow-[var(--popsh)]">
                <p className="m-0 text-[15px] text-[var(--mute)]">
                  {boot.who.name}｜{boot.who.role}
                </p>

                <div className="mt-3.5 flex flex-col gap-3.5">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[14px] font-semibold text-[var(--ink)]">外觀</span>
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
                    <span className="text-[14px] font-semibold text-[var(--ink)]">字體大小</span>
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
                  <span className="ml-auto text-[14px] text-[var(--mute)]">v{getAppVersion()}</span>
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
              <span className="text-[16px] font-semibold">目前密碼</span>
              <input
                type="password"
                value={p0}
                onChange={(e) => setP0(e.target.value)}
                autoComplete="current-password"
                className="af-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[16px] font-semibold">新密碼（至少 6 個字）</span>
              <input
                type="password"
                value={p1}
                onChange={(e) => setP1(e.target.value)}
                autoComplete="new-password"
                className="af-input"
              />
            </label>
            {pwErr && (
              <p role="alert" className="m-0 text-[15px] font-semibold text-[var(--coral)]">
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
