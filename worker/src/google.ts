// 用 Google 帳號登入：驗證 Google 發的登入權杖（ID token），通過才拿得到 Email。
// 規則：https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
import type { GoogleUser } from './types.ts';

const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISS = ['accounts.google.com', 'https://accounts.google.com'];
let certs: { at: number; until: number; keys: any[] } = { at: 0, until: 0, keys: [] };

const part = (s: string) => JSON.parse(new TextDecoder().decode(bytes(s)));
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const fail = () => new Error('google_failed');

/** Google 的公鑰會定期換，照回應的 Cache-Control 留著用；遇到沒看過的鑰匙也重新拿，但一分鐘最多一次。 */
async function certOf(kid: string) {
  const now = Date.now(), find = () => certs.keys.find(k => k.kid === kid && k.kty === 'RSA');
  if (now >= certs.until || (!find() && now - certs.at > 60000)) {
    try {
      const r = await fetch(CERTS, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('certs ' + r.status);
      const age = /max-age=(\d+)/.exec(r.headers.get('Cache-Control') || '');
      certs = { at: now, until: now + (age ? Number(age[1]) : 300) * 1000, keys: ((await r.json()) as any).keys || [] };
    } catch (e) {
      console.log('google certs failed', String(e));
      throw new Error('gas_bad_reply');
    }
  }
  return find();
}

/** p＝{credential: Google 發的權杖, nonce: 前端這次登入產生的亂數原文}。
 *  前端送給 Google 的 nonce 是亂數的 SHA-256（十六進位），所以只撿到權杖、不知道原文的人不能拿來登入。
 *  回傳 {email, own}；own＝Google 能保證這個信箱現在還是本人的（Gmail，或機構的 Google Workspace）。 */
export async function googleUser(p: any, clientId?: string): Promise<GoogleUser> {
  if (!clientId) throw new Error('google_off');
  const tok = p && p.credential, nonce = p && p.nonce;
  if (typeof tok !== 'string' || tok.length > 8192 || typeof nonce !== 'string' || !/^[\w-]{32,128}$/.test(nonce)) throw fail();
  const seg = tok.split('.');
  let head: any, c: any, sig: Uint8Array;
  try { if (seg.length !== 3) throw fail(); head = part(seg[0]); c = part(seg[1]); sig = bytes(seg[2]); } catch (e) { throw fail(); }
  if (!head || head.alg !== 'RS256' || !c) throw fail();
  const jwk = await certOf(head.kid);
  if (!jwk) throw fail();
  const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, alg, false, ['verify']);
  if (!await crypto.subtle.verify(alg, key, sig, new TextEncoder().encode(seg[0] + '.' + seg[1]))) throw fail();
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce)))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (ISS.indexOf(c.iss) < 0 || c.aud !== clientId || !(Number(c.exp) * 1000 > Date.now()) || c.nonce !== sum) throw fail();
  const email = String(c.email || '').trim().toLowerCase();
  if (!email || String(c.email_verified) !== 'true') throw fail();
  return { email, own: /@(gmail|googlemail)\.com$/.test(email) || !!c.hd, exp: Number(c.exp) * 1000, nonceHash: sum };
}
