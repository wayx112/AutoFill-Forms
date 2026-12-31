// 建置 GitHub Pages（docs/）與後端版號檔（apps-script/Version.gs）。
// 執行：node scripts/build-pages.js
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const webDir = path.join(root, 'web');
const docsDir = path.join(root, 'docs');
const VERSION = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();

/** 後端（Apps Script、Worker 打包）用的版本號；一鍵更新推上去之前會先產生。 */
function versionGs() {
  return `// 由 scripts/build-pages.js 從 VERSION 產生，請勿手改\nvar APP_VERSION_ = '${VERSION}';\n`;
}

/** web/ 裝的套件和鎖定的版本（package-lock.json）不同時先重裝，不然這台電腦建置出來的 docs/ 會和 GitHub 上的不一樣。 */
function packagesOk() {
  const list = p => {
    try { return JSON.parse(fs.readFileSync(path.join(webDir, p), 'utf8')).packages; } catch (e) { return {}; }
  };
  const have = list('node_modules/.package-lock.json');
  // 別的作業系統用的套件（optional）本來就不會裝
  return Object.entries(list('package-lock.json')).every(([k, x]) => !k || (have[k] ? have[k].version === x.version : x.optional));
}

/** 清理舊的打包資源（保留 docs/.nojekyll、iframe.html、favicon、logo 等根目錄檔）後執行 Vite 建置。 */
function buildWeb() {
  const npm = (...args) => execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd: webDir, stdio: 'inherit', shell: process.platform === 'win32' });
  if (!packagesOk()) npm('ci');
  const assetsDir = path.join(docsDir, 'assets');
  if (fs.existsSync(assetsDir)) fs.rmSync(assetsDir, { recursive: true, force: true });
  npm('run', 'build');
  const nojekyll = path.join(docsDir, '.nojekyll');
  if (!fs.existsSync(nojekyll)) fs.writeFileSync(nojekyll, '');
  return fs.readFileSync(path.join(docsDir, 'index.html'), 'utf8');
}

module.exports = { build: buildWeb, versionGs, VERSION };

if (require.main === module) {
  buildWeb();
  fs.writeFileSync(path.join(root, 'apps-script/Version.gs'), versionGs());
  console.log('已由 web/ 建置 docs/ 與 apps-script/Version.gs（v' + VERSION + '）');
}
