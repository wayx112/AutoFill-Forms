import { useEffect, useLayoutEffect, useState } from 'react'
import { errorCode, fetchLoginLook, formatError, LOGIN_LOOKS, rpcFirstLogin, rpcGoogleLogin, rpcLogin, storage, toLook, type LoginLook } from '@/api/client'
import type { SessionInfo } from '@/api/types'
import { PwInput } from '@/components/layout/Shell'
import { Err } from '@/components/ui/kit'
import { goGoogle, googleReturn, tokenEmail, type Want } from '@/lib/google'
import { GlassLotus } from './GlassLotus'

interface LoginViewProps {
  orgName?: string
  /** 用到一半被強制登出，不是自己按登出 */
  kicked?: boolean
  /** 登入後要回去的那一頁，跳去 Google 之前要先記住 */
  want?: Want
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

export function LoginView({ orgName, kicked, want = null, onSuccess }: LoginViewProps) {
  const look = useLook()
  const lily = look === LOGIN_LOOKS[0]
  useTopColor(look)
  const [first, setFirst] = useState(false)
  /** 第一次用這個 Google 帳號：留著 Google 給的權杖，等輸入代碼。askId＝光靠代碼認不出是誰，要連帳號一起填 */
  const [link, setLink] = useState<{ credential: string; nonce: string; askId?: boolean } | null>(null)
  const [id, setId] = useState(() => storage.get<string>('rf_lastid') || '')
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [err, setErr] = useState('')
  /** 正在登入的是哪一顆按鍵 */
  const [busy, setBusy] = useState<'' | 'pw' | 'google'>('')

  async function run(kind: 'pw' | 'google', login: () => Promise<SessionInfo | void>) {
    setErr('')
    setBusy(kind)
    try {
      const sess = await login()
      if (sess) onSuccess(sess)
    } catch (e) {
      setErr(formatError(e))
      setBusy('')
    }
  }

  /** 拿著 Google 的權杖登入；還不認得這個 Google 帳號就換成輸入代碼的畫面 */
  const withGoogle = (p: { credential: string; nonce: string }, more?: { code: string; id: string }) =>
    run('google', async () => {
      try {
        return await rpcGoogleLogin({ credential: p.credential, nonce: p.nonce, ...more })
      } catch (e) {
        const c = errorCode(e)
        if (c === 'google_new') {
          setBusy('')
          return setLink(p)
        }
        if (c === 'code_id' && link) {
          setLink({ ...link, askId: true })
          setId('')
        }
        if (c === 'wrong_code' && !more?.id) throw new Error('code_only')
        // 放太久，Google 的權杖過期了：從頭再按一次
        if (c === 'google_failed') setLink(null)
        throw e
      }
    })

  // 剛從 Google 選好帳號回來：接著登入
  useEffect(() => {
    const back = googleReturn()
    if (back?.credential) void withGoogle(back)
    else if (back) setErr(formatError('google_failed'))
    // 到了 Google 又按瀏覽器的返回：畫面是原樣拿回來的，按鍵要能再按
    const onShow = (e: PageTransitionEvent) => e.persisted && setBusy('')
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function go() {
    const who = id.trim()
    if (link) {
      const bad = link.askId && !who ? '請輸入帳號。' : !/^\d{4}$/.test(code.trim()) ? '代碼是 4 個數字。' : ''
      setErr(bad)
      if (!bad) await withGoogle(link, { code: code.trim(), id: link.askId ? who : '' })
      return
    }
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
    if (!bad) await run('pw', () => (first ? rpcFirstLogin(who, code.trim(), p1) : rpcLogin(who, pw)))
  }

  /** 換畫面。共用的電腦：不留著打到一半的密碼和代碼 */
  function turn(toFirst: boolean) {
    setErr('')
    setPw('')
    setCode('')
    setP1('')
    setP2('')
    setLink(null)
    setFirst(toFirst)
  }

  /** 要輸入代碼的兩種畫面：自己設密碼、接上 Google */
  const coded = first || !!link

  return (
    <main className={lily ? 'login lily' : 'login'}>
      {lily && (
        <div className="sky">
          <GlassLotus />
        </div>
      )}
      <div className={coded ? 'door first' : 'door'}>
        <div className="brand">
          {lily ? (
            <div className="logo">
              <img className="mark" src="./favicon.svg" alt="" />
              <img className="words" src="./logo.svg" alt="雙福寶長照社團法人" />
            </div>
          ) : (
            <img className="mark" src="./favicon.svg" alt="雙福寶" />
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
            {link && (
              <div className="lead">
                <h2 className="t2">第一次用 Google 登入</h2>
                <p className="sub">輸入管理員給你的 4 位數代碼，只要這一次。</p>
              </div>
            )}
            {kicked && !coded && (
              <p className="say">
                <span>你已被登出，請重新登入。</span>
                <span>填到一半的表單還在這台裝置裡。</span>
              </p>
            )}
            <div className="acct">
              {(!link || link.askId) && (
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
              )}
              {coded && (
                <div>
                  <label className="lab" htmlFor="code">
                    4 位數代碼
                  </label>
                  <input
                    id="code"
                    className="in"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus={!!link}
                    placeholder=" "
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>
              )}
              {link ? null : first ? (
                <>
                  <PwInput id="lp1" label="新密碼（至少 6 字）" value={p1} auto="new-password" onChange={setP1} />
                  <PwInput id="lp2" label="再輸入一次新密碼" value={p2} auto="new-password" onChange={setP2} />
                </>
              ) : (
                <PwInput id="lpw" label="密碼" value={pw} auto="current-password" onChange={setPw} />
              )}
            </div>
            {err && <Err>{err}</Err>}
            <button type="submit" className="btn go big" disabled={!!busy}>
              {busy === 'pw' || (busy && link) ? '登入中…' : first ? '設定密碼並登入' : '登入'}
            </button>
            {!!window.GOOGLE_ID && !coded && (
              <button type="button" className="btn big goog" disabled={!!busy} onClick={() => void run('google', () => goGoogle(want))}>
                <GoogleMark />
                {busy === 'google' ? '登入中…' : '使用 Google 帳號登入'}
              </button>
            )}
            <button
              type="button"
              className="btn big alt"
              disabled={!!busy}
              onClick={() => turn(!coded)}
            >
              {coded ? '回到登入' : '第一次登入'}
            </button>
          </form>
          <p className="note">
            {link && <span>Google 帳號：{tokenEmail(link.credential)}</span>}
            <span>{coded ? '代碼忘記或過期，請找系統管理員。' : '忘記密碼請找系統管理員。'}</span>
            {!coded && <span className="w-only">共用的電腦用完請登出。</span>}
          </p>
        </div>
      </div>
    </main>
  )
}

/** Google 規定要用原本的四個顏色，不能改 */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}
