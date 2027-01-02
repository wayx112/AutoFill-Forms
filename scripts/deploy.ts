// 一鍵更新 Google Apps Script：建置、推送程式，並更新同一個網頁部署（網址不變）。
// 需要 Node.js 22.18 以上、clasp（npm i -g @google/clasp），並執行過一次 clasp login。
//   node scripts/deploy.ts                 平常更新（Windows 也可以直接執行 scripts/一鍵更新.ps1）
//   node scripts/deploy.ts init <試算表ID>   第一次：建立綁定在試算表上的 Apps Script 專案
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from './build-pages.ts';
import { ROOT, writeDist } from './gas.ts';

const dir = path.join(ROOT, 'apps-script');
const depFile = path.join(import.meta.dirname, '.deployment-id');

/** 執行 clasp，回傳它印出來的字；失敗就停，說明做到哪裡。Windows 上的 clasp 是 .cmd，要透過 shell 才找得到。 */
function clasp(args: string, fail: string): string {
  const r = spawnSync('clasp ' + args, { cwd: dir, shell: true, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] });
  process.stdout.write(r.stdout || '');
  if (r.status !== 0) throw new Error(fail);
  return r.stdout;
}

function init(sheetId: string | undefined): void {
  if (!/^[\w-]+$/.test(sheetId || '')) throw new Error('請給試算表 ID：node scripts/deploy.ts init <試算表ID>');
  if (fs.existsSync(path.join(dir, '.clasp.json'))) throw new Error('apps-script/.clasp.json 已存在');
  writeDist();
  clasp(`create-script --type sheets --title "例行表單系統" --parentId ${sheetId} --rootDir dist`, '沒有建立專案');
  writeDist();                          // clasp 會用空白專案的 appsscript.json 蓋掉我們的
}

function update(): void {
  build();                              // GitHub Pages 版畫面跟著更新（記得 commit docs/）
  clasp('push --force', '程式沒有推上去，線上還是舊的');
  const now = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');      // 台灣時間
  let id = fs.existsSync(depFile) ? fs.readFileSync(depFile, 'utf8').trim() : '';
  if (id) clasp(`update-deployment ${id} -d "例行表單系統 ${now}"`, '程式推上去了，但是網頁部署沒有更新，網址還在用舊的程式');
  else {
    const fail = '程式推上去了，但是沒有建立網頁部署';
    id = /AKfy[\w-]+/.exec(clasp(`create-deployment -d "例行表單系統 ${now}"`, fail))?.[0] || '';
    if (!id) throw new Error(fail);
    fs.writeFileSync(depFile, id + '\n');
  }
  console.log(`\n完成。網址：https://script.google.com/macros/s/${id}/exec`);
}

try {
  if (process.argv[2] === 'init') init(process.argv[3]);
  else update();
} catch (e) {
  console.error('\n沒有完成：' + (e as Error).message);
  process.exitCode = 1;
}
