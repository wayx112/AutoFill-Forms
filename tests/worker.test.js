const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function makeKV() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async put(k, v) { m.set(k, String(v)); },
    _map: m
  };
}

test('Cloudflare Worker 快取命中、使用者隔離、寫入失效與 /purge 驗證', async () => {
  const mod = await import(pathToFileURL(path.join(__dirname, '../worker/index.js')).href);
  const worker = mod.default;

  const kv = makeKV();
  const env = { GAS_URL: 'https://gas.example/exec', SYNC_KEY: 'secret-sync-123', CACHE: kv };
  let gasCalls = 0;
  let gasPayload = { res: { ok: 1, v: 1 } };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    gasCalls++;
    return new Response(JSON.stringify(gasPayload), { status: 200 });
  };

  try {
    // 1. /health
    const h = await worker.fetch(new Request('https://w.example/health'), env);
    assert.strictEqual(h.status, 200);
    assert.strictEqual((await h.json()).ok, true);

    const exp = Date.now() + 3600e3;
    const tokA = `alice|${exp}|salt1234|sigA`;
    const tokB = `bob|${exp}|salt5678|sigB`;
    const req = (body) => new Request('https://w.example/', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });

    // 2. 首次讀取 MISS，第二次相同 token 命中 HIT（不呼叫 GAS）
    const r1 = await worker.fetch(req({ fn: 'boot', tok: tokA, args: [true] }), env);
    assert.strictEqual(r1.headers.get('X-Cache'), 'MISS');
    assert.strictEqual(gasCalls, 1);

    const r2 = await worker.fetch(req({ fn: 'boot', tok: tokA, args: [true] }), env);
    assert.strictEqual(r2.headers.get('X-Cache'), 'HIT');
    assert.strictEqual(gasCalls, 1);
    assert.deepStrictEqual(await r2.json(), gasPayload);

    // 3. 不同使用者的 token 不可共享快取
    const rB = await worker.fetch(req({ fn: 'boot', tok: tokB, args: [true] }), env);
    assert.strictEqual(rB.headers.get('X-Cache'), 'MISS');
    assert.strictEqual(gasCalls, 2);

    // 4. 寫入 API 會立刻清除快取，下次讀取重新打 GAS
    gasPayload = { res: { ok: 1, v: 2 } };
    const rw = await worker.fetch(req({ fn: 'saveRecord', tok: tokA, args: [{}] }), env);
    assert.strictEqual(rw.headers.get('X-Cache'), 'BYPASS');
    assert.strictEqual(gasCalls, 3);

    const r3 = await worker.fetch(req({ fn: 'boot', tok: tokA, args: [true] }), env);
    assert.strictEqual(r3.headers.get('X-Cache'), 'MISS');
    assert.strictEqual(gasCalls, 4);
    assert.deepStrictEqual(await r3.json(), { res: { ok: 1, v: 2 } });

    // 5. /purge 錯誤金鑰回 403，正確金鑰回 200 並清快取
    const pBad = await worker.fetch(new Request('https://w.example/purge', {
      method: 'POST', headers: { 'x-sync-key': 'wrong' }
    }), env);
    assert.strictEqual(pBad.status, 403);

    const pOk = await worker.fetch(new Request('https://w.example/purge', {
      method: 'POST', headers: { 'x-sync-key': 'secret-sync-123' }
    }), env);
    assert.strictEqual(pOk.status, 200);

    const r4 = await worker.fetch(req({ fn: 'boot', tok: tokA, args: [true] }), env);
    assert.strictEqual(r4.headers.get('X-Cache'), 'MISS');
    assert.strictEqual(gasCalls, 5);
  } finally {
    globalThis.fetch = origFetch;
  }
});
