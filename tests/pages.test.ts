// 檢查 docs/ 產物和要推到 Google 的程式（scripts/gas.ts 轉出來的）
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { gasFiles, VERSION } from '../scripts/gas.ts';

test('GitHub Pages 產物 docs/index.html 存在且包含最新 VERSION', () => {
  const html = fs.readFileSync(path.join(import.meta.dirname, '../docs/index.html'), 'utf8');
  assert.ok(html.includes(`window.APP_VERSION=${JSON.stringify(VERSION)}`), 'docs/index.html 版號與 VERSION 不一致，請執行 node scripts/build-pages.ts');
  assert.ok(html.includes('window.API_URL='), 'docs/index.html 缺少 window.API_URL 注入');
});

test('推到 Google 的程式：版本號和 VERSION 一致，每個檔都是看得懂的 JavaScript', () => {
  const files = gasFiles();
  assert.ok(files.find(f => f.name === 'Version.gs').code.includes(`var APP_VERSION_ = '${VERSION}';`));
  files.forEach(f => assert.doesNotThrow(() => new vm.Script(f.code), f.name));
});

test('管理頁的程式和 zod 不在主程式裡，沒有管理權限的人才不會下載', () => {
  const dir = path.join(import.meta.dirname, '../docs/assets'), files = fs.readdirSync(dir), read = f => fs.readFileSync(path.join(dir, f), 'utf8');
  const admin = files.filter(f => /^AdminView-.*\.js$/.test(f));
  assert.strictEqual(admin.length, 1, '找不到分開的管理頁程式：' + files.join('、'));
  assert.ok(read(admin[0]).includes('ZodError'), 'zod 應該跟管理頁放在一起');
  files.filter(f => /\.js$/.test(f) && f !== admin[0]).forEach(f => assert.ok(!read(f).includes('ZodError'), f + ' 裡有 zod'));
  assert.ok(!fs.readFileSync(path.join(import.meta.dirname, '../docs/index.html'), 'utf8').includes('AdminView'), '首頁不能先載入管理頁的程式');
});

test('改版很多次之後，裝置裡只留最近用過的程式檔', async () => {
  const kept = new Map(), on: any = {}, base = 'https://x.example/site/';
  const cache = {      // 有的瀏覽器覆蓋時不會換順序，這裡照那種做
    put: async (r, res) => { kept.set(r.url, res); }, delete: async r => kept.delete(r.url), keys: async () => [...kept.keys()].map(url => ({ url })), addAll: async () => {}
  };
  const self = { location: { origin: 'https://x.example' }, addEventListener: (n, f) => { on[n] = f; }, skipWaiting() {}, clients: { claim() {} } };
  const caches = { open: async () => cache, match: async r => kept.get(r.url) };
  new Function('self', 'caches', 'fetch', 'Response', fs.readFileSync(path.join(import.meta.dirname, '../docs/sw.js'), 'utf8'))(self, caches, async () => ({ ok: true, clone: () => 'copy' }), {});
  const get = async url => { const jobs = []; let main; on.fetch({ request: { method: 'GET', url }, respondWith: p => { main = p; }, waitUntil: p => jobs.push(p) }); await main; await Promise.all(jobs); };
  const names = v => ['vendor-react-A.js', 'index-' + v + '.js', 'index-' + v + '.css'].map(f => base + 'assets/' + f);
  await get(base);
  for (let v = 1; v <= 30; v++) for (const u of names(v)) await get(u);
  const files = [...kept.keys()].filter(u => u.includes('/assets/'));
  assert.strictEqual(files.length, 20);
  names(30).concat(names(29)).forEach(u => assert.ok(kept.has(u), u + ' 還在用，不能清掉'));
  assert.ok(kept.has(base), '首頁不算在內');
});
