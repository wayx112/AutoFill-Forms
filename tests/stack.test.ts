// 自己寫的程式只用 TypeScript：有人加了別種語言的檔案，這裡會擋下來。規定和例外見 TECH-STACK.md。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert';

const ROOT = path.join(import.meta.dirname, '..');
const OTHER = /\.(c?jsx?|mjsx?|gs|coffee|vue|svelte|s[ac]ss|less|py|ipynb|rb|php|pl|lua|r|go|rs|java|kts?|swift|cs|c|cc|cpp|h|dart|sh|bash|zsh|fish|ps[dm]?1|bat|cmd|vbs|ahk)$/i;
// 建置出來的網站、別人寫的 AI 工具、Windows 上點兩下用的入口
const SKIP = [/^docs\//, /^\.claude\/skills\//, /^scripts\/一鍵更新\.ps1$/];

test('自己寫的程式都是 TypeScript', () => {
  const list = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0');
  const files = list.filter(f => f && fs.existsSync(path.join(ROOT, f)));
  assert.ok(files.includes('TECH-STACK.md'), '讀不到檔案清單');
  const bad = files.filter(f => OTHER.test(f) && !SKIP.some(s => s.test(f)));
  assert.deepStrictEqual(bad, [], '這些檔要改用 TypeScript（.ts 或 .tsx），規定見 TECH-STACK.md：' + bad.join('、'));
});

test('Windows 的入口只負責叫 deploy.ts，沒有別的功能', () => {
  const code = fs.readFileSync(path.join(ROOT, 'scripts/一鍵更新.ps1'), 'utf8').split('\n').filter(l => l.trim() && !l.replace('\uFEFF', '').startsWith('#'));
  assert.ok(code.length <= 5 && code.some(l => l.includes("'deploy.ts'")), '要加功能請寫在 scripts/deploy.ts');
});
