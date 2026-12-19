// 檢查 docs/ 產物與後端版本檔 apps-script/Version.gs 是否與 VERSION 同步
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { versionGs, VERSION } = require('../scripts/build-pages');

test('GitHub Pages 產物 docs/index.html 存在且包含最新 VERSION', () => {
  const html = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');
  assert.ok(html.includes(`window.APP_VERSION=${JSON.stringify(VERSION)}`), 'docs/index.html 版號與 VERSION 不一致，請執行 node scripts/build-pages.js');
  assert.ok(html.includes('window.API_URL='), 'docs/index.html 缺少 window.API_URL 注入');
});

test('後端版本檔 apps-script/Version.gs 跟 VERSION 一致（不是的話執行 node scripts/build-pages.js）', () => {
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '../apps-script/Version.gs'), 'utf8'), versionGs());
});
