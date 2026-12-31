import type { BootData, SessionInfo } from './types'

declare global {
  interface Window {
    API_URL?: string
    APP_VERSION?: string
    /** 用 Google 帳號登入的用戶端 ID；空的＝沒有開放 */
    GOOGLE_ID?: string
  }
}

export const ERR_MESSAGES: Record<string, string> = {
  timeout: '伺服器 90 秒沒有回應，請重新整理再試一次。',
  network: '連不到伺服器，請確認網路後重新整理。',
  need_login: '你已被登出，請重新登入。',
  forbidden: '沒有權限做這件事。',
  bad_login: '帳號或密碼不正確。',
  off_duty: '這個帳號不是在職，不能登入。',
  google_failed: 'Google 登入沒有完成，請再試一次。',
  google_app: '請用 Safari 或 Chrome 打開再登入。',
  google_new: '第一次用這個 Google 帳號登入，請輸入 4 位數代碼。',
  code_id: '請把帳號也填上，和代碼一起確認。',
  wrong_code: '帳號或代碼不正確。',
  code_only: '代碼不正確，或已經過期。',
  expired_code: '代碼過期或錯太多次，要重新產生。',
  locked: '錯誤次數太多，請 10 分鐘後再試。',
  no_role: '這個帳號還沒有職位，不能登入。',
  no_form: '找不到這張表單。',
  has_records: '這張表單已有填寫紀錄，不能刪除，請改用「停用」。',
  dup_item: '已有同名同項次的表單，請換一個名稱或項次。',
  bad_item: '項次代碼格式不對，請填像 A7 這樣的代碼，或留白。',
  no_name: '請填表單名稱。',
  no_period: '找不到這一期，可能已經變更週期設定，請回到表單重新選擇。',
  no_schema: '這張表單還沒有建立填寫頁。',
  bad_schema: '表單欄位設定格式不正確，請檢查區段與欄位代號。',
  no_rec: '找不到這筆紀錄，可能已被刪除。',
  locked_rec: '這份已核可，不能再修改。',
  need_comment: '退回時請寫意見。',
  too_big: '檔案太大（上限 10 MB）。',
  bad_type: '只能上傳照片（JPG、PNG、GIF、WebP、HEIC）或 PDF。',
  bad_pw: '密碼至少 6 個字。',
  bad_id: '帳號請用 2–40 個英文字母、數字或 . _ -。',
  dup_id: '這個帳號已經有人用了。',
  self_reset: '不能重設自己的密碼，請找另一位系統管理員。',
  no_account: '找不到這個人員，可能已被刪除，請重新整理。',
  bad_name: '請填姓名。',
  need_id: '設定密碼前請先填帳號。',
  bad_email: 'Email 格式不正確。',
  bad_title: '職務名稱不能空白，也不能有空格、頓號、逗號、斜線、括號或問號，最多 30 個字。',
  dup_title: '已經有這個職務了。',
  no_duty: '找不到這個職務，可能已經改名或移除，請重新整理。',
  duty_perm: '這個職務有你沒有的權限，請找系統管理員改。',
  duty_used: '還有表單的負責單位或督促單位是這個職務，不能移除。請先到「表單設定」改掉。',
  bad_tpl_type: '範本只能是 Word、Excel、PDF 或圖片。',
  sync_failed: '同步到 Cloudflare 失敗，請確認網址和金鑰。',
  gas_only: '這個功能要在 Google 端執行，請稍後再試。',
  convert_failed: 'Word／Excel 轉檔失敗，請再試一次，或先在雲端硬碟開成 Google 文件後貼上網址。',
  no_file: '找不到這個雲端硬碟檔案，或沒有權限開啟。',
  bad_setting: '設定值格式不正確。',
  bad_period: '期別不正確。',
  no_month: '這張表沒有月彙整。',
  conflict: '別人剛剛改過，請看過最新內容再存。',
  perm_needs: '有權限少了上一層，請重新勾選。',
  broken_rec: '這份的內容讀不出來，不能退回，請聯絡系統管理員。',
}

interface ErrBody {
  err?: string
  code?: string
  msg?: string
  detail?: ApiError['detail']
}

/** 新版後端除了代碼，還會給一句可以直接顯示的話；舊版只有代碼 */
export class ApiError extends Error {
  code: string
  /** 後端寫好的說明 */
  msg?: string
  /** 紀錄被別人改過時：誰、什麼時候 */
  detail?: { by?: string; at?: string; status?: string } | null
  constructor(e: ErrBody) {
    super(e.err || e.code)
    this.code = e.code || e.err || ''
    this.msg = e.msg
    this.detail = e.detail
  }
}

export const errorCode = (err: unknown) => (err instanceof ApiError ? err.code : '')

export function formatError(err: unknown): string {
  if (err instanceof ApiError && err.msg) return err.msg
  const m = String((err as { message?: string })?.message || err || '').replace(/^Error:\s*/, '')
  if (/^[[{]/.test(m)) return '操作沒有完成，請再試一次；還是不行的話請聯絡系統管理員。'
  if (/^missing:/.test(m)) return '還有必填欄位沒填：' + m.slice(8)
  if (/^rule:/.test(m)) return '有內容不符規定，請修正後再送出：' + m.slice(5)
  if (/^rule_bad:/.test(m)) return m.slice(9)
  const key = Object.keys(ERR_MESSAGES).find((k) => new RegExp(`\\b${k}\\b`).test(m))
  return key ? ERR_MESSAGES[key] : `發生錯誤：${m}`
}

export const storage = {
  get<T>(k: string): T | null {
    try {
      const raw = localStorage.getItem(k)
      return raw ? (JSON.parse(raw) as T) : null
    } catch {
      return null
    }
  },
  set(k: string, v: unknown) {
    try {
      if (v == null) localStorage.removeItem(k)
      else localStorage.setItem(k, JSON.stringify(v))
    } catch {
      /* ignore quota */
    }
  },
}

/** 後端登入時不一定會回傳帳號，憑證的第一段就是。沒有帳號就認不出是同一個人，重新登入時畫面會重來 */
function withId<T extends SessionInfo | null>(s: T): T {
  return s && !s.id ? { ...s, id: s.token.split('|')[0] } : s
}

export function getSession(): SessionInfo | null {
  return withId(storage.get<SessionInfo>('rf_sess'))
}

export function setSession(sess: SessionInfo | null) {
  storage.set('rf_sess', sess && { ...sess, at: Date.now() })
}

/**
 * 打開網站時，上次的登入是不是已經過期（憑證的第二段是到期時間）。過期就直接到登入畫面，不用先畫出上一個人的選單再問後端。
 * 裝置時間不準、剛登入就看起來過期的，不在這裡擋，一樣由後端決定。
 */
export function sessionDead({ token, at = 0 }: SessionInfo): boolean {
  const until = Number(token.split('|')[1])
  return until > at && until < Date.now()
}

/** 上次看到的身分和選單：下次打開時左邊選單先出現，不用等後端回覆 */
type Frame = Pick<BootData, 'who' | 'can' | 'perms'>
export function saveFrame({ who, can, perms }: Frame) {
  storage.set('rf_frame', { who, can, perms })
}
/** 還沒有存過（第一次登入）就先照職位推測，後端回覆後以後端為準 */
export function getFrame({ id, name, role }: SessionInfo): Frame {
  const level = ['', '填寫者', '副主任', '主任', '管理員', '系統管理員'].indexOf(role)
  const last = storage.get<Frame>('rf_frame')
  if (last?.who?.id === id && last.can) return last
  return { who: { id, name, role, level }, can: { review: level >= 2, overview: level >= 3, admin: level >= 5 } }
}

export function clearDrafts() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('rf_d_'))
      .forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore */
  }
}

let onForcedLogout: (() => void) | null = null

/** 登入過期、密碼被重設或帳號停用時要做的事：回登入頁 */
export function registerForcedLogout(fn: () => void) {
  onForcedLogout = fn
}

let onApiError: ((code: string) => void) | null = null

/** 每次後端回錯誤都會叫一次，用來把過期的選單或清單換新 */
export function registerErrorHandler(fn: (code: string) => void) {
  onApiError = fn
}

export function getApiUrl(): string {
  return window.API_URL || '/api'
}

export function getAppVersion(): string {
  return window.APP_VERSION || '0.0.0'
}

async function postRpc<T>(body: Record<string, unknown>): Promise<T> {
  const url = getApiUrl()
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), 90_000)
  let parsed: { res?: T } & ErrBody
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: ac.signal,
      redirect: 'follow',
    })
    parsed = (await r.json()) as typeof parsed
  } catch (e) {
    throw new Error((e as { name?: string })?.name === 'AbortError' ? 'timeout' : 'network')
  } finally {
    clearTimeout(timer)
  }
  if (parsed.err || parsed.code) {
    const e = new ApiError(parsed)
    onApiError?.(e.code)
    throw e
  }
  return parsed.res as T
}

/** 登入畫面的兩種樣子，在「系統設定」換；第一個是預設 */
export const LOGIN_LOOKS = ['滿版蓮花', '簡潔'] as const
export type LoginLook = (typeof LOGIN_LOOKS)[number]
export const toLook = (v: unknown): LoginLook => (v === LOGIN_LOOKS[1] ? v : LOGIN_LOOKS[0])

/** 還沒登入時問後端現在用哪一種；連不上就用這台裝置上次看到的 */
export async function fetchLoginLook(): Promise<LoginLook | null> {
  try {
    const r = await fetch(getApiUrl(), { signal: AbortSignal.timeout(8000) })
    const { login } = (await r.json()) as { login?: string }
    return login === undefined ? null : toLook(login)
  } catch {
    return null
  }
}

export async function rpcLogin(id: string, pw: string): Promise<SessionInfo> {
  const sess = withId(await postRpc<SessionInfo>({ fn: 'login', args: [id, pw] }))
  setSession(sess)
  storage.set('rf_lastid', id)
  return sess
}

export async function rpcFirstLogin(id: string, code: string, pw: string): Promise<SessionInfo> {
  const sess = withId(await postRpc<SessionInfo>({ fn: 'firstLogin', args: [id, code, pw] }))
  setSession(sess)
  storage.set('rf_lastid', id)
  return sess
}

/** credential＝Google 給的登入權杖，nonce＝這次登入的亂數原文。code＝第一次用這個 Google 帳號時的 4 位數代碼；id 只有後端要求時才填 */
export async function rpcGoogleLogin(p: { credential: string; nonce: string; code?: string; id?: string }): Promise<SessionInfo> {
  const sess = withId(await postRpc<SessionInfo>({ fn: 'googleLogin', params: p }))
  setSession(sess)
  return sess
}

/** 連結只開一般網址；javascript:、data: 這類回空字串，畫面就只顯示文字 */
export function safeHref(url: unknown): string {
  const s = String(url ?? '').trim()
  if (!s) return ''
  if (/^https?:\/\//i.test(s) || /^(\/|\.\/)/.test(s)) return s
  return ''
}

/** 登出時請後端把這張登入憑證作廢。不等結果，也不管成不成功：沒有網路時，這台裝置照樣要能登出 */
export function rpcLogout() {
  const tok = getSession()?.token
  if (!tok) return
  fetch(getApiUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ fn: 'logout', tok, params: {} }),
    keepalive: true,
  }).catch(() => {})
}

export async function apiCall<T = unknown>(fn: string, ...args: unknown[]): Promise<T> {
  const tok = getSession()?.token || ''
  try {
    return await postRpc<T>({ fn, tok, args })
  } catch (e) {
    // 只認現在這個登入：重新登入後才回來的舊請求，不能把新的登入也登出
    if (/\bneed_login\b/.test(errorCode(e)) && (getSession()?.token || '') === tok) {
      setSession(null)
      onForcedLogout?.()
    }
    // 不在重新登入後自動重送：下一個登入的可能是別人
    throw e
  }
}
