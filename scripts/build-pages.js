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

/** 清理舊的打包資源（保留 docs/.nojekyll、iframe.html、favicon、logo 等根目錄檔）後執行 Vite 建置。 */
function buildWeb() {
  const assetsDir = path.join(docsDir, 'assets');
  if (fs.existsSync(assetsDir)) fs.rmSync(assetsDir, { recursive: true, force: true });
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmBin, ['run', 'build'], { cwd: webDir, stdio: 'inherit', shell: process.platform === 'win32' });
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
