// 本機預覽：用模擬的 Google 服務跑後端，開 http://localhost:8787 看打包版網頁（或搭配 web/ 的 Vite 開發伺服器代理 /api）。
// 帳號見下面的 IDS，密碼都是 pass1234。
// 執行：TZ=Asia/Taipei node tests/preview.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { load, FORMS, STAFF } = require('./harness');

// 四個院區：民雄和大林已經啟用，虎尾、斗南還沒。林大同在總部，看得到全部
const MORE = [
  ['周大林', '主任', '主任室', '是', '主任', '主任', ''],
  ['徐大林', '總務', '行政組', '是', '防火管理人、護理師', '填寫者', ''],
  ['何虎尾', '護理師', '護理組', '是', '護理師', '填寫者', ''],
];
const IDS = { 張大明: 'admin', 林大同: 'hq', 陳小美: 'chen', 王小明: 'wang', 李小華: 'lee', 周大林: 'chou', 徐大林: 'hsu', 何虎尾: 'ho' };
const h = load({ '表單清單': FORMS, '員工': STAFF.slice(0, 8).map(r => (r[0] === '林大同' ? r.map((v, i) => (i === 4 ? '執行長、防火管理人' : v)) : r)).concat(MORE) });
h.run('staffTable_()');
const sh = h.sheets['員工'], head = sh.d[0];
Object.entries(IDS).forEach(([n, id]) => {
  const r = sh.d.findIndex(x => x[0] === n) + 1, set = (c, v) => sh.set(r, head.indexOf(c) + 1, v);
  set('帳號', id); set('密碼', 'pass1234'); set('院區', id === 'hq' ? '總部' : (/大林$|虎尾$/.exec(n) || ['民雄'])[0]);
});
h.run("saveSetting_('院區清單', '民雄、大林、虎尾、斗南')");
h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -20)))");
h.run("saveSetting_('啟用日期（大林）', ymd_(addDays_(new Date(), -5)))");

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const docsDir = path.join(__dirname, '../docs');

function serveDocs(urlPath, res) {
  const clean = urlPath.split('?')[0].replace(/^\/(pages\/)?/, '') || 'index.html';
  const fp = path.resolve(docsDir, clean);
  if (!fp.startsWith(docsDir) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    res.statusCode = 404;
    return res.end('Not found');
  }
  const ext = path.extname(fp).toLowerCase();
  let body = fs.readFileSync(fp);
  if (clean === 'index.html') {
    body = Buffer.from(body.toString('utf8').replace(/window\.API_URL=[^;]+;/, 'window.API_URL="/api";'));
  }
  res.setHeader('content-type', MIME[ext] || 'application/octet-stream');
  res.end(body);
}

const PORT = Number(process.env.PORT || 8787);

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

  if (req.url === '/rpc') {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => {
      const { fn, a } = JSON.parse(b);
      let out;
      try { out = { res: fn === 'login' ? h.login(...a) : h.api(a[0], a[1], ...(a[2] || [])) }; } catch (e) { out = { err: e.message }; }
      res.setHeader('content-type', 'application/json; charset=utf-8');
      setTimeout(() => res.end(JSON.stringify(out)), Number(process.env.DELAY || 0));
    });
    return;
  }

  if (req.url === '/api' && req.method === 'POST') {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => {
      h.run('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false;');
      const out = h.ctx.doPost({ postData: { contents: b } }).s;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      setTimeout(() => res.end(out), Number(process.env.DELAY || 0));
    });
    return;
  }

  return serveDocs(req.url || '/', res);
}).listen(PORT, () => console.log('http://localhost:' + PORT));
