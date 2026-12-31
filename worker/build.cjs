// 把 apps-script/*.gs 包成一個 ES 模組（worker/src/gas.js）：同一份後端程式在 Cloudflare 上執行，
// Google 服務（試算表、屬性、快取…）由 src/shim.js 用 D1 模擬。Workers 不能 eval，所以在部署前先產生檔案。
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '../apps-script');
const skip = new Set(['Logo.gs']);
const files = fs.readdirSync(dir).filter(f => f.endsWith('.gs') && !skip.has(f)).sort();
const G = ['SpreadsheetApp', 'PropertiesService', 'CacheService', 'LockService', 'Session', 'Utilities', 'MailApp', 'ScriptApp',
  'Logger', 'DriveApp', 'DocumentApp', 'CalendarApp', 'Calendar', 'UrlFetchApp', 'HtmlService', 'ContentService', 'MimeType'];
const body = files.map(f => `// ---- ${f} ----\n` + fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const out = `// 由 worker/build.js 產生，請勿手改（改 apps-script/*.gs 後重新產生）\n` +
  `export function makeGas(G) {\n  var LOGO_B64 = '';\n  var { ${G.join(', ')} } = G;\n${body}\n` +
  `  return { api: api, login: login, firstLogin: firstLogin, googleLogin: googleLogin_, codeSalts: function () { return codesNow_().map(codeSalt_); }, session_: session_, acctOf_: acctOf_, authorize: authorize_, fail: fail_,\n` +
  `    argsOf: argsOf_, isPublic: isPublic_, callPublic: callPublic_, formAlias_: formAlias_, pAlias_: pAlias_, fillUndo: fillUndo_, oldPeriod: oldPeriod_ };\n}\n`;
fs.writeFileSync(path.join(__dirname, 'src/gas.js'), out);
console.log('已產生 worker/src/gas.js（' + files.join('、') + '）');
