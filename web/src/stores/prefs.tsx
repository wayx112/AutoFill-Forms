import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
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
    r.dataset.theme = resolvedTheme
    r.style.setProperty('--k', effectiveFs)
    r.dataset.big = Number(effectiveFs) > 1 ? '1' : ''
    if (isSmall) r.dataset.small = '1'
    else delete r.dataset.small
    storage.set('rf_prefs', { theme, fs })
  }, [theme, resolvedTheme, fs, effectiveFs, isSmall])

  return (
    <PrefsContext.Provider
      value={{
        theme,
        resolvedTheme,
        fs,
        effectiveFs,
        isMobile,
        isSmall,
        setTheme: setThemeState,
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
