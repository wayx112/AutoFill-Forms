import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { ActionBtn, AdaptiveInput, PrimaryCommitBtn, SurfaceGlassCard } from '@/components/ui/Adaptive'
import { formatError, rpcFirstLogin, rpcLogin, storage } from '@/api/client'
import type { SessionInfo } from '@/api/types'

interface LoginViewProps {
  orgName?: string
  overlay?: boolean
  onSuccess: (sess: SessionInfo) => void
}

export function LoginView({ orgName, overlay, onSuccess }: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'first'>('login')
  const [id, setId] = useState(() => storage.get<string>('rf_lastid') || '')
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [pw1, setPw1] = useState('')
  const [pw2, setPw2] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [err, setErr] = useState('')

  async function doLogin() {
    setErr('')
    const trimmed = id.trim()
    if (!trimmed) {
      setErr('請輸入帳號。')
      throw new Error('empty_id')
    }
    if (!pw) {
      setErr('請輸入密碼。若為首次登入尚未設定密碼，請點下方「首次登入」。')
      throw new Error('empty_pw')
    }
    try {
      const sess = await rpcLogin(trimmed, pw)
      onSuccess(sess)
    } catch (e) {
      setErr(formatError(e))
      throw e
    }
  }

  async function doFirstLogin() {
    setErr('')
    const trimmed = id.trim()
    const c = code.trim()
    if (!trimmed || !/^\d{4}$/.test(c)) {
      setErr('請輸入帳號與 4 位數字代碼。')
      throw new Error('bad_input')
    }
    if (pw1.length < 6) {
      setErr('密碼至少 6 個字。')
      throw new Error('bad_pw')
    }
    if (pw1 !== pw2) {
      setErr('兩次輸入的新密碼不一致。')
      throw new Error('mismatch')
    }
    try {
      const sess = await rpcFirstLogin(trimmed, c, pw1)
      onSuccess(sess)
    } catch (e) {
      setErr(formatError(e))
      throw e
    }
  }

  return (
    <div
      className={`${
        overlay ? 'fixed inset-0 z-50' : 'relative min-h-dvh'
      } isolate flex items-center justify-center overflow-auto bg-[var(--bg)] px-4 py-10`}
    >
      <div className="w-full max-w-[440px]">
        <SurfaceGlassCard className="w-full rounded-[1.25rem] p-7">
          <div className="mb-6 flex items-center gap-3.5">
            <img src="./logo.svg" alt="雙福寶長照社團法人" className="h-11 w-auto shrink-0" />
            <div className="border-l border-[var(--line)] pl-3.5">
              <p className="m-0 text-[0.875rem] text-[var(--mute)]">
                {orgName || '雙福寶佛門老人長期照顧機構'}
              </p>
              <strong className="block text-[1.3125rem] leading-tight font-bold text-[var(--ink)]">
                例行表單系統
              </strong>
            </div>
          </div>

          {mode === 'login' ? (
            <>
              <h2 className="m-0 text-[1.75rem] font-bold text-[var(--ink)]">請登入</h2>
              <p className="mt-1.5 mb-5 text-[0.9375rem] text-[var(--mute)]">
                帳號密碼請洽系統管理員。共用電腦用完請記得登出。
              </p>
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  void doLogin().catch(() => undefined)
                }}
              >
                <label className="flex flex-col gap-1.5">
                  <span className="text-[1rem] font-semibold text-[var(--ink)]">帳號</span>
                  <AdaptiveInput
                    id="lid"
                    name="id"
                    size="lg"
                    className="w-full"
                    autoComplete="username"
                    value={id}
                    onValueChange={setId}
                    placeholder="輸入帳號"
                    clearLabel="清除帳號"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[1rem] font-semibold text-[var(--ink)]">密碼</span>
                  <AdaptiveInput
                    id="lpw"
                    name="pw"
                    size="lg"
                    type={showPw ? 'text' : 'password'}
                    className="w-full"
                    autoComplete="current-password"
                    value={pw}
                    onValueChange={setPw}
                    placeholder="輸入密碼"
                    clearLabel="清除密碼"
                    end={
                      <button
                        type="button"
                        onClick={() => setShowPw((s) => !s)}
                        aria-label={showPw ? '隱藏密碼' : '顯示密碼'}
                        className="cursor-pointer border-0 bg-transparent p-1 text-[var(--mute)] hover:text-[var(--accent)]"
                      >
                        {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    }
                  />
                </label>

                {err && (
                  <p role="alert" className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">
                    {err}
                  </p>
                )}

                <div className="mt-2 flex flex-col gap-3">
                  <PrimaryCommitBtn
                    className="w-full justify-center"
                    pendingLabel="登入中"
                    onAction={doLogin}
                  >
                    登入
                  </PrimaryCommitBtn>
                  <ActionBtn
                    variant="tinted"
                    className="w-full justify-center"
                    onClick={() => {
                      setErr('')
                      setMode('first')
                    }}
                  >
                    首次登入（用 4 位代碼設定密碼）
                  </ActionBtn>
                </div>
              </form>
            </>
          ) : (
            <>
              <h2 className="m-0 text-[1.75rem] font-bold text-[var(--ink)]">首次登入</h2>
              <p className="mt-1.5 mb-5 text-[0.9375rem] text-[var(--mute)]">
                輸入管理員提供的 4 位數字代碼並自行設定密碼（至少 6 個字）。
              </p>
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  void doFirstLogin().catch(() => undefined)
                }}
              >
                <label className="flex flex-col gap-1.5">
                  <span className="text-[1rem] font-semibold text-[var(--ink)]">帳號</span>
                  <AdaptiveInput
                    size="lg"
                    className="w-full"
                    autoComplete="username"
                    value={id}
                    onValueChange={setId}
                    clearLabel="清除帳號"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[1rem] font-semibold text-[var(--ink)]">
                    首次登入代碼（4 位數字）
                  </span>
                  <AdaptiveInput
                    size="lg"
                    className="w-full"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="例：0428"
                    value={code}
                    onValueChange={setCode}
                    clearLabel="清除代碼"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[1rem] font-semibold text-[var(--ink)]">
                    新密碼（至少 6 個字）
                  </span>
                  <AdaptiveInput
                    size="lg"
                    type="password"
                    className="w-full"
                    autoComplete="new-password"
                    value={pw1}
                    onValueChange={setPw1}
                    clearLabel="清除密碼"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[1rem] font-semibold text-[var(--ink)]">
                    再次輸入新密碼
                  </span>
                  <AdaptiveInput
                    size="lg"
                    type="password"
                    className="w-full"
                    autoComplete="new-password"
                    value={pw2}
                    onValueChange={setPw2}
                    clearLabel="清除密碼"
                  />
                </label>

                {err && (
                  <p role="alert" className="m-0 text-[0.9375rem] font-semibold text-[var(--coral)]">
                    {err}
                  </p>
                )}

                <div className="mt-2 flex flex-col gap-3">
                  <PrimaryCommitBtn
                    className="w-full justify-center"
                    pendingLabel="設定中"
                    onAction={doFirstLogin}
                  >
                    設定密碼並登入
                  </PrimaryCommitBtn>
                  <ActionBtn
                    variant="clear"
                    className="w-full justify-center"
                    onClick={() => {
                      setErr('')
                      setMode('login')
                    }}
                  >
                    返回一般登入
                  </ActionBtn>
                </div>
              </form>
            </>
          )}
        </SurfaceGlassCard>
      </div>
    </div>
  )
}
