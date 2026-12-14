// 由 apps-script/Index.html 產生 GitHub Pages 用的 docs/index.html（同一份畫面，直接呼叫 Apps Script 的 doPost）。
// 改了 Index.html 之後執行：node scripts/build-pages.js（npm test 會檢查有沒有忘記）。
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

function build() {
  // 有 Cloudflare 後端（worker/url.txt）就用它，否則直接呼叫 Apps Script
  const dep = fs.readFileSync(path.join(root, 'scripts/.deployment-id'), 'utf8').trim();
  const wf = path.join(root, 'worker/url.txt');
  const worker = fs.existsSync(wf) ? fs.readFileSync(wf, 'utf8').trim() : '';
  const api = worker || `https://script.google.com/macros/s/${dep}/exec`;
  let html = fs.readFileSync(path.join(root, 'apps-script/Index.html'), 'utf8');
  const head = [
    '<!-- 這個檔案由 scripts/build-pages.js 從 apps-script/Index.html 產生，請改 Index.html 後重新產生 -->',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex">',
    '<meta name="theme-color" content="#e07b7f">',
    '<link rel="icon" type="image/png" href="favicon.png">',
    '<link rel="apple-touch-icon" href="favicon.png">',
    `<link rel="preconnect" href="${new URL(api).origin}">`,
    `<script>window.API_URL=${JSON.stringify(api)};</script>`
  ].join('\n');
  const rep = (a, b) => { if (!html.includes(a)) throw new Error('找不到：' + a); html = html.replace(a, b); };
  rep('<base target="_top">', '');
  rep('<meta charset="utf-8">', '<meta charset="utf-8">\n' + head);
  rep('src="data:image/png;base64,<?= logo ?>"', 'src="logo.png"');
  if (/<\?/.test(html)) throw new Error('Index.html 還有 Apps Script 樣板語法，GitHub Pages 版無法處理');
  return html;
}
module.exports = { build };
if (require.main === module) {
  fs.writeFileSync(path.join(root, 'docs/index.html'), build());
  console.log('已產生 docs/index.html');
}
