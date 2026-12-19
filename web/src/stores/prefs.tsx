import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { storage } from '@/api/client'

export type ThemePref = 'light' | 'dark' | 'system'
export type FontScalePref = '0.86' | '1' | '1.12' | '1.25'

interface PrefsState {
  theme: ThemePref
  resolvedTheme: 'light' | 'dark'
  fs: FontScalePref
  effectiveFs: FontScalePref
  isMobile: boolean
  isSmall: boolean
  setTheme: (v: ThemePref) => void
  setFs: (v: FontScalePref) => void
}

interface StoredPrefs {
  theme?: ThemePref
  fs?: FontScalePref
}

const PrefsContext = createContext<PrefsState | null>(null)
const ALL_FS: FontScalePref[] = ['0.86', '1', '1.12', '1.25']

function getSystemTheme(): 'light' | 'dark' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function getIsMobile(): boolean {
  return window.matchMedia?.('(max-width: 599px)').matches ?? false
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function applyThemeDom(resolved: 'light' | 'dark') {
  document.documentElement.dataset.theme = resolved
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const saved = storage.get<StoredPrefs>('rf_prefs') || {}
  const [theme, setThemeState] = useState<ThemePref>(
    saved.theme === 'light' || saved.theme === 'dark' || saved.theme === 'system' ? saved.theme : 'system',
  )
  const [fs, setFsState] = useState<FontScalePref>(
    ALL_FS.includes(saved.fs as FontScalePref) ? (saved.fs as FontScalePref) : '1',
  )
  const [sysTheme, setSysTheme] = useState<'light' | 'dark'>(getSystemTheme)
  const [isMobile, setIsMobile] = useState<boolean>(getIsMobile)

  useEffect(() => {
    const mqTheme = window.matchMedia?.('(prefers-color-scheme: dark)')
    const mqMob = window.matchMedia?.('(max-width: 599px)')
    const onTheme = () => setSysTheme(getSystemTheme())
    const onMob = () => setIsMobile(getIsMobile())
    mqTheme?.addEventListener?.('change', onTheme)
    mqMob?.addEventListener?.('change', onMob)
    return () => {
      mqTheme?.removeEventListener?.('change', onTheme)
      mqMob?.removeEventListener?.('change', onMob)
    }
  }, [])

  const resolvedTheme = theme === 'system' ? sysTheme : theme
  const effectiveFs: FontScalePref = !isMobile && fs === '0.86' ? '1' : fs
  const isSmall = isMobile && effectiveFs === '0.86'

  useEffect(() => {
    const r = document.documentElement
    applyThemeDom(resolvedTheme)
    // 手機「小」模式以 0.78 倍驅動根字級 rem，讓所有按鈕、文字、圖示與間距等比縮小
    r.style.setProperty('--k', isSmall ? '0.78' : effectiveFs)
    r.dataset.big = Number(effectiveFs) > 1 ? '1' : ''
    if (isSmall) r.dataset.small = '1'
    else delete r.dataset.small
    storage.set('rf_prefs', { theme, fs })
  }, [theme, resolvedTheme, fs, effectiveFs, isSmall])

  /** 切換深淺色時啟用 View Transition 0.32s 平滑交叉淡入淡出（還原 v2.22.1 漸變） */
  const setTheme = useCallback(
    (next: ThemePref) => {
      const nextResolved = next === 'system' ? getSystemTheme() : next
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => unknown
      }
      if (doc.startViewTransition && !prefersReducedMotion()) {
        doc.startViewTransition(() => {
          applyThemeDom(nextResolved)
          flushSync(() => setThemeState(next))
        })
      } else {
        applyThemeDom(nextResolved)
        setThemeState(next)
      }
    },
    [],
  )

  return (
    <PrefsContext.Provider
      value={{
        theme,
        resolvedTheme,
        fs,
        effectiveFs,
        isMobile,
        isSmall,
        setTheme,
        setFs: setFsState,
      }}
    >
      {children}
    </PrefsContext.Provider>
  )
}

export function usePrefs(): PrefsState {
  const ctx = useContext(PrefsContext)
  if (!ctx) throw new Error('usePrefs must be inside PrefsProvider')
  return ctx
}
