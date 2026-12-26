import { useEffect, useLayoutEffect, useState } from 'react'
import { fetchLoginLook, formatError, LOGIN_LOOKS, rpcFirstLogin, rpcLogin, storage, toLook, type LoginLook } from '@/api/client'
import type { SessionInfo } from '@/api/types'
import { PwInput } from '@/components/layout/Shell'
import { Err } from '@/components/ui/kit'
import { GlassLotus } from './GlassLotus'

interface LoginViewProps {
  orgName?: string
  /** 用到一半被強制登出，不是自己按登出 */
  kicked?: boolean
  onSuccess: (sess: SessionInfo) => void
}

/** 先用這台裝置上次看到的樣子，再問後端有沒有換過 */
function useLook() {
  const [look, setLook] = useState<LoginLook>(() => toLook(storage.get('rf_look')))
  useEffect(() => {
    void fetchLoginLook().then((now) => {
      if (!now) return
      storage.set('rf_look', now)
      setLook(now)
    })
  }, [])
  return look
}

/** 手機：狀態列的顏色跟著最上面那片底色，離開登入畫面再換回來 */
function useTopColor(look: LoginLook) {
  useLayoutEffect(() => {
    if (!window.matchMedia('(max-width: 959.98px)').matches) return
    const tags = [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')]
    const was = tags.map((t) => t.content)
    const color = getComputedStyle(document.querySelector('.login')!).getPropertyValue('--sky').trim()
    tags.forEach((t) => (t.content = color))
    return () => tags.forEach((t, i) => (t.content = was[i]))
  }, [look])
}

export function LoginView({ orgName, kicked, onSuccess }: LoginViewProps) {
  const look = useLook()
  const lily = look === LOGIN_LOOKS[0]
  useTopColor(look)
  const [first, setFirst] = useState(false)
  const [id, setId] = useState(() => storage.get<string>('rf_lastid') || '')
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function go() {
    const who = id.trim()
    const bad = !who
      ? '請輸入帳號。'
      : !first
        ? !pw
          ? '請輸入密碼。第一次登入請按下面的按鈕，用代碼設定密碼。'
          : ''
        : !/^\d{4}$/.test(code.trim())
          ? '代碼是 4 個數字。'
          : p1.length < 6
            ? '密碼至少 6 個字。'
            : p1 !== p2
              ? '兩次輸入的密碼不一樣。'
              : ''
    setErr(bad)
    if (bad) return
    setBusy(true)
    try {
      onSuccess(first ? await rpcFirstLogin(who, code.trim(), p1) : await rpcLogin(who, pw))
    } catch (e) {
      setErr(formatError(e))
      setBusy(false)
    }
  }

  return (
    <main className={lily ? 'login lily' : 'login'}>
      {lily && (
        <div className="sky">
          <GlassLotus />
        </div>
      )}
      <div className={first ? 'door first' : 'door'}>
        <div className="brand">
          {lily ? (
            <img className="logo" src="./logo.svg" alt="雙福寶長照社團法人" />
          ) : (
            <div className="mark">
              <img src="./logo.svg" alt="雙福寶" />
            </div>
          )}
          <h1 className="t1">例行表單系統</h1>
          <p className="sub">{orgName || '雙福寶佛門老人長期照顧機構'}</p>
        </div>
        <div className="box">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              void go()
            }}
          >
            {first && (
              <div className="lead">
                <h2 className="t2">第一次登入</h2>
                <p className="sub">用管理員給你的 4 位數代碼，設定自己的密碼。</p>
              </div>
            )}
            {kicked && !first && (
              <p className="say">
                <span>你已被登出，請重新登入。</span>
                <span>填到一半的表單還在這台裝置裡。</span>
              </p>
            )}
            <div className="acct">
              <div>
                <label className="lab" htmlFor="lid">
                  帳號
                </label>
                <input
                  id="lid"
                  className="in"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder=" "
                  value={id}
                  onChange={(e) => setId(e.target.value)}
                />
              </div>
              {first ? (
                <>
                  <div>
                    <label className="lab" htmlFor="code">
                      4 位數代碼
                    </label>
                    <input
                      id="code"
                      className="in"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder=" "
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </div>
                  <PwInput id="lp1" label="新密碼（至少 6 字）" value={p1} auto="new-password" onChange={setP1} />
                  <PwInput id="lp2" label="再輸入一次新密碼" value={p2} auto="new-password" onChange={setP2} />
                </>
              ) : (
                <PwInput id="lpw" label="密碼" value={pw} auto="current-password" onChange={setPw} />
              )}
            </div>
            {err && <Err>{err}</Err>}
            <button type="submit" className="btn go big" disabled={busy}>
              {busy ? '登入中…' : first ? '設定密碼並登入' : '登入'}
            </button>
            <button
              type="button"
              className="btn big alt"
              disabled={busy}
              onClick={() => {
                // 共用的電腦：換畫面時不留著打到一半的密碼和代碼
                setErr('')
                setPw('')
                setCode('')
                setP1('')
                setP2('')
                setFirst(!first)
              }}
            >
              {first ? '回到登入' : '第一次登入'}
            </button>
          </form>
          <p className="note">{first ? '代碼忘記或過期，請找系統管理員。' : '忘記密碼請找系統管理員。'}</p>
          {!first && <p className="note w-only">共用的電腦用完請登出。</p>}
        </div>
      </div>
    </main>
  )
}
