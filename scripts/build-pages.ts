// 建置 GitHub Pages（docs/）與要推到 Google 的程式（apps-script/dist/）。
// 執行：node scripts/build-pages.ts
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, VERSION, writeDist } from './gas.ts';

const webDir = path.join(ROOT, 'web');
const docsDir = path.join(ROOT, 'docs');

/** web/ 裝的套件和鎖定的版本（package-lock.json）不同時先重裝，不然這台電腦建置出來的 docs/ 會和 GitHub 上的不一樣。 */
function packagesOk(): boolean {
  const list = (p: string): Record<string, { version?: string; optional?: boolean }> => {
    try { return JSON.parse(fs.readFileSync(path.join(webDir, p), 'utf8')).packages; } catch { return {}; }
  };
  const have = list('node_modules/.package-lock.json');
  // 別的作業系統用的套件（optional）本來就不會裝
  return Object.entries(list('package-lock.json')).every(([k, x]) => !k || (have[k] ? have[k].version === x.version : x.optional));
}

/** 清理舊的打包資源（保留 docs/.nojekyll、iframe.html、favicon、logo 等根目錄檔）後執行 Vite 建置。 */
function buildWeb(): void {
  const win = process.platform === 'win32';
  const npm = (...args: string[]) => execFileSync(win ? 'npm.cmd' : 'npm', args, { cwd: webDir, stdio: 'inherit', shell: win });
  if (!packagesOk()) npm('ci');
  fs.rmSync(path.join(docsDir, 'assets'), { recursive: true, force: true });
  npm('run', 'build');
  const nojekyll = path.join(docsDir, '.nojekyll');
  if (!fs.existsSync(nojekyll)) fs.writeFileSync(nojekyll, '');
}

export function build(): void {
  buildWeb();
  writeDist();
  console.log('已由 web/ 建置 docs/，由 apps-script/ 產生 apps-script/dist/（v' + VERSION + '）');
}

if (import.meta.main) build();
