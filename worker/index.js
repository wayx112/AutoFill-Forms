/**
 * 例行表單系統：Cloudflare Worker 邊緣快取代理
 *
 * 運作方式：
 * - 讀取型 API（READ_FNS）：檢查登入憑證未過期後，以「快取版本號 + 憑證雜湊 + API 名稱 + 參數雜湊」查詢 KV。
 *   命中直接由 Cloudflare 邊緣節點回傳（約 0.05–0.15 秒）；未命中才轉發 Apps Script 並寫入快取。
 * - 寫入型 API：直接轉發 Apps Script，成功後立刻遞增快取版本號（舊快取瞬間失效）。
 * - POST /purge：供試算表 onEdit / onChange 觸發器呼叫（驗證 X-Sync-Key），直接編輯試算表也能立刻清除快取。
 * - 權限與資料安全：快取只會在 Apps Script 驗證通過後才建立，且每個使用者的快取彼此隔離。
 */

const READ_FNS = new Set([
  'boot', 'myTodo', 'listForms', 'openForm', 'openRecord', 'newRecord',
  'listRecords', 'reviewQueue', 'overview', 'listAccounts', 'listStaffPage',
  'listDuties', 'getSettings', 'getLog', 'listFormConfig'
]);

const MAX_TTL = 3600; // 最長快取 1 小時（資料異動會立刻換版本號失效）

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key',
  'Access-Control-Max-Age': '86400'
};

function jsonRes(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str)));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function tokenExp(tok) {
  if (typeof tok !== 'string') return 0;
  const parts = tok.split('|');
  if (parts.length !== 4 || !parts[0] || !parts[2] || !parts[3]) return 0;
  const exp = Number(parts[1]);
  return Number.isFinite(exp) ? exp : 0;
}

async function getVer(kv) {
  if (!kv) return '0';
  return (await kv.get('ver')) || '0';
}

async function bumpVer(kv) {
  const ver = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  if (kv) await kv.put('ver', ver);
  return ver;
}

async function forwardToGas(gasUrl, rawBody) {
  const res = await fetch(gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: rawBody,
    redirect: 'follow'
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('bad_gas_response');
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
      return jsonRes({ ok: true, service: 'autofill-forms-api', hasCache: !!env.CACHE });
    }

    if (request.method === 'POST' && url.pathname === '/purge') {
      const key = request.headers.get('x-sync-key') || '';
      if (!env.SYNC_KEY || !timingSafeEqual(key, env.SYNC_KEY)) {
        return jsonRes({ err: 'forbidden' }, 403);
      }
      const ver = await bumpVer(env.CACHE);
      return jsonRes({ ok: true, ver });
    }

    if (request.method !== 'POST') {
      return jsonRes({ err: 'method_not_allowed' }, 405);
    }

    if (!env.GAS_URL) {
      return jsonRes({ err: 'missing_gas_url' }, 500);
    }

    let rawBody, payload;
    try {
      rawBody = await request.text();
      payload = JSON.parse(rawBody || '{}');
    } catch {
      return jsonRes({ err: 'bad_json' }, 400);
    }

    const fn = String(payload.fn || '');
    const tok = payload.tok || '';
    const args = Array.isArray(payload.args) ? payload.args : [];
    const isRead = READ_FNS.has(fn);
    const kv = env.CACHE;

    // 1. 讀取型請求：先查 KV 快取（僅限憑證格式有效且尚未過期）
    let cacheKey = '';
    let ttl = 0;
    if (isRead && kv) {
      const exp = tokenExp(tok);
      const remainSec = Math.floor((exp - Date.now()) / 1000);
      if (remainSec > 5) {
        ttl = Math.min(MAX_TTL, Math.max(60, remainSec));
        const [ver, tokHash, argsHash] = await Promise.all([
          getVer(kv),
          sha256Hex(tok),
          sha256Hex(JSON.stringify(args))
        ]);
        cacheKey = `c:${ver}:${tokHash}:${fn}:${argsHash}`;
        const cached = await kv.get(cacheKey);
        if (cached != null) {
          return new Response(cached, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Cache': 'HIT',
              ...CORS_HEADERS
            }
          });
        }
      }
    }

    // 2. 轉發給 Apps Script
    let data;
    try {
      data = await forwardToGas(env.GAS_URL, rawBody);
    } catch {
      return jsonRes({ err: 'network' }, 502);
    }

    // 3. 讀取成功寫入快取；寫入成功則立刻換版本號使舊快取失效
    if (!data.err && kv) {
      if (isRead && cacheKey) {
        const serialized = JSON.stringify(data);
        const putTask = kv.put(cacheKey, serialized, { expirationTtl: ttl });
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putTask);
        else await putTask;
      } else if (!isRead && fn !== 'login') {
        await bumpVer(kv);
      }
    }

    return jsonRes(data, 200, { 'X-Cache': isRead ? 'MISS' : 'BYPASS' });
  }
};
