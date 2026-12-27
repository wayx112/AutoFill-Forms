// 後端流程測試：登入 → 待辦 → 填寫 → 送審 → 核可／退回 → 總覽 → 日曆同步。
// 執行：TZ=Asia/Taipei node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { load, FORMS, STAFF } = require('./harness');

function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  // 系統管理員在試算表填帳號密碼（明碼），第一次登入時自動加密
  const sh = h.sheets['員工'];
  h.run('staffTable_()');                                  // 補上帳號等欄位
  const head = sh.d[0];
  const col = n => head.indexOf(n) + 1;
  const row = name => sh.d.findIndex(r => r[0] === name) + 1;
  [['張大明', 'admin'], ['陳小美', 'chen'], ['王小明', 'wang'], ['李小華', 'lee'], ['吳小玲', 'su'], ['黃大年', 'doc']].forEach(([n, id]) => {
    sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234');
  });
  sh.set(row('王小明'), col('Email'), 'wang@example.com');
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  return h;
}

test('登入：密碼自動加密、錯密碼、沒有職位不能登入', () => {
  const h = setup();
  const s = h.login('admin', 'pass1234');
  assert.ok(s.token);
  assert.strictEqual(s.role, '系統管理員');
  const sh = h.sheets['員工'], head = sh.d[0];
  const r = sh.d.find(x => x[0] === '張大明');
  assert.strictEqual(r[head.indexOf('密碼')], '已設定');
  assert.ok(r[head.indexOf('密碼雜湊')].length > 20);
  assert.throws(() => h.login('admin', 'wrong'), /bad_login/);
  assert.throws(() => h.login('nobody', 'x'), /bad_login/);
  assert.throws(() => h.login('doc', 'pass1234'), /no_role/);
  assert.throws(() => h.api('bad|token|x|y', 'boot'), /need_login/);
});

test('角色：填寫者只看到自己的表，系統管理員看全部', () => {
  const h = setup();
  const lee = h.login('lee', 'pass1234').token, admin = h.login('admin', 'pass1234').token, wang = h.login('wang', 'pass1234').token;
  const lf = h.api(lee, 'listForms').map(f => f.name);
  assert.deepStrictEqual(lf, ['生命徵象表']);
  assert.strictEqual(h.api(admin, 'listForms').length, 5, '未標 ⅴ 的表單在本系統填寫；ⅴ（凱琳已有）只提醒');
  assert.throws(() => h.api(lee, 'overview'), /forbidden/);
  assert.throws(() => h.api(lee, 'listAccounts'), /forbidden/);
  const wf = h.api(wang, 'listForms').filter(f => f.mine).map(f => f.name);
  assert.ok(wf.includes('日常火源自行檢查表'), '防火管理人對應到王小明');
  assert.throws(() => h.api(lee, 'openForm', '211'), /forbidden/);
});

test('待辦、填寫、送審、退回、再送審、核可', () => {
  const h = setup();
  const wang = h.login('wang', 'pass1234').token, chen = h.login('chen', 'pass1234').token;
  const t = h.api(wang, 'myTodo');
  const fire = t.overdue.filter(c => c.no === '211');
  assert.strictEqual(fire.length, 1, '每日表的漏填合併成一張卡');
  assert.ok(fire[0].group.length >= 10, '前兩週沒填的都算逾期');
  assert.ok(t.events.some(e => e.no === '33'), '異常事件通報單是事件型');
  // 開本期日常火源
  const cur = h.api(wang, 'openRecord', { no: '211', cycle: '每日', label: h.run('today_()') });
  assert.strictEqual(cur.rec.id, '');
  assert.ok(cur.can.edit);
  // 缺必填不能送審
  assert.throws(() => h.api(wang, 'saveRecord', { no: '211', cycle: '每日', label: cur.rec.label, data: { who: '王小明' }, action: 'submit' }), /missing:/);
  const items = {};
  cur.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: cur.rec.label, time: '08:10', who: '王小明', items, result: '全部正常', junk: 'x' };
  const saved = h.api(wang, 'saveRecord', { no: '211', cycle: '每日', label: cur.rec.label, data, action: 'submit' });
  assert.strictEqual(saved.rec.status, '送審');
  assert.match(saved.rec.id, /^[0-9a-f]{32}$/, '紀錄ID 是 128 位亂數，網址 #rec/ 不含時間或可猜的部分');
  assert.strictEqual(saved.data.junk, undefined, '只存表單有的欄位');
  // 同一期再開還是同一份
  assert.strictEqual(h.api(wang, 'openRecord', { no: '211', cycle: '每日', label: cur.rec.label }).rec.id, saved.rec.id);
  // 不能自己審自己
  assert.strictEqual(saved.can.review, false);
  // 主任審核：退回要意見
  const q = h.api(chen, 'reviewQueue');
  assert.strictEqual(q.length, 1);
  assert.throws(() => h.api(chen, 'reviewRecord', saved.rec.id, false, ''), /need_comment/);
  const back = h.api(chen, 'reviewRecord', saved.rec.id, false, '時間請寫實際檢查時間');
  assert.strictEqual(back.rec.status, '退回');
  assert.ok(h.api(wang, 'myTodo').back.some(c => c.id === saved.rec.id));
  const again = h.api(wang, 'saveRecord', { id: saved.rec.id, data: Object.assign({}, data, { time: '07:55' }), action: 'submit' });
  assert.strictEqual(again.rec.status, '送審');
  const ok = h.api(chen, 'reviewRecord', saved.rec.id, true, '');
  assert.strictEqual(ok.rec.status, '核可');
  assert.strictEqual(ok.rec.reviewer, '陳小美');
  // 核可後填寫人不能改、不能刪
  assert.throws(() => h.api(wang, 'saveRecord', { id: saved.rec.id, data, action: 'draft' }), /locked_rec/);
  assert.throws(() => h.api(wang, 'deleteRecord', saved.rec.id), /forbidden/);
  assert.ok(!h.api(wang, 'myTodo').overdue.concat(h.api(wang, 'myTodo').today).some(c => c.label === cur.rec.label && c.no === '211'));
  // 送審時寄信給審核人（通知方式＝日曆時不寄）
  assert.strictEqual(h.calls.filter(c => c[0] === 'mail').length, 0);
});

test('事件型：新增一筆，期別＝發生日期；上一份可參考', () => {
  const h = setup();
  const wang = h.login('wang', 'pass1234').token;
  const n = h.api(wang, 'newRecord', '33');
  assert.strictEqual(n.form.event, true);
  const r1 = h.api(wang, 'saveRecord', { no: '33', data: { repDate: '2026-12-01', name: '測試住民', evDate: '2026-11-30', evTime: '11:45', cat: ['跌倒'], b1: '走廊', desc: '自行起身跌坐', who: '王小明' }, action: 'submit' });
  assert.strictEqual(r1.rec.label, '2026-11-30');
  assert.strictEqual(r1.rec.summary, '測試住民／跌倒');
  const n2 = h.api(wang, 'newRecord', '33');
  assert.strictEqual(n2.prev.label, '2026-11-30');
  const r2 = h.api(wang, 'saveRecord', { no: '33', data: { name: '另一位', evDate: '2026-12-02' }, action: 'draft' });
  assert.strictEqual(r2.rec.status, '草稿');
  assert.ok(h.api(wang, 'myTodo').draft.some(c => c.id === r2.rec.id));
  assert.ok(h.api(wang, 'deleteRecord', r2.rec.id));
  assert.strictEqual(h.api(wang, 'listRecords', '33').length, 1);
});

test('內部品質檢討會議記錄：名稱有【】補充也對得到欄位設定', () => {
  const h = setup();
  const su = h.login('su', 'pass1234').token;
  const o = h.api(su, 'openRecord', { no: '61', cycle: '每季', label: '' });
  assert.ok(o.schema.sections.length >= 4);
  assert.match(o.rec.label, /^\d{4}-Q[1-4]$/);
});

test('總覽、表單設定、人員管理、設定', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  const o = h.api(admin, 'overview');
  assert.strictEqual(o.tot.forms, 4, '4 張範例表單可填寫（生命徵象表還沒有填寫頁）');
  const vital = o.rows.find(r => r.no === '65');
  assert.strictEqual(vital.ready, false);
  // 指定填寫人
  const cfg = h.api(admin, 'saveFormConfig', { no: '197', fill: 'lee', review: '' });
  assert.deepStrictEqual(cfg.find(f => f.no === '197').assignees, ['李小華']);
  // 新增人員、帳號重複
  const list = h.api(admin, 'saveAccount', { name: '測試員', title: '照服員', id: 'tester', pw: 'abcdef', role: '填寫者', titles: '照服員', email: 't@example.com', on: true });
  assert.ok(list.some(a => a.id === 'tester' && a.hasPw));
  assert.throws(() => h.api(admin, 'saveAccount', { name: '另一人', id: 'tester' }), /dup_id/);
  assert.strictEqual(h.login('tester', 'abcdef').role, '填寫者');
  // 設定
  const s = h.api(admin, 'saveSettings', { '通知方式': '兩者', '提前提醒天數': '2' });
  assert.strictEqual(s.values['通知方式'], '兩者');
  assert.throws(() => h.api(admin, 'saveSettings', { '通知方式': '飛鴿' }), /bad_setting/);
  assert.ok(h.api(admin, 'getLog', 50).length >= 3);
});

test('日曆同步：每張固定週期表一個重複事件，參與者是負責人 Email', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  const r = h.api(admin, 'syncCalendar');
  assert.strictEqual(r.created, 6, '所有固定週期表都提醒（ⅴ 也提醒），事件型不建');
  const ins = h.calls.filter(c => c[0] === 'cal.insert');
  const fire = ins.find(c => /日常火源/.test(c[1]));
  assert.strictEqual(fire[2], 'RRULE:FREQ=DAILY');
  assert.strictEqual(fire[4], 1);
  assert.ok(r.noEmail.includes('吳小玲'));
  const again = h.api(admin, 'syncCalendar');
  assert.strictEqual(again.created + again.updated, 0, '沒有變動就不重複建立');
});

test('每日排程：Email 模式寄彙整信給負責人與主管', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  h.api(admin, 'saveSettings', { '通知方式': 'Email' });
  const chenRow = h.sheets['員工'].d.findIndex(r => r[0] === '陳小美') + 1;
  h.sheets['員工'].set(chenRow, h.sheets['員工'].d[0].indexOf('Email') + 1, 'chen@example.com');
  h.run('dailyJob()');
  const mails = h.calls.filter(c => c[0] === 'mail');
  assert.ok(mails.some(m => m[1] === 'wang@example.com' && /逾期/.test(m[2])));
  assert.ok(mails.some(m => m[1] === 'chen@example.com' && /逾期超過/.test(m[2])));
});

test('setup：補齊工作表與員工帳號欄位、安裝排程', () => {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  h.run('setup()');
  ['設定', '指派', '填寫紀錄', '修改紀錄'].forEach(n => assert.ok(h.sheets[n], n));
  assert.ok(h.sheets['員工'].d[0].includes('帳號'));
  assert.ok(h.calls.some(c => c[0] === 'trigger'));
});

test('安裝、每日排程、試算表變動：只在該執行的時候執行', () => {
  const h0 = load({ '表單清單': FORMS, '員工': STAFF });
  h0.user.active = '';
  assert.throws(() => h0.run('setup()'), /need_login/);
  assert.strictEqual(h0.calls.filter(c => c[0] === 'trigger').length, 0);

  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  h.api(admin, 'saveSettings', { '通知方式': 'Email' });
  h.user.active = '';
  h.calls.length = 0;
  h.run('dailyJob()');
  assert.ok(h.calls.filter(c => c[0] === 'mail').length > 0, '當天第一次會寄信');
  h.calls.length = 0;
  h.run('dailyJob()');
  assert.strictEqual(h.calls.filter(c => c[0] === 'mail').length, 0, '當天第二次不重複寄');

  Object.assign(h.props, { workerUrl: 'https://api.example', syncKey: 'k'.repeat(32) });
  h.calls.length = 0;
  h.run('onSheetChange()');
  h.run("onSheetChange({ changeType: 'OTHER' })");
  assert.strictEqual(h.calls.filter(c => c[0] === 'fetch').length, 0);
  h.run("onSheetChange({ changeType: 'OTHER', source: { getId: function () { return 'SS_ID'; } } })");
  assert.ok(h.calls.some(c => c[0] === 'fetch' && /\/sync$/.test(c[1])));
});

test('職務負責人：改由別人負責後，表單跟著換人', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token, wang = h.login('wang', 'pass1234').token;
  const d0 = h.api(admin, 'listDuties');
  const fire = d0.duties.find(d => d.title === '防火管理人');
  assert.ok(fire && fire.resp >= 1);
  const row = n => d0.staff.find(a => a.name === n).row;
  const d1 = h.api(admin, 'saveDuty', { title: '防火管理人', rows: [row('張大明')] });
  assert.deepStrictEqual(d1.duties.find(d => d.title === '防火管理人').people, [row('張大明')]);
  const wf = h.api(wang, 'listForms').filter(f => f.mine).map(f => f.name).join(',');
  assert.ok(!wf.includes('日常火源自行檢查表'));
  const af = h.api(admin, 'listForms').filter(f => f.mine).map(f => f.name).join(',');
  assert.ok(af.includes('日常火源自行檢查表'));
  const r = h.sheets['員工'].d.find(x => x[0] === '王小明');
  assert.ok(!r.join('|').includes('防火管理人'));
  assert.throws(() => h.api(wang, 'listDuties'), /forbidden/);
});

test('讀取快取：第二次讀不碰試算表；存檔、直接改試算表後讀到最新資料', () => {
  const h = setup();
  const wang = h.login('wang', 'pass1234').token;
  const proto = h.sheets['員工'].constructor.prototype, orig = proto.getRange;
  let reads = 0;
  proto.getRange = function (...a) { reads++; return orig.apply(this, a); };
  h.api(wang, 'myTodo');                // 第一次會補欄位（快取作廢），再讀一次才是平常的情況
  reads = 0;
  h.api(wang, 'myTodo');
  const first = reads; reads = 0;
  const t2 = h.api(wang, 'myTodo');
  assert.ok(first === 0 || first > 3, '快取空的時候要讀試算表');
  assert.strictEqual(reads, 0, '第二次全部從快取');
  // 存檔後快取作廢
  const cur = h.api(wang, 'openRecord', { no: '211', cycle: '每日', label: h.run('today_()') });
  const items = {};
  cur.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: cur.rec.label, time: '08:10', who: '王小明', items, result: '全部正常' };
  const saved = h.api(wang, 'saveRecord', { no: '211', cycle: '每日', label: cur.rec.label, data, action: 'draft' });
  const t3 = h.api(wang, 'myTodo');
  assert.ok(t3.today.concat(t3.draft).some(c => c.id === saved.rec.id && c.status === '草稿'), '存完馬上看得到');
  // 從快取來的紀錄，內容只在打開時讀那一列
  reads = 0;
  const again = h.api(wang, 'openRecord', { id: saved.rec.id });
  assert.strictEqual(again.data.result, '全部正常');
  assert.strictEqual(reads, 1, '只讀內容那一列');
  // 有人直接在試算表上改（onEdit）→ 快取作廢
  const sh = h.sheets['表單清單'];
  sh.set(sh.d.findIndex(r => r[0] === '211') + 1, sh.d[0].indexOf('啟用填寫') + 1, '否');
  assert.ok(h.api(wang, 'myTodo').overdue.some(c => c.no === '211'), '沒有 onEdit 時還是舊資料（10 分鐘內）');
  h.run('onEdit({ range: { getSheet: function () { return { getName: function () { return "表單清單"; } }; } } })');
  assert.ok(!h.api(wang, 'myTodo').overdue.some(c => c.no === '211'), 'onEdit 之後讀到最新資料');
  proto.getRange = orig;
  assert.ok(t2.overdue.length >= 1);
});


test('boot(true) 順便帶回待辦；列表不讀內容欄，紀錄用索引查', () => {
  const h = setup();
  const wang = h.login('wang', 'pass1234').token;
  const b = h.api(wang, 'boot', true);
  assert.strictEqual(b.who.id, 'wang');
  assert.ok(b.todo && b.todo.overdue.length >= 1);
  assert.strictEqual(h.api(wang, 'boot').todo, undefined);
  const cur = h.api(wang, 'openRecord', { no: '33', isNew: true });
  const r = h.api(wang, 'saveRecord', { no: '33', data: { name: '甲', evDate: '2026-12-02' }, action: 'draft' });
  // 沒有快取時（寫入型呼叫）讀紀錄也不讀內容欄
  const n = h.run(`MEMO_ = {}; recRows_(); recTable_().lazy`);
  assert.ok(n, '內容欄延後讀');
  assert.strictEqual(h.api(wang, 'openRecord', { id: r.rec.id }).data.name, '甲');
  assert.ok(cur);
});

test('表單設定：上傳範本（Word 轉 Google 文件、PDF 原樣保存）', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token, lee = h.login('lee', 'pass1234').token;
  const b64 = Buffer.from('hello').toString('base64');
  let l = h.api(admin, 'uploadTemplate', { no: '211', name: '火源檢查.docx', type: '', b64 });
  let f = l.find(x => x.no === '211');
  assert.strictEqual(f.tpl, 'DOC1'); assert.strictEqual(f.tplType, '文件'); assert.strictEqual(f.tplName, '火源檢查.docx');
  assert.ok(h.calls.some(c => c[0] === 'fetch'));
  l = h.api(admin, 'uploadTemplate', { no: '197', name: '廚房.pdf', type: 'application/pdf', b64 });
  f = l.find(x => x.no === '197');
  assert.strictEqual(f.tplType, 'PDF'); assert.ok(f.tpl);
  assert.throws(() => h.api(admin, 'uploadTemplate', { no: '197', name: 'x.exe', type: 'application/x-msdownload', b64 }), /bad_tpl_type/);
  assert.throws(() => h.api(lee, 'uploadTemplate', { no: '197', name: '廚房.pdf', type: 'application/pdf', b64 }), /forbidden/);
  l = h.api(admin, 'saveFormConfig', { no: '197', tpl: '' });
  assert.strictEqual(l.find(x => x.no === '197').tpl, '');
});

test('doPost：GitHub Pages 用的 JSON API，權限與 api() 相同', () => {
  const h = setup();
  const post = q => { h.run('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false;'); return JSON.parse(h.ctx.doPost({ postData: { contents: JSON.stringify(q) } }).s); };
  const s = post({ fn: 'login', args: ['wang', 'pass1234'] }).res;
  assert.ok(s.token);
  assert.strictEqual(post({ fn: 'login', args: ['wang', 'nope'] }).err, 'bad_login');
  const b = post({ fn: 'boot', tok: s.token, args: [true] }).res;
  assert.strictEqual(b.who.id, 'wang');
  assert.ok(b.todo.overdue.length >= 1);
  assert.strictEqual(post({ fn: 'boot', tok: 'x', args: [] }).err, 'need_login');
  assert.strictEqual(post({ fn: 'hashPlain_', tok: s.token, args: [] }).err, 'bad_fn');
  assert.strictEqual(post({ fn: 'listAccounts', tok: s.token, args: [] }).err, 'forbidden');
});

test('接上 Cloudflare 之後，Google 網址不能登入或讀寫；Cloudflare 帶金鑰的呼叫照常', () => {
  const h = setup(), key = 'k'.repeat(32);
  const post = q => { h.run('0'); return JSON.parse(h.ctx.doPost({ postData: { contents: JSON.stringify(q) } }).s); };
  const tok = h.login('wang', 'pass1234').token, code = h.api(h.login('admin', 'pass1234').token, 'saveAccount', { name: '林新進', title: '照服員', dept: '照服組', campus: '民雄', id: 'lin', role: '填寫者', on: true });
  assert.ok(code);
  Object.assign(h.props, { workerUrl: 'https://api.example', syncKey: key });
  const before = JSON.stringify([h.sheets['員工'].d, h.sheets['修改紀錄'].d]);
  // 直接打網址
  for (const q of [{ fn: 'login', args: ['wang', 'pass1234'] }, { fn: 'login', args: ['wang', 'nope'] }, { fn: 'firstLogin', args: ['lin', '1234', 'newpass1'] }, { fn: 'boot', tok, args: [] }, { fn: 'listForms', tok, args: [] }]) assert.strictEqual(post(q).err, 'moved', q.fn);
  // 從頁面用 google.script.run
  assert.throws(() => h.login('wang', 'pass1234'), /moved/);
  assert.throws(() => h.run("firstLogin('lin', '1234', 'newpass1')"), /moved/);
  assert.throws(() => h.api(tok, 'boot'), /moved/);
  // 沒有金鑰不能用內部呼叫繞過去
  assert.strictEqual(post({ key: 'x'.repeat(32), fn: '_pass', q: { fn: 'login', args: ['wang', 'pass1234'] } }).err, 'bad_key');
  assert.strictEqual(post({ key: '', fn: '_pass', q: { fn: 'login', args: ['wang', 'pass1234'] } }).err, 'moved');
  assert.strictEqual(JSON.stringify([h.sheets['員工'].d, h.sheets['修改紀錄'].d]), before, '擋下時沒有寫任何資料');
  // Cloudflare 帶金鑰
  assert.ok(post({ key, fn: '_ping' }).ok);
  assert.strictEqual(post({ key, fn: '_call', user: 'admin', name: 'getSettings', args: [] }).res.worker, 'https://api.example');
  assert.ok(post({ key, fn: '_pass', q: { fn: 'login', args: ['wang', 'pass1234'] } }).res.token);
  assert.strictEqual(post({ key, fn: '_pass', q: { fn: 'hashPlain_', tok, args: [] } }).err, 'bad_fn');
});

test('職務改名：表單與人員一起改；改成已存在的名稱就併入', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token, wang = h.login('wang', 'pass1234').token;
  const before = h.api(admin, 'listDuties');
  const cnt = t => before.duties.find(d => d.title === t);
  const a = cnt('防火管理人');
  assert.ok(a && a.resp >= 1);
  // 1) 直接改名（新名稱不存在）
  const d1 = h.api(admin, 'renameDuty', { from: '防火管理人', to: '防火管理員' });
  assert.ok(!d1.duties.some(d => d.title === '防火管理人'));
  const renamed = d1.duties.find(d => d.title === '防火管理員');
  assert.strictEqual(renamed.resp, a.resp);
  assert.deepStrictEqual(renamed.people, a.people);
  const f1 = h.api(wang, 'listForms').filter(f => f.mine).map(f => f.name);
  assert.ok(f1.includes('日常火源自行檢查表'));           // 人員跟著改名，表單還在王小明的待辦
  // 2) 併入：把「防火管理員」改成既有的「護理師」，人員與表單合併
  const d2 = h.api(admin, 'renameDuty', { from: '防火管理員', to: '護理師' });
  const merged = d2.duties.find(d => d.title === '護理師');
  assert.ok(merged && merged.resp >= renamed.resp);
  assert.ok(!d2.duties.some(d => d.title === '防火管理員'));
  // 3) 不能改成含空白或分隔符的名稱
  assert.throws(() => h.api(admin, 'renameDuty', { from: '護理師', to: '護理 師' }), /bad_title/);
  assert.throws(() => h.api(wang, 'renameDuty', { from: '護理師', to: '社工' }), /forbidden/);
});

test('職務照高低排：執行長、副執行長、總監、主任、副主任在上面，新增的也排得進去', () => {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1, r = sh.d.findIndex(x => x[0] === '張大明') + 1;
  sh.set(r, col('帳號'), 'admin'); sh.set(r, col('密碼'), 'pass1234');
  const admin = h.login('admin', 'pass1234').token;
  ['司機', '照服員', '開發總監', '副執行長', '志工隊長', '花藝'].forEach(title => h.api(admin, 'addDuty', { title, perm: title !== '花藝' }));
  const list = h.api(admin, 'listDuties').duties.map(d => d.title);
  assert.deepStrictEqual(list, ['負責人', '執行長', '副執行長', '開發總監', '主任', '副主任', '護理長', '志工隊長', '防火管理人', '護理師', '社工行政', '會計', '照服員', '司機', '花藝']);
  assert.deepStrictEqual(h.api(admin, 'getPerms').roles.slice(5).map(x => x.duty), ['副執行長', '開發總監', '志工隊長', '照服員', '司機']);
  assert.deepStrictEqual(h.api(admin, 'listStaffPage').duties, list, '人員視窗選的是同一份、同一個順序');
});

test('新增職務：還沒有人、還沒有表單也會留著；改名、選人、移除都跟著動', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token, wang = h.login('wang', 'pass1234').token;
  const get = (d, t) => d.duties.find(x => x.title === t);
  const row = n => h.api(admin, 'listDuties').staff.find(a => a.name === n).row;
  // 1) 只填名稱也可以，重新讀還在
  assert.deepStrictEqual(get(h.api(admin, 'addDuty', { title: ' 志工隊長 ' }), '志工隊長'), { title: '志工隊長', resp: 0, respSys: 0, sup: 0, people: [] });
  h.run('MEMO_ = {}');
  assert.ok(get(h.api(admin, 'listDuties'), '志工隊長'));
  // 2) 同時選人：不會動到那個人原本的職務
  const had = h.api(admin, 'listDuties').staff.find(a => a.name === '李小華').titles;
  const d2 = h.api(admin, 'addDuty', { title: '環保專員', rows: [row('李小華')] });
  assert.deepStrictEqual(get(d2, '環保專員').people, [row('李小華')]);
  assert.strictEqual(d2.staff.find(a => a.name === '李小華').titles, [had, '環保專員'].filter(Boolean).join('、'));
  // 把人都拿掉，職務還在
  assert.deepStrictEqual(get(h.api(admin, 'saveDuty', { title: '環保專員', rows: [] }), '環保專員').people, []);
  // 3) 已經有的（表單上的、人員的、剛新增的）不能再加一次
  ['防火管理人', '副主任', '志工隊長'].forEach(t => assert.throws(() => h.api(admin, 'addDuty', { title: t }), /dup_title/, t));
  // 4) 名稱要和存進去的一樣，不能偷偷改掉
  ['', '志工 隊長', '志工、隊長', '志工/隊長', '志工／隊長', '志工（日班）', '志工?', '長'.repeat(31)].forEach(t => assert.throws(() => h.api(admin, 'addDuty', { title: t }), /bad_title/, t));
  assert.throws(() => h.api(admin, 'addDuty', { title: '司機', rows: 5 }), /bad_request/);
  assert.ok(!get(h.api(admin, 'listDuties'), '司機'), '沒存成功就不能留下名稱');
  assert.throws(() => h.api(wang, 'addDuty', { title: '司機' }), /forbidden/);
  // 5) 改名、併入
  const d5 = h.api(admin, 'renameDuty', { from: '志工隊長', to: '志工組長' });
  assert.ok(get(d5, '志工組長') && !get(d5, '志工隊長'));
  const d6 = h.api(admin, 'renameDuty', { from: '志工組長', to: '環保專員' });
  assert.strictEqual(d6.duties.filter(x => /志工|環保/.test(x.title)).length, 1);
  // 6) 表單設定選了它，就是一般的職務
  const f = h.api(admin, 'listFormConfig').find(x => x.no === '65');
  h.api(admin, 'saveFormConfig', { no: '65', rev: f.rev, resp: '環保專員' });
  h.api(admin, 'saveDuty', { title: '環保專員', rows: [row('李小華')] });
  assert.strictEqual(get(h.api(admin, 'listDuties'), '環保專員').resp, 1);
  assert.ok(h.api(admin, 'listFormConfig').find(x => x.no === '65').assignees.includes('李小華'));
  // 7) 還有表單在用就不能移除
  assert.throws(() => h.api(admin, 'deleteDuty', { title: '環保專員' }), /duty_used/);
});

test('移除職務：沒有表單在用才可以，人員的職務一起拿掉', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token, wang = h.login('wang', 'pass1234').token;
  const staff = n => h.api(admin, 'listStaffPage').list.find(a => a.name === n);
  const had = ['李小華', '張大明'].map(n => staff(n).titles);
  h.api(admin, 'saveAccount', Object.assign({}, staff('張大明'), { dept: '管理員', titles: [had[1], '司機'].filter(Boolean).join('、') }));   // 選人的名單看不到的人也要拿掉
  h.api(admin, 'saveDuty', { title: '司機', rows: [staff('李小華').row] });
  assert.throws(() => h.api(wang, 'deleteDuty', { title: '司機' }), /forbidden/);
  const d = h.api(admin, 'deleteDuty', { title: '司機' });
  assert.ok(!d.duties.some(x => x.title === '司機'));
  assert.deepStrictEqual(['李小華', '張大明'].map(n => staff(n).titles), had);
  h.api(admin, 'addDuty', { title: '司機' });
  h.api(admin, 'deleteDuty', { title: '司機' });
  assert.ok(!h.api(admin, 'listDuties').duties.some(x => x.title === '司機'));
  assert.throws(() => h.api(admin, 'deleteDuty', { title: '司機' }), /no_duty/);
  assert.throws(() => h.api(admin, 'deleteDuty', { title: '防火管理人' }), /duty_used/);
});

test('職務改人後，人員頁跟著變（即使有「（建議）」欄且「對應總表職稱」是空的）', () => {
  const h = setup();
  const sh = h.sheets['員工'];
  const admin = h.login('admin', 'pass1234').token;
  // 舊資料：「（建議）」欄有舊值，正式欄是空的
  const sug = sh.d[0].length; sh.d[0].push('對應總表職稱（建議）');
  const fire = sh.d[0].length; sh.d[0].push('對應總表職稱');
  const row = n => sh.d.findIndex(r => r[0] === n);
  sh.d.forEach((r, i) => { if (i) { while (r.length < fire + 1) r.push(''); } });
  sh.d[row('王小明')][sug] = '防火管理人';
  h.api(admin, 'saveDuty', { title: '防火管理人', rows: [] });               // 拿掉所有人
  const a = h.api(admin, 'listStaffPage').list.find(x => x.name === '王小明');
  assert.ok(!a.titles.includes('防火管理人'), '人員頁不該再顯示舊的職務：' + a.titles);
  const kid = h.api(admin, 'listStaffPage').list.find(x => x.name === '張大明').row;
  h.api(admin, 'saveDuty', { title: '防火管理人', rows: [kid] });
  assert.ok(h.api(admin, 'listStaffPage').list.find(x => x.name === '張大明').titles.includes('防火管理人'));
});

test('日曆同步自動設定說明、清空預設提醒、分享給系統管理員（失敗不中斷）', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  // 還沒填 Email 時列入 shareNoEmail，不中斷同步
  const r0 = h.api(admin, 'syncCalendar');
  assert.ok(r0.created >= 1);
  assert.ok(r0.shareNoEmail.includes('張大明'));
  assert.ok(h.calls.some(c => c[0] === 'cal.desc' && /自動產生與同步/.test(c[2])));
  assert.ok(h.calls.some(c => c[0] === 'cal.reminders' && Array.isArray(c[2]) && c[2].length === 0));
  // 補上管理員 Email 後自動分享唯讀權限
  const sh = h.sheets['員工'], head = sh.d[0];
  sh.set(sh.d.findIndex(r => r[0] === '張大明') + 1, head.indexOf('Email') + 1, 'admin@example.com');
  const r1 = h.api(admin, 'syncCalendar');
  assert.ok(h.calls.some(c => c[0] === 'cal.acl' && c[2] === 'reader' && c[3] === 'admin@example.com'));
  assert.ok(r1.shared.includes('張大明'));
  // 分享失敗時不中斷事件同步，且記入提醒紀錄
  h.ctx.Calendar.Acl.insert = () => { throw new Error('acl_fail'); };
  const r2 = h.api(admin, 'syncCalendar');
  assert.ok(r2.shareErrors.includes('張大明'));
});

test('每張表單自訂排程：儲存設定、待辦期別計算、日曆 RRULE 與變更自動更新', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  // 先同步一次日曆（預設規則）
  h.api(admin, 'syncCalendar');
  // 設定 197 廚房管理表為「每 2 月，15 號，2026-01-15 起」
  const l = h.api(admin, 'saveFormConfig', {
    no: '197',
    sched: { start: '2026-01-15', interval: '2月', dom: '15', md: '' }
  });
  const f = l.find(x => x.no === '197');
  assert.strictEqual(f.sched.start, '2026-01-15');
  assert.strictEqual(f.sched.interval, '2月');
  assert.strictEqual(f.sched.dom, '15');
  assert.ok(f.schedText.includes('每 2 月') && f.schedText.includes('15 號'));
  // 驗證自訂排程期別與 RRULE
  const ps = h.run("schedulePeriodsBetween_(formOf_('197'), '每月', '2026-01-01', '2026-06-01', 20)");
  assert.ok(ps.some(p => p.due === '2026-01-15'));
  assert.ok(ps.some(p => p.due === '2026-03-15'));
  assert.ok(ps.some(p => p.due === '2026-05-15'));
  const rr = h.run("scheduleRruleOf_(formOf_('197'), '每月', '2026-05-01')");
  assert.strictEqual(rr.first, '2026-01-15');
  assert.strictEqual(rr.rule, 'RRULE:FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15');
  // 再次同步日曆：因為 RRULE 變了，應自動 patch 既有事件
  const r2 = h.api(admin, 'syncCalendar');
  assert.ok(r2.updated >= 1);
  assert.ok(h.calls.some(c => c[0] === 'cal.patch' && c[2] === 'RRULE:FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15'));
  // 驗證每年月日
  h.api(admin, 'saveFormConfig', { no: '214', sched: { start: '2026-03-31', interval: '1年', dom: '', md: '3/31' } });
  const rrY = h.run("scheduleRruleOf_(formOf_('214'), '每月', '2026-05-01')");
  assert.strictEqual(rrY.rule, 'RRULE:FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=31');
});

test('首次登入代碼：正確設定密碼、用過失效、錯 5 次作廢、過期失效、10 次鎖定、不影響已設密碼帳號', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  // 1) 建立無密碼新帳號並產生 4 位數代碼（只存雜湊）
  const list = h.api(admin, 'saveAccount', { name: '林新進', title: '照服員', dept: '照服組', campus: '民雄', id: 'lin', pw: '', role: '填寫者', on: true });
  const lin = list.find(x => x.id === 'lin');
  assert.ok(lin && !lin.hasPw);
  const fc1 = h.api(admin, 'issueFirstCode', lin.row);
  assert.match(fc1.code, /^\d{4}$/);
  // 確認試算表裡不存明碼
  const sh = h.sheets['員工'], head = sh.d[0], rLin = sh.d[lin.row - 1];
  const storedHash = rLin[head.indexOf('首次代碼雜湊')];
  assert.ok(storedHash && !storedHash.includes(fc1.code));

  // 2) 錯代碼 4 次回 wrong_code，第 5 次作廢回 expired_code，之後連正確代碼也無法使用
  const bad = fc1.code === '0000' ? '9999' : '0000';
  for (let i = 0; i < 4; i++) assert.throws(() => h.run(`firstLogin('lin', '${bad}', 'newpass123')`), /wrong_code/);
  assert.throws(() => h.run(`firstLogin('lin', '${bad}', 'newpass123')`), /expired_code/);
  assert.throws(() => h.run(`firstLogin('lin', '${fc1.code}', 'newpass123')`), /wrong_code/);

  // 3) 過期代碼回 expired_code 並自動清除
  const fc2 = h.api(admin, 'issueFirstCode', lin.row);
  sh.set(lin.row, head.indexOf('代碼到期') + 1, '2020-01-01 00:00:00');
  assert.throws(() => h.run(`firstLogin('lin', '${fc2.code}', 'newpass123')`), /expired_code/);
  assert.strictEqual(sh.get(lin.row, head.indexOf('首次代碼雜湊') + 1), '');

  // 4) 重新發代碼，透過 doPost 公開呼叫 firstLogin：正確代碼可直接設密碼並登入
  h.cache['lf_lin'] = '0';
  const fc3 = h.api(admin, 'issueFirstCode', lin.row);
  const post = q => { h.run('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false;'); return JSON.parse(h.ctx.doPost({ postData: { contents: JSON.stringify(q) } }).s); };
  assert.strictEqual(post({ fn: 'firstLogin', args: ['lin', fc3.code, '123'] }).err, 'bad_pw');
  const sess = post({ fn: 'firstLogin', args: ['lin', fc3.code, 'mynewpw88'] }).res;
  assert.ok(sess && sess.token && sess.name === '林新進');
  assert.strictEqual(h.api(sess.token, 'boot').who.id, 'lin');

  // 5) 用過的代碼不能再用；新密碼可正常登入；已經有密碼的人再發的代碼不能拿來改密碼（只能接上 Google）
  assert.throws(() => h.run(`firstLogin('lin', '${fc3.code}', 'otherpw88')`), /wrong_code/);
  assert.ok(h.login('lin', 'mynewpw88').token);
  const fc4 = h.api(admin, 'issueFirstCode', lin.row);
  assert.throws(() => h.run(`firstLogin('lin', '${fc4.code}', 'otherpw88')`), /wrong_code/);
  assert.ok(h.login('lin', 'mynewpw88').token, '原本的密碼不變');
  // 每一組代碼都不一樣，只看代碼就認得出是誰
  h.api(admin, 'saveAccount', { name: '林二號', id: 'lin2', role: '填寫者', on: true });
  h.run("gen4Code_ = (function (g, n) { return function () { return n++ ? g() : '" + fc4.code + "'; }; })(gen4Code_, 0)");
  assert.notStrictEqual(h.api(admin, 'issueFirstCode', 'lin2').code, fc4.code);

  // 6) 不存在的帳號也回 wrong_code（不揭露帳號是否存在），且錯滿 10 次鎖定
  for (let i = 0; i < 10; i++) assert.throws(() => h.run("firstLogin('ghost_user', '1234', 'abcdef')"), /wrong_code/);
  assert.throws(() => h.run("firstLogin('ghost_user', '1234', 'abcdef')"), /locked/);
});

test('重設為首次登入：舊密碼與登入立即失效、顯示新代碼、不能重設自己、離職帳號不行', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  const list = h.api(admin, 'saveAccount', { name: '黃重設', title: '照服員', dept: '照服組', campus: '民雄', id: 'hwang', pw: 'oldpass11', role: '填寫者', on: true });
  const hw = list.find(x => x.id === 'hwang');
  assert.ok(hw.hasPw);
  assert.ok(h.login('hwang', 'oldpass11').token);
  // 系統管理員不能把自己重設
  const me = list.find(x => x.id === 'admin');
  assert.throws(() => h.api(admin, 'resetToFirstLogin', me.row), /self_reset/);
  // 重設：回傳 4 位代碼，舊密碼登入失效
  const fc = h.api(admin, 'resetToFirstLogin', hw.row);
  assert.match(fc.code, /^\d{4}$/);
  assert.throws(() => h.login('hwang', 'oldpass11'), /bad_login|no_pw|wrong_code|bad/);
  // 同仁用新代碼自行設定密碼
  const sess = h.run(`firstLogin('hwang', '${fc.code}', 'brandnew99')`);
  assert.ok(sess && sess.token);
  assert.ok(h.login('hwang', 'brandnew99').token);
  // 離職帳號不能重設
  h.api(admin, 'saveAccount', { row: hw.row, name: '黃重設', id: 'hwang', role: '填寫者', on: false });
  assert.throws(() => h.api(admin, 'resetToFirstLogin', hw.row), /off_duty/);
});

test('重設：純數字帳號用帳號找人，不會被當成列號（避免重設到別人）', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  const list = h.api(admin, 'saveAccount', { name: '數字帳號', title: '照服員', dept: '照服組', campus: '民雄', id: '99', pw: 'oldpass11', role: '填寫者', on: true });
  const num = list.find(x => x.id === '99');
  const fc = h.api(admin, 'resetToFirstLogin', '99');
  assert.strictEqual(fc.id, '99');
  assert.strictEqual(fc.name, '數字帳號');
  assert.ok(num.row >= 2);
});

test('網址代號：表單用金鑰雜湊的代號，舊序號仍可開，代號不等於序號', () => {
  const h = setup();
  const wang = h.login('wang', 'pass1234').token;
  const b = h.api(wang, 'boot');
  const alias = b.aliases['211'];
  assert.ok(alias && alias !== '211', '網址不應該直接出現表單序號');
  assert.match(alias, /^[A-Za-z0-9_-]{12}$/);
  assert.strictEqual(h.api(wang, 'openForm', alias).form.no, '211');
  assert.strictEqual(h.api(wang, 'openForm', '211').form.no, '211');
  assert.strictEqual(h.api(wang, 'openForm', alias).form.alias, alias);
  assert.throws(() => h.api(wang, 'openForm', 'nope-nope-x'), /no_form/);
});

test('網址期別代號：待辦與表單帶期別代號，用代號開同一期，舊的週期＋期別仍可開，亂碼找不到回 no_period', () => {
  const h = setup();
  const wang = h.login('wang', 'pass1234').token;
  const t = h.api(wang, 'myTodo');
  const card = t.overdue.concat(t.today, t.soon, t.later).find(c => c.no === '211' && c.pa);
  assert.ok(card, '待辦卡要有期別代號');
  assert.match(card.pa, /^[A-Za-z0-9_-]{12}$/);
  assert.ok(!String(card.pa).includes(card.label), '代號不含期別文字');
  const byAlias = h.api(wang, 'openRecord', { no: h.api(wang, 'boot').aliases['211'], pa: card.pa });
  const byLabel = h.api(wang, 'openRecord', { no: '211', cycle: card.cycle, label: card.label });
  assert.strictEqual(byAlias.rec.label, byLabel.rec.label);
  assert.strictEqual(byAlias.rec.cycle, card.cycle);
  assert.throws(() => h.api(wang, 'openRecord', { no: '211', pa: 'zzzzzzzzzzzz' }), /no_period/);
});

test('部門「管理員」：可以登入管理，但不出現在任何填寫人、審核人、職務或提醒名單', () => {
  const h = setup();
  const admin = h.login('admin', 'pass1234').token;
  h.api(admin, 'saveAccount', { name: '純管理', title: '主任秘書', dept: '管理員', id: 'boss', pw: 'abcdef', role: '系統管理員', titles: '防火管理人', email: 'boss@example.com', on: true });
  const s = h.login('boss', 'abcdef');
  assert.strictEqual(s.role, '系統管理員');
  const boss = h.api(s.token, 'listAccounts').find(a => a.id === 'boss');
  assert.ok(boss, '管理頁看得到自己');
  // 不在職務負責人名單與人員選單
  const d = h.api(admin, 'listDuties');
  assert.ok(!d.staff.some(a => a.name === '純管理'));
  assert.ok(d.duties.find(x => x.title === '防火管理人').people.every(r => d.staff.some(a => a.row === r)));
  // 填寫人下拉、審核人備援、待辦指派都不含
  assert.ok(!h.run('staffNames_()').some(a => a.name === '純管理'));
  assert.ok(!h.run('byTitles_("防火管理人")').some(a => a.name === '純管理'));
  assert.ok(!h.run('reviewers_(forms_()[0])').some(a => a.name === '純管理'));
  assert.ok(!h.run('peopleFrom_("純管理")').length);
  // 仍然能用管理功能
  assert.doesNotThrow(() => h.api(s.token, 'listStaffPage'));
});

test('填寫紀錄空白列用完時，Google 端新增紀錄會先加列不會失敗', () => {
  const h = setup();
  const wang = h.login('wang', 'pass1234').token;
  h.run('recTable_()');
  const sh = h.sheets['填寫紀錄'];
  sh.maxRows = sh.getLastRow();
  const r = h.api(wang, 'saveRecord', { no: '211', cycle: '每日', label: h.run('today_()'), data: { time: '08:00' }, action: 'draft' });
  assert.ok(r.rec.id);
  assert.ok(sh.getMaxRows() > 1);
});

test('每日排程：不比排定的時間早跑', () => {
  const h = setup(), hour = new Date().getHours();
  h.user.active = '';
  h.props.dailyHour = String(hour + 1); h.run('dailyJob()'); assert.strictEqual(h.props.dailyJob, undefined);
  h.props.dailyHour = String(hour); h.run('dailyJob()'); assert.ok(h.props.dailyJob, '時間到了就照常');
});
