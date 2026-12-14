// docs/index.html 要跟 apps-script/Index.html 同步（改完畫面忘了重新產生會在這裡失敗）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../scripts/build-pages');

test('GitHub Pages 版 docs/index.html 是最新的（不是的話執行 node scripts/build-pages.js）', () => {
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8'), build());
});
