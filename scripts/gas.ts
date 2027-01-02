// 後端原始碼 apps-script/*.ts → Google Apps Script 看得懂的 .gs：只把型別拿掉，其他一個字都不動。
// clasp 3 不再幫忙轉 TypeScript，所以推上去之前自己轉。Cloudflare Worker 也用這裡轉好的程式（worker/build.ts）。
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';

export const ROOT = path.join(import.meta.dirname, '..');
export const VERSION = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
const SRC = path.join(ROOT, 'apps-script');
/** 轉好的放這裡，clasp 只推這個資料夾（apps-script/.clasp.json 的 rootDir）。不進 git。 */
export const DIST = path.join(SRC, 'dist');

/** 一個檔轉好的程式，例如 gasCode('Periods')。 */
export const gasCode = (name: string): string => stripTypeScriptTypes(fs.readFileSync(path.join(SRC, name + '.ts'), 'utf8'));

/** 全部的 .gs，照檔名排。版本號從 VERSION 來，不用另外存一個檔。 */
export function gasFiles(): { name: string; code: string }[] {
  const names = fs.readdirSync(SRC).filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts')).map(f => f.slice(0, -3));
  return names.map(n => ({ name: n + '.gs', code: gasCode(n) }))
    .concat({ name: 'Version.gs', code: `// 由 scripts/gas.ts 從 VERSION 產生，請勿手改\nvar APP_VERSION_ = '${VERSION}';\n` })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** 產生 apps-script/dist/：整個重做，改名或刪掉的檔才不會留在裡面被推上去。 */
export function writeDist(): void {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST);
  for (const f of gasFiles()) fs.writeFileSync(path.join(DIST, f.name), f.code);
  for (const f of ['appsscript.json', 'Index.html']) fs.copyFileSync(path.join(SRC, f), path.join(DIST, f));
}

if (import.meta.main) writeDist();
