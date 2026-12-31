// 資安：範本和附件的限制、登出、密碼雜湊、刪除、格式規則、還原資料、公式、錯誤訊息、來源檢查和 Google 權杖重複使用。
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { load, FORMS, STAFF } = require('./harness');

const PEOPLE = [['張大明', 'admin'], ['林大同', 'boss'], ['陳小美', 'chen'], ['王小明', 'wang'], ['李小華', 'lee']];
function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1, row = n => sh.d.findIndex(r => r[0] === n) + 1;
  PEOPLE.forEach(([n, id]) => { sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234'); });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const post = q => {
    h.run('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false;');
    return JSON.parse(h.ctx.doPost({ postData: { contents: JSON.stringify(q) } }).s);
  };
  const tok = {};
  PEOPLE.forEach(([, id]) => { tok[id] = post({ fn: 'login', params: { id, pw: 'pass1234' } }).res.token; });
  const call = (who, fn, params) => post({ fn, tok: tok[who], params });
  const ok = (who, fn, params) => { const r = call(who, fn, params); assert.ok(!r.err, fn + '：' + r.err); return r.res; };
  return { h, post, call, ok, tok };
}

test('範本檔綁定與解析只允許範本資料夾內的檔案，阻擋任意 Drive 檔案讀取', () => {
  const s = setup();
  const drive = s.h.ctx.DriveApp;
  const tplFolder = s.h.run("settingFolder_('範本資料夾ID', '例行表單範本')");
  const secret = drive.getRootFolder().createFile(s.h.ctx.Utilities.newBlob([37, 80, 68, 70, 45], 'application/pdf', '機密薪資.pdf')).getId();
  assert.strictEqual(s.call('admin', 'saveFormConfig', { no: '211', tpl: secret }).code, 'tpl_out');
  // 範本資料夾內的檔案（含子資料夾）可以正常綁定
  const sub = tplFolder.createFolder('子目錄');
  const inside = sub.createFile(s.h.ctx.Utilities.newBlob([37, 80, 68, 70, 45], 'application/pdf', '正常範本.pdf')).getId();
  const cfg = s.ok('admin', 'saveFormConfig', { no: '211', tpl: inside });
  assert.strictEqual(cfg.find(f => f.no === '211').tpl, inside);
  // 若試算表裡被改成外部檔案 ID，parseTemplateSchema 也會擋下
  const fsSheet = s.h.sheets['表單清單'];
  const cTpl = fsSheet.d[0].indexOf('範本檔ID') + 1;
  const r211 = fsSheet.d.findIndex(r => String(r[0]) === '211') + 1;
  fsSheet.set(r211, cTpl, secret);
  assert.strictEqual(s.call('admin', 'parseTemplateSchema', { no: '211' }).code, 'tpl_out');
  // 雲端硬碟暫時打不開範本資料夾時，不能另開一個新的並改掉設定：那樣之後每張表單都輸出不了
  fsSheet.set(r211, cTpl, inside);
  const was = s.h.run("setting_('範本資料夾ID')"), open = drive.getFolderById;
  drive.getFolderById = () => { throw new Error('Service error: Drive'); };
  s.h.run(`tplAllowed_('${inside}')`);
  drive.getFolderById = open;
  assert.strictEqual(s.h.run("MEMO_ = {}; setting_('範本資料夾ID')"), was);
});

test('系統設定修改資料夾 ID 僅限 perms.manage，且驗證格式', () => {
  const s = setup();
  const p = s.ok('admin', 'getPerms', {});
  s.ok('admin', 'savePerms', { rev: p.rev, grant: { 管理員: p.grant['管理員'].concat('settings.manage') } });
  assert.strictEqual(s.call('boss', 'saveSettings', { '範本資料夾ID': '1234567890abcdef' }).code, 'forbidden');
  assert.strictEqual(s.call('admin', 'saveSettings', { '範本資料夾ID': 'bad/id!' }).code, 'bad_setting');
  assert.ok(s.ok('admin', 'saveSettings', { '範本資料夾ID': '1234567890abcdef' }));
  // 被擋下來時，同一次送的其他設定也不能先存進去
  const org = s.h.run("MEMO_ = {}; setting_('機構名稱')");
  assert.strictEqual(s.call('boss', 'saveSettings', { '機構名稱': '改掉了', '輸出資料夾ID': 'abcdef1234567890' }).code, 'forbidden');
  assert.strictEqual(s.h.run("MEMO_ = {}; setting_('機構名稱')"), org);
});

test('附件上傳阻擋 SVG 與假冒魔數，合法 PNG／PDF 可正常上傳', () => {
  const s = setup();
  const svgB64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  assert.strictEqual(s.call('wang', 'uploadFile', { no: '211', name: 'x.svg', type: 'image/svg+xml', b64: svgB64 }).code, 'bad_type');
  assert.strictEqual(s.call('wang', 'uploadFile', { no: '211', name: 'x.png', type: 'image/png', b64: svgB64 }).code, 'bad_type');
  const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]).toString('base64');
  const up = s.ok('wang', 'uploadFile', { no: '211', name: 'ok.png', type: 'image/png', b64: pngB64 });
  assert.match(up.url, /^https:\/\/drive\.google\.com\//);
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(8)]).toString('base64');
  assert.ok(s.ok('wang', 'uploadFile', { no: '211', name: 'IMG_1.HEIC', type: 'image/heic', b64: heic }).id, '手機的 HEIC 照片照樣能傳');
  assert.strictEqual(s.call('wang', 'uploadFile', { no: '211', name: 'x.heic', type: 'image/heic', b64: svgB64 }).code, 'bad_type');
  const pdfB64 = Buffer.from('%PDF-1.7\n').toString('base64');
  assert.ok(s.ok('wang', 'uploadFile', { no: '211', name: 'ok.pdf', type: 'application/pdf', b64: pdfB64 }).id);
});

test('表單附件欄位只接受 Google 雲端硬碟網址，阻擋釣魚與危險協議', () => {
  const s = setup();
  const today = s.h.run('today_()');
  for (const badUrl of ['javascript:alert(1)', 'data:text/html,<h1>x</h1>', 'https://evil.example/phish.pdf', 'http://drive.google.com/a']) {
    const r = s.call('wang', 'saveRecord', { no: '197', cycle: '每月', label: today.slice(0, 7), action: 'draft', data: { photos: [{ name: 'a.pdf', url: badUrl }] } });
    assert.strictEqual(r.code, 'bad_request', badUrl);
  }
  const ok = s.ok('wang', 'saveRecord', { no: '197', cycle: '每月', label: today.slice(0, 7), action: 'draft', data: { photos: [{ name: 'a.pdf', id: 'F1', url: 'https://drive.google.com/file/d/F1/view' }] } });
  assert.strictEqual(ok.data.photos[0].url, 'https://drive.google.com/file/d/F1/view');
});

test('登出只讓這一張登入憑證失效，別台裝置和重新登入不受影響', async () => {
  const s = setup(), login = () => s.post({ fn: 'login', params: { id: 'wang', pw: 'pass1234' } }).res.token;
  const boot = tok => { const r = s.post({ fn: 'boot', tok, params: {} }); return r.code || r.res.who.id; };
  const wait = () => new Promise(r => setTimeout(r, 5));
  const phone = login(); await wait();
  const pc = login(); await wait();
  assert.deepStrictEqual(s.post({ fn: 'logout', tok: phone, params: {} }).res, { ok: true });
  assert.deepStrictEqual([boot(phone), boot(pc)], ['need_login', 'wang']);
  assert.strictEqual(s.post({ fn: 'logout', tok: phone, params: {} }).code, 'need_login');
  // 第二台也登出：第一台仍然是登出的
  s.post({ fn: 'logout', tok: pc, params: {} });
  assert.deepStrictEqual([boot(phone), boot(pc), boot(login())], ['need_login', 'need_login', 'wang']);
  // 過期的紀錄下次登出時清掉，不會越積越多
  s.h.run("props_().setProperty('out:wang', '1000.abcdefghijklmnop,' + props_().getProperty('out:wang'))");
  await wait();
  s.post({ fn: 'logout', tok: login(), params: {} });
  const left = s.h.run("props_().getProperty('out:wang')").split(',');
  assert.ok(left.length === 3 && !left.some(x => x.startsWith('1000.')));
});

test('密碼使用 PBKDF2-HMAC-SHA256，且相容舊版雜湊與純 JS 後援一致', () => {
  const s = setup();
  const sh = s.h.sheets['員工'], head = sh.d[0];
  const row = sh.d.find(r => r[0] === '張大明');
  const stored = row[head.indexOf('密碼雜湊')];
  assert.match(stored, /^pbkdf2\$30000\$/);
  // 純 JS 後援與 Node 原生 pbkdf2Sync 結果完全一致（小迭代數快速驗證）
  const jsOut = s.h.run("pbkdf2Fallback_('pass1234', 'salt123', 10)");
  const nodeOut = crypto.pbkdf2Sync('pass1234', 'salt123', 10, 32, 'sha256').toString('base64');
  assert.strictEqual(jsOut, nodeOut);
  // 舊版 1000 次 SHA-256 雜湊仍能正常登入
  const salt = row[head.indexOf('鹽')];
  const legacy = s.h.run(`legacyHash_('pass1234', '${salt}')`);
  sh.set(sh.d.findIndex(r => r[0] === '張大明') + 1, head.indexOf('密碼雜湊') + 1, legacy);
  assert.ok(s.post({ fn: 'login', params: { id: 'admin', pw: 'pass1234' } }).res.token);
});

test('待複核紀錄不可被原填寫者刪除；無權看表單的人也不能刪', () => {
  const s = setup();
  s.h.run("saveSetting_('管理者審核需他人複核', '是')");
  const today = s.h.run('today_()');
  const cur = s.ok('wang', 'openRecord', { no: '211', cycle: '每日', label: today });
  const items = {};
  cur.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const rec = s.ok('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'submit', data: { date: today, time: '08:00', who: '王小明', items, result: '全部正常' } }).rec;
  const chk = s.ok('admin', 'reviewRecord', { id: rec.id, ok: true });
  assert.strictEqual(chk.rec.status, '待複核');
  assert.strictEqual(chk.can.del, false);
  assert.strictEqual(s.call('wang', 'deleteRecord', { id: rec.id }).code, 'forbidden');
});

test('ReDoS 防護：拒絕巢狀量詞與過長正規表示式，正常格式不受影響', () => {
  const s = setup();
  assert.strictEqual(s.call('admin', 'saveFieldRules', { no: '211', rules: { who: { pattern: '(a+)+$' } } }).code, 'rule_bad');
  assert.strictEqual(s.call('admin', 'saveFieldRules', { no: '211', rules: { who: { pattern: 'a'.repeat(121) } } }).code, 'rule_bad');
  assert.ok(s.ok('admin', 'saveFieldRules', { no: '211', rules: { who: { pattern: '^09\\d{8}$', patternMsg: '手機格式' } } }));
});

test('undoInfo 不洩漏高階帳號的修改細節', () => {
  const s = setup();
  const p = s.ok('admin', 'getPerms', {});
  s.ok('admin', 'savePerms', { rev: p.rev, grant: { 管理員: p.grant['管理員'].concat(['staff.view', 'staff.edit', 'logs.view']) } });
  const admin = s.ok('admin', 'listAccounts', {}).find(a => a.id === 'admin');
  s.ok('admin', 'saveAccount', { ...admin, email: 'secret-admin@example.com' });
  const undoId = s.ok('admin', 'getLog', { n: 20 }).find(r => r[3] === '人員' && r[4] === '張大明')[6];
  assert.ok(undoId);
  assert.strictEqual(s.call('boss', 'undoInfo', { id: undoId }).code, 'forbidden');
  assert.ok(s.ok('admin', 'undoInfo', { id: undoId }).lines.length >= 1);
});

test('未知伺服器錯誤不外洩原始例外訊息；Email 內容跳脫機構名稱', () => {
  const s = setup();
  const leaked = s.h.run("fail_(new Error('SQLITE_ERROR: secret table dump'))");
  assert.deepStrictEqual([leaked.code, leaked.err], ['server_error', 'server_error']);
  assert.strictEqual(s.h.run("safeCell_('@SUM(1,1)')"), "'@SUM(1,1)");
  assert.strictEqual(s.h.run("safeCell_('\\t=1+1')"), "'\t=1+1");
  let sentHtml = '';
  s.h.ctx.MailApp.sendEmail = o => { sentHtml = o.htmlBody; };
  s.h.run("saveSetting_('機構名稱', '<img src=x onerror=alert(1)>')");
  s.h.run("saveSetting_('網址', 'javascript:alert(1)')");
  s.h.run("mail_('a@example.com', '測試', ['內容'])");
  assert.ok(!sentHtml.includes('<img') && sentHtml.includes('&lt;img'));
  assert.ok(!sentHtml.includes('javascript:'));
});

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) {}

test('Worker：安全標頭、來源檢查、Google 登入 nonce 不可重放', { skip: !DatabaseSync }, async t => {
  execFileSync(process.execPath, [path.join(__dirname, '../worker/build.cjs')]);
  const worker = (await import('../worker/src/index.js')).default;
  const { applyOps } = await import('../worker/src/shim.js');
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(__dirname, '../worker/schema.sql'), 'utf8'));
  const run = s => ({ results: db.prepare(s.sql).all(...s.args) });
  const stmt = (sql, args) => ({ sql, args, bind: (...a) => stmt(sql, a), all: async () => run({ sql, args }), run: async () => run({ sql, args }), first: async () => run({ sql, args }).results[0] || null });
  const env = {
    DB: { prepare: sql => stmt(sql, []), batch: async list => { db.exec('BEGIN'); try { const out = list.map(run); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } },
    ALLOW_ORIGINS: 'https://allowed.example',
    GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
    SYNC_KEY: 'k'.repeat(32)
  };
  const staff = STAFF.filter(r => r.length > 1).map((r, i) => r.concat(i ? (r[0] === '陳小美' ? ['chen', 'pass1234', 'chen@gmail.com'] : ['', '', '']) : ['帳號', '密碼', 'Email']));
  await applyOps(env.DB, [{ t: 'grid', sheet: '員工', grid: staff }, { t: 'grid', sheet: '表單清單', grid: FORMS }]);

  // 1) 未允許的 Origin 直接被 403 擋下，且帶齊安全標頭
  const badOrigin = await worker.fetch(new Request('https://api.example/', { method: 'POST', headers: { Origin: 'https://evil.example' }, body: JSON.stringify({ fn: 'login', params: { id: 'chen', pw: 'x' } }) }), env, { waitUntil() {} });
  assert.strictEqual(badOrigin.status, 403);
  assert.strictEqual(badOrigin.headers.get('Cache-Control'), 'no-store');
  assert.strictEqual(badOrigin.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.strictEqual(badOrigin.headers.get('Referrer-Policy'), 'no-referrer');

  // 2) Google 登入成功後，同一組 ID token + nonce 無法重放
  const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ keys: [Object.assign({ kid: 'k1', alg: 'RS256', use: 'sig' }, keys.publicKey.export({ format: 'jwk' }))] }), { headers: { 'Cache-Control': 'public, max-age=20000' } }));
  const b64 = x => Buffer.from(JSON.stringify(x)).toString('base64url');
  const rawNonce = 'r'.repeat(40), now = Math.floor(Date.now() / 1000);
  const body = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) + '.' + b64({ iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, sub: '1', email: 'chen@gmail.com', email_verified: true, nonce: crypto.createHash('sha256').update(rawNonce).digest('hex'), iat: now, exp: now + 3600 });
  const cred = body + '.' + crypto.sign('sha256', Buffer.from(body), keys.privateKey).toString('base64url');
  const jobs = [], ctx = { waitUntil: p => { jobs.push(p); } };
  const send = () => worker.fetch(new Request('https://api.example/', { method: 'POST', headers: { Origin: 'https://allowed.example', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify({ fn: 'googleLogin', params: { credential: cred, nonce: rawNonce } }) }), env, { waitUntil() {} }).then(r => r.json());
  const first = await send();
  assert.ok(first.res && first.res.token, '第一次登入成功');
  const replay = await send();
  assert.strictEqual(replay.err, 'google_failed', '重放同一組權杖被擋下');

  // 3) 登出在 Cloudflare 上也有效，只影響這一張
  const call = (tok, fn, params) => worker.fetch(new Request('https://api.example/', { method: 'POST', headers: { 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify({ fn, tok, params: params || {} }) }), env, ctx).then(r => r.json());
  const pw = (await call('', 'login', { id: 'chen', pw: 'pass1234' })).res.token;
  assert.deepStrictEqual((await call(first.res.token, 'logout')).res, { ok: true });
  assert.strictEqual((await call(first.res.token, 'boot')).code, 'need_login');
  assert.strictEqual((await call(pw, 'boot')).res.who.id, 'chen');

  // 4) 沒預料到的錯誤：畫面看不到細節，原因留在資料庫，14 天後到期
  const prepare = env.DB.prepare;
  env.DB.prepare = sql => { if (/FROM rows/.test(sql)) throw new Error('SQLITE_ERROR: no such column zzz'); return prepare(sql); };
  const log = t.mock.method(console, 'log', () => {});
  const bad = await call(pw, 'boot');
  env.DB.prepare = prepare;
  await Promise.all(jobs);
  assert.deepStrictEqual([bad.err, bad.code, JSON.stringify(bad).includes('SQLITE')], ['server_error', 'server_error', false]);
  const kept = db.prepare("SELECT k, v, exp FROM kv WHERE k LIKE 'err:%'").all();
  assert.strictEqual(kept.length, 1);
  assert.match(kept[0].v, /^boot SQLITE_ERROR: no such column zzz/);
  assert.ok(Math.abs(kept[0].exp - Date.now() - 14 * 86400e3) < 60e3);
  assert.ok(log.mock.calls.some(c => String(c.arguments[1]).startsWith('boot SQLITE_ERROR')));
  // 有代碼的錯誤是正常的提醒，不記
  await call('', 'login', { id: 'chen', pw: 'x' });
  await Promise.all(jobs);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM kv WHERE k LIKE 'err:%'").get().n, 1);
});
