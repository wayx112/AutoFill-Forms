/**
 * 用 Google 帳號登入：整頁跳去 Google 選帳號，再帶著登入權杖回到這裡。權杖由後端驗證（worker/src/google.js）。
 * 不用彈出視窗：iPhone 和加到主畫面的網站常常打不開。
 */
import { getSession, setSession, storage } from '@/api/client'

/** 登入後要回去的那一頁；有 id 的只給同一個人 */
export type Want = { id?: string; route: string } | null
/** 這次跳去 Google 帶著的東西。離開網頁就沒有記憶體了，所以存在這台裝置，回來就刪掉 */
interface Trip {
  /** 亂數原文。Google 只看得到它的雜湊，所以只撿到網址裡的權杖不能登入 */
  nonce: string
  state: string
  at: number
  want: Want
}
const TRIP = 'rf_google'
const LIMIT = 10 * 60_000

function readTrip(): Trip | null {
  try {
    const raw = sessionStorage.getItem(TRIP)
    if (raw) return JSON.parse(raw) as Trip
  } catch {
    /* ignore */
  }
  return storage.get<Trip>(TRIP)
}
function writeTrip(v: Trip | null) {
  try {
    if (v == null) sessionStorage.removeItem(TRIP)
    else sessionStorage.setItem(TRIP, JSON.stringify(v))
  } catch {
    storage.set(TRIP, v)
  }
  if (v == null) storage.set(TRIP, null)
}

/** 剛從 Google 回來的結果；credential 是空的＝沒有完成（按了取消、放太久、不是從這裡出發的） */
let back: { credential: string; nonce: string; want: Want } | null = null

/** 畫面出來之前先叫：把權杖從網址拿走，不留在網址列，也不讓路由當成頁面 */
export function takeGoogleReturn() {
  const q = new URLSearchParams(location.hash.slice(1))
  const token = q.get('id_token') || ''
  if (!q.get('state') || !(token || q.has('error'))) return
  history.replaceState(null, '', '#login')
  const trip = readTrip()
  writeTrip(null)
  const mine = !!trip && trip.state === q.get('state') && Date.now() - trip.at < LIMIT
  if (mine && token) {
    back = { credential: token, nonce: trip.nonce, want: trip.want }
    // 共用的電腦：別的分頁可能還登入著上一個人，不能用他的身分打開
    setSession(null)
  } else if (!getSession()) back = { credential: '', nonce: '', want: mine ? trip.want : null }
}

/** 只拿一次，才不會之後登出又看到 */
export function googleReturn() {
  const b = back
  back = null
  return b
}
export const googleWant = (): Want => back?.want ?? null

/** 權杖裡的 Email，只用來顯示剛才選了哪個帳號；是不是真的由後端驗證 */
export function tokenEmail(credential: string): string {
  try {
    return String(JSON.parse(atob(credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '')
  } catch {
    return ''
  }
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** 跳去 Google 選帳號。不能在這裡登入的瀏覽器會丟 google_app */
export async function goGoogle(want: Want) {
  const ua = navigator.userAgent
  // Google 不讓人在別的 App 裡的瀏覽器登入。LINE 可以請它改用手機的瀏覽器打開；試過還在 LINE 裡就說明
  if (/\bLine\//.test(ua) && !location.search.includes('openExternalBrowser')) {
    location.href = `./?openExternalBrowser=1#${want?.route || 'login'}`
    return
  }
  if (/\bLine\/|\bFBA[NV]\b|Instagram|; wv\)/.test(ua)) throw new Error('google_app')
  const nonce = hex(crypto.getRandomValues(new Uint8Array(32)).buffer)
  const trip: Trip = { nonce, state: crypto.randomUUID(), at: Date.now(), want }
  writeTrip(trip)
  location.assign(
    'https://accounts.google.com/o/oauth2/v2/auth?' +
      new URLSearchParams({
        client_id: window.GOOGLE_ID!,
        redirect_uri: new URL('./', location.href.split(/[?#]/)[0]).href,
        response_type: 'id_token',
        scope: 'openid email',
        nonce: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce))),
        state: trip.state,
        // 共用的電腦：每次都先選帳號，不直接用上一個人的
        prompt: 'select_account',
      }),
  )
}
