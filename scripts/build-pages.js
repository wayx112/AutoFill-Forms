// 由 apps-script/Index.html 產生 GitHub Pages 用的 docs/index.html（同一份畫面，直接呼叫 Apps Script 的 doPost）。
// 改了 Index.html 之後執行：node scripts/build-pages.js（npm test 會檢查有沒有忘記）。
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

const VERSION = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();

function build() {
  const workerPath = path.join(root, 'scripts/.worker-url');
  const workerUrl = fs.existsSync(workerPath) ? fs.readFileSync(workerPath, 'utf8').trim().replace(/\/+$/, '') : '';
  const dep = fs.readFileSync(path.join(root, 'scripts/.deployment-id'), 'utf8').trim();
  const api = workerUrl || `https://script.google.com/macros/s/${dep}/exec`;
  const preconnects = workerUrl
    ? [`<link rel="preconnect" href="${new URL(workerUrl).origin}">`]
    : ['<link rel="preconnect" href="https://script.google.com">', '<link rel="preconnect" href="https://script.googleusercontent.com">'];
  let html = fs.readFileSync(path.join(root, 'apps-script/Index.html'), 'utf8');
  const eol = html.includes('\r\n') ? '\r\n' : '\n';
  const head = [
    '<!-- 這個檔案由 scripts/build-pages.js 從 apps-script/Index.html 產生，請改 Index.html 後重新產生 -->',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="robots" content="noindex">',
    '<meta name="theme-color" content="#e07b7f">',
    '<link rel="icon" type="image/svg+xml" href="favicon.svg">',
    '<link rel="alternate icon" type="image/png" href="favicon.png">',
    '<link rel="apple-touch-icon" href="favicon.png">',
    ...preconnects,
    `<script>window.API_URL=${JSON.stringify(api)};</script>`
  ].join(eol);
  const rep = (a, b) => { if (!html.includes(a)) throw new Error('找不到：' + a); html = html.replace(a, b); };
  rep('<base target="_top">', '');
  rep('src="data:image/png;base64,<?= logo ?>"', 'src="logo.svg"');
  rep('<?= appVersion ?>', VERSION);
  rep("<?!= include('UiKit') ?>", fs.readFileSync(path.join(root, 'apps-script/UiKit.html'), 'utf8').trim());
  rep('<meta charset="utf-8">', '<meta charset="utf-8">' + eol + head);
  if (/<\?/.test(html)) throw new Error('Index.html 還有 Apps Script 樣板語法，GitHub Pages 版無法處理');
  return html;
}
/** 後端（Apps Script、Worker 打包）用的版本號；一鍵更新推上去之前會先產生。 */
function versionGs() {
  return `// 由 scripts/build-pages.js 從 VERSION 產生，請勿手改\nvar APP_VERSION_ = '${VERSION}';\n`;
}
module.exports = { build, versionGs, VERSION };
if (require.main === module) {
  fs.writeFileSync(path.join(root, 'docs/index.html'), build());
  fs.writeFileSync(path.join(root, 'apps-script/Version.gs'), versionGs());
  console.log('已產生 docs/index.html 與 apps-script/Version.gs（v' + VERSION + '）');
}
