// 本機預覽：用模擬的 Google 服務跑後端，開 http://localhost:8787 看網頁。
// 執行：TZ=Asia/Taipei node tests/preview.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { load, FORMS, STAFF } = require('./harness');

const h = load({ '表單清單': FORMS, '員工': STAFF });
h.run('staffTable_()');
const sh = h.sheets['員工'], head = sh.d[0];
[['許泰彬', 'admin'], ['朱淑靜', 'chu'], ['王又生', 'wang'], ['李婕瑀', 'lee']].forEach(([n, id]) => {
  const r = sh.d.findIndex(x => x[0] === n) + 1;
  sh.set(r, head.indexOf('帳號') + 1, id); sh.set(r, head.indexOf('密碼') + 1, 'pass1234');
});
h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -20)))");

const shim = `<script>window.google={script:{run:(function mk(ok,fail){return new Proxy({},{get(_,fn){
 if(fn==='withSuccessHandler')return f=>mk(f,fail);if(fn==='withFailureHandler')return f=>mk(ok,f);
 return(...a)=>fetch('/rpc',{method:'POST',body:JSON.stringify({fn,a})}).then(r=>r.json()).then(x=>x.err?fail&&fail(new Error(x.err)):ok&&ok(x.res))}})})(),history:{push(){},replace(){},setChangeHandler(){}},url:{getLocation(cb){setTimeout(()=>cb({hash:""}),0)}}}};</script>`;

http.createServer((req, res) => {
  if (req.url === '/rpc') {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => {
      const { fn, a } = JSON.parse(b);
      let out;
      try { out = { res: fn === 'login' ? h.login(...a) : h.api(a[0], a[1], ...(a[2] || [])) }; } catch (e) { out = { err: e.message }; }
      res.setHeader('content-type', 'application/json');
      setTimeout(() => res.end(JSON.stringify(out)), Number(process.env.DELAY || 0));   // DELAY=毫秒：模擬伺服器慢
    });
    return;
  }
  // GitHub Pages 版：http://localhost:8787/pages/ ，後端走 /api（模擬 doPost）
  if (req.url === '/api' && req.method === 'POST') {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => {
      h.run('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false;');
      const out = h.ctx.doPost({ postData: { contents: b } }).s;
      res.setHeader('content-type', 'application/json');
      setTimeout(() => res.end(out), Number(process.env.DELAY || 0));
    });
    return;
  }
  if (req.url.startsWith('/pages/')) {
    const f = req.url.slice(7).split('?')[0] || 'index.html';
    const fp = path.join(__dirname, '../docs', path.basename(f));
    if (!fs.existsSync(fp)) { res.statusCode = 404; return res.end(); }
    let body = fs.readFileSync(fp);
    if (f === 'index.html') body = body.toString().replace(/window\.API_URL=[^;]+;/, 'window.API_URL="/api";');
    res.setHeader('content-type', f.endsWith('.png') ? 'image/png' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html; charset=utf-8');
    return res.end(body);
  }
  const logo = h.run('LOGO_B64');
  const html = fs.readFileSync(path.join(__dirname, '../apps-script/Index.html'), 'utf8').replace('<?= logo ?>', logo).replace('<?= appVersion ?>', require('../scripts/build-pages').VERSION).replace("<?!= include('UiKit') ?>", fs.readFileSync(path.join(__dirname, '../apps-script/UiKit.html'), 'utf8')).replace('<head>', '<head>' + shim);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(html);
}).listen(8787, () => console.log('http://localhost:8787'));
