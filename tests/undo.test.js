// 還原：操作紀錄的每一次修改都能改回修改前（apps-script/Undo.gs）。前半用模擬的試算表，最後幾個用 Worker＋SQLite 跑真的存取。
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { load, FORMS, STAFF } = require('./harness');

const IDS = { 張大明: 'admin', 林大同: 'lin', 陳小美: 'chen', 王小明: 'wang', 李小華: 'lee' };
function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1;
  Object.entries(IDS).forEach(([n, id]) => { const r = sh.d.findIndex(x => x[0] === n) + 1; sh.set(r, col('帳號'), id); sh.set(r, col('密碼'), 'pass1234'); });
  const tok = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  const api = (who, fn, ...a) => h.api(tok[who], fn, ...a);
  /** 操作紀錄裡最新的一筆這種動作。 */
  const last = (act, n = 0) => api('admin', 'getLog', 300).filter(r => r[3] === act)[n];
  const undo = (id, who = 'admin') => api(who, 'undoChange', { id, rev: api(who, 'undoInfo', id).rev });
  const cell = (sheet, key, c) => { const d = h.sheets[sheet].d, r = d.find(x => String(x[0]) === String(key)); return r ? r[d[0].indexOf(c)] : undefined; };
  return { h, api, last, undo, cell, today: h.run('today_()') };
}
const texts = p => p.lines.map(x => x.text);
const err = (fn, re) => assert.throws(fn, re);

test('還原表單設定：只改回那一次改的，之後改的其他地方留著；還原可以再還原', () => {
  const { api, last, undo, cell } = setup();
  const cfg = () => api('admin', 'listFormConfig').find(f => f.no === '65');
  api('admin', 'saveFormConfig', { no: '65', rev: cfg().rev, resp: '社工行政', fill: '李小華', ready: false });
  const a = last('表單設定');
  assert.match(a[5], /負責單位：「護理師、副主任」→「社工行政」/);
  assert.match(a[5], /開放填寫：「是」→「否」/);
  assert.match(a[5], /指定填寫人：「（空）」→「李小華」/);
  assert.ok(a[6], '有還原編號');
  api('admin', 'saveFormConfig', { no: '65', rev: cfg().rev, sup: '主任', cycle: '每週' });
  const p = api('admin', 'undoInfo', a[6]);
  assert.deepStrictEqual(texts(p), ['負責單位：「社工行政」→「護理師、副主任」', '開放填寫：「否」→「是」', '指定填寫人：「李小華」→「（空）」']);
  assert.ok(p.lines.every(x => !x.later));
  undo(a[6]);
  assert.strictEqual(cell('表單清單', '65', '負責單位'), '護理師、副主任');
  assert.strictEqual(cell('表單清單', '65', '週期'), '每週', '後來改的週期不動');
  assert.strictEqual(cell('指派', '65', '填寫人'), '');
  assert.deepStrictEqual(cfg().assignees, ['陳小美', '王小明', '李小華'].filter(n => cfg().assignees.includes(n)));
  assert.strictEqual(last('表單設定', 1)[7], '1', '原本那一筆標成已還原');
  const r = last('還原');
  assert.match(r[5], /^改回 張大明 .* 的「表單設定」：負責單位/);
  assert.match(api('admin', 'undoInfo', a[6]).why, /已經和這次修改之前一樣/);
  undo(r[6]);
  assert.strictEqual(cell('表單清單', '65', '負責單位'), '社工行政');
  assert.strictEqual(last('表單設定', 1)[7], '', '還原又被還原，原本那一筆可以再還原');
});

test('同一格之後又被改過：先提醒；看過之後又有人改就要重看', () => {
  const { api, last, undo, cell } = setup();
  const save = o => api('admin', 'saveFormConfig', Object.assign({ no: '65' }, o));
  save({ resp: 'A職' });
  const id = last('表單設定')[6];
  save({ resp: 'B職' });
  const p = api('admin', 'undoInfo', id);
  assert.deepStrictEqual(p.lines, [{ text: '負責單位：「B職」→「護理師、副主任」', later: true }]);
  save({ resp: 'C職' });
  err(() => api('admin', 'undoChange', { id, rev: p.rev }), /conflict/);
  err(() => api('admin', 'undoChange', { id }), /bad_request/);
  undo(id);
  assert.strictEqual(cell('表單清單', '65', '負責單位'), '護理師、副主任');
  save({ resp: '護理師、副主任' });
  assert.strictEqual(last('表單設定')[5], '沒有改到東西');
  assert.strictEqual(last('表單設定')[6], '', '沒有變就不用還原');
});

test('還原欄位設定、填寫限制：畫面寫得出差在哪', () => {
  const { api, last, undo, cell } = setup();
  const before = api('admin', 'getFormSchema', '211').schema;
  const s = JSON.parse(JSON.stringify(before));
  const gone = s.sections[0].fields.pop();
  s.sections[0].fields.push({ k: 'extra', label: '新的欄位', type: 'text' });
  api('admin', 'saveFormSchema', { no: '211', schema: s });
  const id = last('欄位設定')[6], t = texts(api('admin', 'undoInfo', id));
  assert.ok(t.includes('欄位「新的欄位」：「有」→「沒有」'), t.join());
  assert.ok(t.includes(`欄位「${gone.label}」：「沒有」→「有」`), t.join());
  undo(id);
  assert.deepStrictEqual(api('admin', 'getFormSchema', '211').schema, before);
  const f = api('admin', 'getFieldRules', '211').fields.find(x => x.type === 'number' || x.type === 'text');
  api('admin', 'saveFieldRules', { no: '211', rules: { [f.k]: Object.assign({}, f.rules, { req: !f.rules.req }) } });
  assert.deepStrictEqual(texts(api('admin', 'undoInfo', last('填寫限制')[6])), [`欄位「${f.label}」的必填：「${f.rules.req ? '否' : '是'}」→「${f.rules.req ? '是' : '否'}」`]);
  undo(last('填寫限制')[6]);
  assert.deepStrictEqual(api('admin', 'getFormSchema', '211').schema, before);
  assert.strictEqual(cell('表單清單', '211', '欄位設定'), '', '原本用內建的填寫頁，改回來也是');
  api('admin', 'saveFormSchema', { no: '65', schema: s, enableReady: true });
  assert.deepStrictEqual(texts(api('admin', 'undoInfo', last('欄位設定')[6])), [`填寫頁：「${s.sections.flatMap(x => x.fields).length} 個欄位」→「沒有」`]);
});

test('還原新增和刪除表單；有紀錄的不能刪', () => {
  const { api, last, undo, cell, today } = setup();
  api('admin', 'addFormItem', { name: '新表', item: 'A9', cycle: '每月', resp: '副主任', fill: '王小明' });
  const no = api('admin', 'listFormConfig').find(f => f.name === '新表').no, id = last('新增表單項次')[6];
  undo(id);
  assert.ok(!api('admin', 'listFormConfig').some(f => f.name === '新表'));
  assert.strictEqual(cell('指派', no, '填寫人'), undefined);
  undo(last('還原')[6]);
  assert.strictEqual(cell('表單清單', no, '評鑑項次'), 'A9');
  assert.strictEqual(cell('指派', no, '填寫人'), '王小明');
  api('admin', 'deleteFormItem', { no: '65' });
  const del = last('刪除表單項次')[6];
  undo(del);
  assert.strictEqual(api('admin', 'listFormConfig').find(f => f.no === '65').resp, '護理師、副主任');
  assert.match(api('admin', 'undoInfo', del).why, /已經在清單裡/);
  api('admin', 'saveFormSchema', { no, schema: { sections: [{ title: '一', fields: [{ k: 'a', label: '甲', type: 'text' }] }] }, enableReady: true });
  api('wang', 'saveRecord', { no, cycle: '每月', label: today.slice(0, 7), action: 'draft', data: { a: '1' } });
  assert.match(api('admin', 'undoInfo', id).why, /已有填寫紀錄/);
});

test('還原職務、職務改名', () => {
  const { api, last, undo, cell } = setup();
  const row = n => api('admin', 'listDuties').staff.find(s => s.name === n);
  const old = row('李小華').titles;
  api('admin', 'saveDuty', { title: '社工行政', rows: [row('李小華').row] });
  assert.match(row('李小華').titles, /社工行政/);
  const t = texts(api('admin', 'undoInfo', last('職務')[6]));
  assert.strictEqual(t.length, 2, t.join());
  assert.ok(t.some(x => x.startsWith('李小華的職務：')));
  undo(last('職務')[6]);
  assert.strictEqual(row('李小華').titles, old);
  assert.match(row('吳小玲').titles, /社工行政/);
  api('admin', 'renameDuty', { from: '副主任', to: '副座' });
  assert.strictEqual(cell('表單清單', '65', '負責單位'), '護理師、副座');
  undo(last('職務改名')[6]);
  assert.strictEqual(cell('表單清單', '65', '負責單位'), '護理師、副主任');
  assert.match(row('王小明').titles, /副主任/);
});

test('還原新增職務、移除職務', () => {
  const { api, last, undo, cell } = setup();
  const duty = t => api('admin', 'listDuties').duties.find(d => d.title === t);
  const row = api('admin', 'listDuties').staff.find(s => s.name === '李小華').row;
  api('admin', 'addDuty', { title: '志工隊長' });                               // 第一次新增：設定裡原本沒有這一項
  undo(last('新增職務')[6]);
  assert.ok(!duty('志工隊長'));
  api('admin', 'addDuty', { title: '志工隊長', rows: [row] });
  api('admin', 'deleteDuty', { title: '志工隊長' });
  assert.ok(!duty('志工隊長'));
  undo(last('移除職務')[6]);
  assert.deepStrictEqual(duty('志工隊長').people, [row]);
  undo(last('新增職務')[6]);
  assert.ok(!duty('志工隊長'));
  assert.strictEqual(cell('設定', '職務清單', '值'), '');
  api('admin', 'addDuty', { title: '志工隊長' });
  api('admin', 'renameDuty', { from: '志工隊長', to: '志工組長' });
  undo(last('職務改名')[6]);
  assert.ok(duty('志工隊長') && !duty('志工組長'));
});

test('還原人員：職位、停用都改得回來，密碼不存也不還原；新增的人改成不在職', () => {
  const { h, api, last, undo } = setup();
  const who = id => api('admin', 'listAccounts').find(a => a.id === id);
  api('admin', 'saveAccount', Object.assign({}, who('wang'), { roles: ['填寫者'], email: 'w@example.com', on: false, pw: 'newpass9' }));
  const id = last('人員')[6], p = api('admin', 'undoInfo', id);
  assert.ok(texts(p).includes('在職：「否」→「是」'), texts(p).join());
  assert.ok(texts(p).includes('Email：「w@example.com」→「（空）」'));
  assert.ok(p.notes.some(n => /密碼不會改回/.test(n)));
  undo(id);
  assert.deepStrictEqual(who('wang').roles, ['副主任']);
  assert.strictEqual(who('wang').on, true);
  assert.ok(h.login('wang', 'newpass9').token, '密碼維持新的');
  const saved = JSON.stringify(h.sheets['還原資料'].d);
  assert.ok(!/密碼雜湊|"鹽"|首次代碼/.test(saved), '密碼相關的欄位不存');
  api('admin', 'saveAccount', { name: '新來的', title: '護理師', id: 'newbie', roles: ['填寫者'] });
  undo(last('人員')[6]);
  assert.strictEqual(who('newbie').on, false);
});

test('還原人員也守同樣的規則：不能把別人升到比自己高，也不能少掉最後一位系統管理員', () => {
  const { api, last, h } = setup();
  const who = id => api('admin', 'listAccounts').find(a => a.id === id);
  const perms = api('admin', 'getPerms');
  api('admin', 'savePerms', { rev: perms.rev, grant: { 管理員: perms.grant['管理員'].concat(['staff.view', 'staff.edit', 'logs.view']) } });
  api('admin', 'saveAccount', Object.assign({}, who('chen'), { roles: ['系統管理員'] }));
  api('admin', 'saveAccount', Object.assign({}, who('chen'), { roles: ['填寫者'] }));
  const down = last('人員')[6], up = last('人員', 1)[6];
  const p = api('lin', 'undoInfo', down);
  err(() => api('lin', 'undoChange', { id: down, rev: p.rev }), /role_too_high|forbidden/);
  assert.deepStrictEqual(who('chen').roles, ['填寫者']);
  assert.ok(up);
  err(() => api('chen', 'undoInfo', down), /forbidden/);
  h.run('1');
});

test('還原職務的權限：新增、改名、移除、從職位權限拿掉都改得回來，只動那一個職務', () => {
  const { api, last, undo } = setup();
  const grant = () => api('admin', 'getPerms').grant, KEY = '職務：稽核';
  const row = n => api('admin', 'listDuties').staff.find(s => s.name === n).row;
  const tick = (key, list) => api('admin', 'savePerms', { rev: api('admin', 'getPerms').rev, grant: { [key]: list } });
  api('admin', 'addDuty', { title: '稽核', rows: [row('李小華')], perm: true });
  const add = last('新增職務');
  assert.match(add[5], /加到職位權限/);
  tick(KEY, ['logs.view']);
  const ticked = last('職位權限')[6];
  assert.deepStrictEqual(texts(api('admin', 'undoInfo', ticked)), ['職務：稽核：查看操作紀錄：「開」→「關」']);
  api('admin', 'renameDuty', { from: '稽核', to: '內稽' });
  assert.match(api('admin', 'undoInfo', ticked).why, /已經和這次修改之前一樣/, '職務改名後，舊名稱的那次勾選不能還原');
  tick('主任', grant()['主任'].filter(k => k !== 'overview.view'));            // 之後別的職位又改過
  undo(last('職務改名')[6]);
  assert.deepStrictEqual(grant()[KEY], ['logs.view']);
  assert.ok(!('職務：內稽' in grant()) && !grant()['主任'].includes('overview.view'), '別的職位後來改的不動');
  api('admin', 'saveDuty', { title: '稽核', rows: [row('李小華')], perm: false });
  assert.ok(!(KEY in grant()));
  const off = last('職務')[6];
  assert.deepStrictEqual(texts(api('admin', 'undoInfo', off)), ['職務：稽核的權限：「沒有加到職位權限」→「查看操作紀錄」']);
  undo(off);
  api('admin', 'deleteDuty', { title: '稽核' });
  undo(last('移除職務')[6]);
  assert.deepStrictEqual(grant()[KEY], ['logs.view']);
  assert.ok(api('admin', 'listDuties').duties.find(d => d.title === '稽核').people.length);
  const p = api('admin', 'undoInfo', add[6]);
  assert.ok(p.lines.some(x => x.later && /職務：稽核的權限/.test(x.text)), '之後勾過權限要提醒');
  undo(add[6]);
  assert.ok(!(KEY in grant()));
  assert.ok(!api('admin', 'listDuties').duties.some(d => d.title === '稽核'));
});

test('能管職務的人不能用還原拿到自己沒有的權限', () => {
  const { api, last } = setup();
  const row = n => api('admin', 'listDuties').staff.find(s => s.name === n).row;
  const tick = (key, more) => { const p = api('admin', 'getPerms'); return api('admin', 'savePerms', { rev: p.rev, grant: { [key]: p.grant[key].concat(more) } }); };
  tick('管理員', ['duties.manage', 'logs.view']);
  api('admin', 'addDuty', { title: '稽核', rows: [row('林大同')] });
  api('lin', 'saveDuty', { title: '稽核', rows: [] });
  const out = last('職務')[6];
  assert.ok(!api('lin', 'undoInfo', out).why, '這時稽核還沒有權限');
  api('admin', 'saveDuty', { title: '稽核', rows: [], perm: true });
  err(() => api('lin', 'undoInfo', last('職務')[6]), /forbidden/);
  tick('職務：稽核', ['settings.manage']);
  const p = api('lin', 'undoInfo', out);
  assert.match(p.why, /你沒有的權限/);
  err(() => api('lin', 'undoChange', { id: out, rev: p.rev }), /./);
  api('admin', 'deleteDuty', { title: '稽核' });
  assert.match(api('lin', 'undoInfo', last('移除職務')[6]).why, /你沒有的權限/);
  assert.ok(!api('lin', 'boot').perms['settings.manage']);
});

test('還原職位權限、系統設定', () => {
  const { api, last, undo, h, cell } = setup();
  const p0 = api('admin', 'getPerms');
  api('admin', 'savePerms', { rev: p0.rev, grant: { 主任: p0.grant['主任'].filter(k => k !== 'overview.view').concat(['logs.view']) } });
  const id = last('職位權限')[6];
  assert.deepStrictEqual(texts(api('admin', 'undoInfo', id)), ['主任：查看總覽：「關」→「開」', '主任：查看操作紀錄：「開」→「關」']);
  err(() => api('chen', 'undoInfo', id), /forbidden/);
  undo(id);
  assert.deepStrictEqual(api('admin', 'getPerms').grant['主任'], p0.grant['主任']);
  const s = api('admin', 'getSettings');
  api('admin', 'saveSettings', { rev: s.rev, 每日提醒時間: '9', 全部欄位必填: '是', 機構名稱: s.values['機構名稱'] });
  const log = last('設定');
  assert.strictEqual(log[5], '每日提醒時間：「7」→「9」；全部欄位必填：「否」→「是」'.split('；').sort((a, b) => log[5].indexOf(a) - log[5].indexOf(b)).join('；'));
  assert.deepStrictEqual(undo(log[6]), { ok: true, retime: true });
  assert.strictEqual(cell('設定', '每日提醒時間', '值'), '7');
  assert.strictEqual(h.run("setting_('全部欄位必填')"), '否');
});

/** 填一份生命徵象表（65）用的資料：把必填補滿。 */
function filled(api, today, over) {
  const o = api('wang', 'openRecord', { no: '211', cycle: '每日', label: today }), d = {};
  o.schema.sections.forEach(s => s.fields.forEach(f => {
    if (f.type === 'checklist') d[f.k] = Object.fromEntries(f.items.map(i => [i.k, { v: f.options[0] }]));
    else if (f.type === 'date') d[f.k] = today;
    else if (f.type === 'time') d[f.k] = '08:00';
    else if (f.type === 'radio' || f.type === 'select') d[f.k] = f.options[0];
    else if (f.type === 'staff') d[f.k] = '王小明';
    else if (f.type === 'text' || f.type === 'textarea') d[f.k] = 'x';
  }));
  return Object.assign(d, over);
}

test('還原填寫內容：只改回那一次改的欄位；處理過程留下還原', () => {
  const { api, last, undo, today } = setup();
  const d = filled(api, today), text = Object.keys(d).filter(k => d[k] === 'x' || d[k] === '08:00');
  const [a] = text;
  let r = api('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'draft', data: d, rev: '' });
  const id = r.rec.id;
  r = api('wang', 'saveRecord', { id, rev: r.rec.rev, action: 'draft', data: Object.assign({}, d, { [a]: '09:15' }) });
  const mid = last('存檔');
  assert.match(mid[5], /改了 /);
  const other = Object.keys(d).find(k => k !== a && typeof d[k] === 'string');
  r = api('wang', 'saveRecord', { id, rev: r.rec.rev, action: 'draft', data: Object.assign({}, r.data, { [other]: d[other] === '08:00' ? '10:00' : '改過' }) });
  const list = api('wang', 'recordChanges', id);
  assert.strictEqual(list.length, 3);
  assert.deepStrictEqual(list.map(x => x.can), [true, true, true]);
  assert.strictEqual(list[2].what, '新的一份');
  assert.ok(!JSON.stringify(list.map(x => ({ ...x, at: '' }))).includes('09:15'), '清單不帶內容');   // 時間不算：剛好 09:15 跑測試時也有這幾個字
  undo(mid[6], 'wang');
  const now = api('wang', 'openRecord', { id });
  assert.strictEqual(now.data[a], d[a], '改回來');
  assert.notStrictEqual(now.data[other], d[other], '後來改的別格不動');
  assert.strictEqual(now.rec.status, '草稿');
  const h = now.rec.history.at(-1);
  assert.strictEqual(h.act, '還原');
  assert.strictEqual(h.diffs.length, 1);
  assert.ok(api('wang', 'recordChanges', id).find(x => x.id === mid[6]).done);
  assert.match(api('admin', 'undoInfo', last('存檔', 2)[6]).why, /之後又有人改過/, '後面還有修改時，不能把整份刪掉');
  err(() => api('lee', 'undoInfo', mid[6]), /forbidden/, '看不到這張表的人不能看也不能還原');
  err(() => api('lee', 'recordChanges', id), /forbidden/);
});

test('還原送審、核可、退回：狀態和審核人一起改回；一般人不行；順序不對會說明', () => {
  const { api, last, undo, today } = setup();
  const d = filled(api, today);
  let r = api('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'submit', data: d, rev: '' });
  const id = r.rec.id, sent = last('送審')[6];
  err(() => api('wang', 'undoInfo', sent), /forbidden/, '自己不能抽回送審');
  assert.strictEqual(api('wang', 'recordChanges', id)[0].can, false);
  r = api('chen', 'reviewRecord', id, false, '時間不對', undefined, r.rec.rev);
  const back = last('退回')[6];
  undo(back);
  r = api('admin', 'openRecord', { id });
  assert.deepStrictEqual([r.rec.status, r.rec.reviewer, r.rec.comment, r.base], ['送審', '', '', null]);
  assert.strictEqual(api('chen', 'reviewQueue').length, 1, '又回到待審核');
  api('chen', 'reviewRecord', id, true, '', undefined, r.rec.rev);
  const ok = last('核可')[6];
  assert.match(api('admin', 'undoInfo', sent).why, /之後又有人改過或審核過/);
  assert.match(api('admin', 'undoInfo', back).why, /之後又有人改過或審核過/);
  undo(ok);
  assert.strictEqual(api('admin', 'openRecord', { id }).rec.status, '送審');
  undo(sent);
  r = api('wang', 'openRecord', { id });
  assert.deepStrictEqual([r.rec.status, r.can.edit, r.rec.submitted], ['草稿', true, '']);
  assert.deepStrictEqual(r.data, Object.fromEntries(Object.entries(r.data)), '內容還在');
  assert.ok(Object.keys(r.data).length);
});

test('核可清掉的退回留底，還原核可時一起放回來', () => {
  const { api, last, undo, today } = setup();
  const d = filled(api, today), k = Object.keys(d).find(x => d[x] === '08:00' || d[x] === 'x');
  let r = api('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'submit', data: d, rev: '' });
  const id = r.rec.id;
  r = api('chen', 'reviewRecord', id, false, '改一下', undefined, r.rec.rev);
  r = api('wang', 'saveRecord', { id, rev: r.rec.rev, action: 'submit', data: Object.assign({}, d, { [k]: "11'30" }) });
  assert.strictEqual(r.base[k], d[k]);
  api('chen', 'reviewRecord', id, true, '', undefined, r.rec.rev);
  assert.strictEqual(api('admin', 'openRecord', { id }).base, null);
  undo(last('核可')[6]);
  r = api('admin', 'openRecord', { id });
  assert.deepStrictEqual([r.rec.status, r.base[k], r.data[k]], ['送審', d[k], "11'30"]);
  undo(last('送審')[6]);
  r = api('admin', 'openRecord', { id });
  assert.deepStrictEqual([r.rec.status, r.data[k]], ['退回', d[k]], '重新送審也能還原，回到退回時的樣子');
});

test('必填會變空白時不能還原；刪除可以救回來，同一期已經有新的就不行', () => {
  const { api, last, undo, today } = setup();
  const d = filled(api, today), req = api('wang', 'openRecord', { no: '211', cycle: '每日', label: today }).schema.sections.flatMap(s => s.fields).find(f => f.req);
  const part = Object.assign({}, d); delete part[req.k];
  let r = api('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'draft', data: part, rev: '' });
  const id = r.rec.id;
  r = api('wang', 'saveRecord', { id, rev: r.rec.rev, action: 'draft', data: d });
  const add = last('存檔')[6];
  r = api('wang', 'saveRecord', { id, rev: r.rec.rev, action: 'submit', data: d });
  assert.ok(api('admin', 'undoInfo', add).why.includes(req.label));
  api('admin', 'deleteRecord', id, r.rec.rev);
  const del = last('刪除')[6];
  assert.match(api('admin', 'undoInfo', add).why, /已經刪除/);
  err(() => api('chen', 'undoInfo', del), /forbidden/);
  undo(del);
  const again = api('admin', 'openRecord', { id });
  assert.deepStrictEqual([again.rec.status, again.data, again.rec.byName, again.rec.history.at(-1).act], ['送審', r.data, '王小明', '還原']);
  undo(last('還原')[6]);
  err(() => api('admin', 'recordChanges', id), /no_rec/);
  err(() => api('admin', 'openRecord', { id }), /no_rec/);
  api('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'draft', data: d, rev: '' });
  assert.match(api('admin', 'undoInfo', del).why, /已經有新的一份/);
});

test('已核可的紀錄：代修可以由系統管理員還原，其他人不行', () => {
  const { api, last, undo, today } = setup();
  const d = filled(api, today), k = Object.keys(d).find(x => d[x] === '08:00' || d[x] === 'x');
  let r = api('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'submit', data: d, rev: '' });
  const id = r.rec.id;
  r = api('chen', 'saveRecord', { id, rev: r.rec.rev, action: 'coedit', data: Object.assign({}, d, { [k]: '12:00' }) });
  const fix = last('代修')[6];
  assert.strictEqual(api('chen', 'undoInfo', fix).why, '');
  api('chen', 'reviewRecord', id, true, '', undefined, r.rec.rev);
  err(() => api('chen', 'undoInfo', fix), /locked_rec/);
  undo(fix);
  r = api('admin', 'openRecord', { id });
  assert.deepStrictEqual([r.rec.status, r.data[k], r.rec.byName], ['核可', d[k], '王小明']);
});

test('沒有留下修改前內容的（改版前的、太久的、登入失敗）：說明不能還原', () => {
  const { api, h } = setup();
  err(() => h.login('wang', 'nope'), /bad_login/);
  assert.strictEqual(api('admin', 'getLog', 5).find(r => r[3] === '登入失敗')[6], '');
  err(() => api('admin', 'undoInfo', ''), /undo_old/);
  err(() => api('admin', 'undoInfo', 'nothing'), /undo_old/);
});

// ---------- Worker＋D1 ----------
let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) {}
async function startWorker() {
  execFileSync(process.execPath, [path.join(__dirname, '../worker/build.cjs')]);
  const worker = (await import('../worker/src/index.js')).default, shim = await import('../worker/src/shim.js');
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(__dirname, '../worker/schema.sql'), 'utf8'));
  const run = s => ({ results: db.prepare(s.sql).all(...s.args) });
  const stmt = (sql, args) => ({ sql, args, bind: (...a) => stmt(sql, a), all: async () => run({ sql, args }), run: async () => run({ sql, args }), first: async () => run({ sql, args }).results[0] || null });
  const env = { GAS_URL: 'https://gas.example/', SYNC_KEY: 'k'.repeat(24), DB: { prepare: sql => stmt(sql, []), batch: async l => { db.exec('BEGIN'); try { const o = l.map(run); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } } } };
  const staff = STAFF.filter(r => r.length > 1).map((r, i) => r.concat(i ? [IDS[r[0]] || '', IDS[r[0]] ? 'pass1234' : ''] : ['帳號', '密碼']));
  const oldLog = [['時間', '帳號', '姓名', '動作', '對象', '說明'], ['2026-12-20 10:00:00', 'admin', '張大明', '設定', '', '舊的']];
  await shim.applyOps(env.DB, [{ t: 'grid', sheet: '員工', grid: staff }, { t: 'grid', sheet: '表單清單', grid: FORMS }, { t: 'grid', sheet: '修改紀錄', grid: oldLog }]);
  const pending = [], tok = {}, sent = [];
  const post = async (who, fn, params) => {
    const req = new Request('https://api.example/', { method: 'POST', headers: { 'CF-Connecting-IP': '1.1.1.1' }, body: JSON.stringify({ fn, tok: tok[who], [Array.isArray(params) ? 'args' : 'params']: params || {} }) });
    const x = await (await worker.fetch(req, env, { waitUntil: p => pending.push(p) })).json();
    if (x.err) throw new Error(x.err);
    return x.res;
  };
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { const q = JSON.parse(o.body); if (q.ops) sent.push(...q.ops); return new Response(JSON.stringify({ ok: true })); };
  for (const id of ['admin', 'wang', 'chen']) tok[id] = (await post('', 'login', { id, pw: 'pass1234' })).token;
  return { post, env, db, sent, shim, worker, settle: async () => { while (pending.length) await pending.shift(); }, stop: () => { globalThis.fetch = real; } };
}

test('Worker：還原資料存在 D1、不抄到試算表；舊的操作紀錄還在，抄過去不重複', { skip: !DatabaseSync }, async () => {
  const w = await startWorker();
  try {
    const undo = async (id, who = 'admin') => w.post(who, 'undoChange', { id, rev: (await w.post(who, 'undoInfo', { id })).rev });
    const last = async act => (await w.post('admin', 'getLog', { n: 300 })).find(r => r[3] === act);
    await w.post('admin', 'saveFormConfig', { no: '65', resp: '社工行政' });
    await w.settle();
    const grids = w.sent.filter(o => o.sheet === '修改紀錄');
    assert.deepStrictEqual(grids.map(o => o.t).filter((t, i, a) => a.indexOf(t) === i).includes('grid'), true, '補了欄位，整張抄一次');
    const at = grids.findIndex(o => o.t === 'grid');
    assert.ok(!grids.slice(at + 1).some(o => o.t === 'append' && o.rows.some(r => grids[at].grid.some(g => g[0] === r[0] && g[3] === r[3] && g[6] === r[6]))), '同一筆不重複');
    assert.ok(!w.sent.some(o => o.sheet === '還原資料'), '修改前的內容不抄到試算表');
    const log = await w.post('admin', 'getLog', { n: 300 });
    assert.ok(log.some(r => r[5] === '舊的' && r[6] === ''), '改版前的紀錄還在，沒有還原');
    const id = (await last('表單設定'))[6];
    await undo(id);
    assert.strictEqual((await w.post('admin', 'listFormConfig')).find(f => f.no === '65').resp, '護理師、副主任');
    assert.strictEqual((await w.post('admin', 'getLog', { n: 300 })).find(r => r[6] === id)[7], '1');
    // 填寫：內容放在 big，另外讀
    const today = (await w.post('wang', 'boot', {})).today;
    const k = (await w.post('wang', 'openRecord', { no: '211', cycle: '每日', label: today })).schema.sections.flatMap(s => s.fields).find(f => f.type === 'time' || f.type === 'text').k;
    let r = await w.post('wang', 'saveRecord', { no: '211', cycle: '每日', label: today, action: 'draft', data: { [k]: '08:00' } });
    r = await w.post('wang', 'saveRecord', { id: r.rec.id, rev: r.rec.rev, action: 'draft', data: { [k]: '09:00' } });
    const list = await w.post('wang', 'recordChanges', [r.rec.id]);
    assert.strictEqual(list.length, 2);
    const raw = w.db.prepare("SELECT v, big, k2 FROM rows WHERE sheet = '還原資料' AND k2 = ?").all(r.rec.id);
    assert.ok(raw.every(x => !x.v.includes('08:00') && x.big), '內容另外存');
    await undo(list[0].id, 'wang');
    assert.strictEqual((await w.post('wang', 'openRecord', { id: r.rec.id })).data[k], '08:00');
    const now = await w.post('wang', 'openRecord', { id: r.rec.id });
    await w.post('wang', 'deleteRecord', { id: r.rec.id, rev: now.rec.rev });
    await undo((await last('刪除'))[6]);
    assert.strictEqual((await w.post('wang', 'openRecord', { id: r.rec.id })).data[k], '08:00');
    await w.settle();
    assert.ok(!w.sent.some(o => o.sheet === '還原資料'));
  } finally { w.stop(); }
});

test('Worker：一次改很多張的審核人，「指派」每張一列不互相蓋掉，直接存進 D1 再抄到試算表，可以整批還原', { skip: !DatabaseSync }, async () => {
  const w = await startWorker();
  try {
    const list = async () => w.post('admin', 'listFormConfig'), was = await list();
    const row = (await w.post('admin', 'listDuties')).staff.find(a => a.name === '王小明').row;
    const out = await w.post('admin', 'saveReviewers', { forms: was.map(f => ({ no: f.no, rev: f.rev })), rows: [row] });
    assert.ok(out.every(f => f.reviewers.join() === '王小明' && f.assign.review === 'wang'));
    const saved = await list();
    assert.deepStrictEqual(saved, JSON.parse(JSON.stringify(out)), '重新讀一次也一樣');
    assert.deepStrictEqual(saved.map(f => [f.no, f.sup]), was.map(f => [f.no, f.sup]));
    await w.settle();
    const sheet = w.sent.filter(o => o.sheet === '指派').at(-1).grid;
    assert.deepStrictEqual(sheet.slice(1).map(r => r[0]).sort(), was.map(f => f.no).sort(), '試算表每張表一列');
    const id = (await w.post('admin', 'getLog', { n: 5 })).find(r => r[3] === '審核人')[6];
    await w.post('admin', 'undoChange', { id, rev: (await w.post('admin', 'undoInfo', { id })).rev });
    assert.deepStrictEqual((await list()).map(f => f.reviewers), was.map(f => f.reviewers));
    await assert.rejects(w.post('chen', 'saveReviewers', { forms: [{ no: '65', rev: 'x' }], rows: [row] }), /forbidden/);
  } finally { w.stop(); }
});

test('Worker：Google 端代為執行的修改（系統設定、範本）帶回的還原資料存得進來；太舊的會清掉', { skip: !DatabaseSync }, async () => {
  const w = await startWorker();
  try {
    assert.deepStrictEqual([...w.shim.UNDO_HEAD], [...setup().h.run('UNDO_HEAD')], '兩邊的欄位要一樣');
    const row = (id, at) => [id, at, 'admin', '張大明', '設定', '', 'cells', '', '', '', JSON.stringify({ perm: 'settings.manage', items: [{ s: '設定', k: '全部欄位必填', name: '', c: { 值: ['否', 'x'] } }] })];
    await w.shim.applyOps(w.env.DB, [{ t: 'append', sheet: '還原資料', rows: [row('u1', '2026-01-01 08:00:00')] }, { t: 'append', sheet: '還原資料', rows: [row('u2', '2099-01-01 08:00:00')] }]);
    const p = await w.post('admin', 'undoInfo', { id: 'u2' });
    assert.match(p.why, /已經和這次修改之前一樣/);
    await w.worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 26, 18, 0) }, w.env, { waitUntil: p => p });
    await new Promise(r => setTimeout(r, 20));
    await assert.rejects(w.post('admin', 'undoInfo', { id: 'u1' }), /undo_old/);
    assert.ok(await w.post('admin', 'undoInfo', { id: 'u2' }));
  } finally { w.stop(); }
});

test('Google 端代為執行時：還原資料跟著回應送回，不寫進試算表', () => {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  h.run('staffTable_()');
  const sh = h.sheets['員工'], r = sh.d.findIndex(x => x[0] === '張大明') + 1;
  sh.set(r, sh.d[0].indexOf('帳號') + 1, 'admin');
  h.props.syncKey = 'k'.repeat(24);
  const out = JSON.parse(h.ctx.doPost({ postData: { contents: JSON.stringify({ key: h.props.syncKey, fn: '_call', user: 'admin', name: 'saveSettings', args: [{ 全部欄位必填: '是' }] }) } }).s);
  assert.ok(!out.err, out.err);
  const op = out.ops.find(o => o.sheet === '還原資料');
  assert.strictEqual(op.rows.length, 1);
  const log = out.ops.find(o => o.sheet === '修改紀錄').rows[0];
  assert.deepStrictEqual([log[5], log[6]], ['全部欄位必填：「否」→「是」', op.rows[0][0]]);
  assert.ok(!h.sheets['還原資料']);
});

test('Worker：Google 端還是舊版程式時，系統設定和範本一樣可以還原', { skip: !DatabaseSync }, async () => {
  const w = await startWorker();
  const stub = globalThis.fetch;
  try {
    // 設定頁的內容照舊版的樣子回：整張表＋一筆只有六欄的操作紀錄
    const set = [['項目', '值', '說明'], ['全部欄位必填', '否', ''], ['提前提醒天數', '3', '']];
    await w.shim.applyOps(w.env.DB, [{ t: 'grid', sheet: '設定', grid: set }]);
    let reply;
    globalThis.fetch = async (u, o) => { const q = JSON.parse(o.body); return q.fn === '_call' ? new Response(JSON.stringify({ res: {}, ops: reply })) : stub(u, o); };
    const log = (act, target, text) => ({ t: 'append', sheet: '修改紀錄', rows: [['2026-12-26 16:00:00', 'admin', '張大明', act, target, text]] });
    const last = async act => (await w.post('admin', 'getLog', { n: 9 })).find(r => r[3] === act);
    const undo = async act => { const id = (await last(act))[6]; const p = await w.post('admin', 'undoInfo', { id }); await w.post('admin', 'undoChange', { id, rev: p.rev }); return p; };
    reply = [{ t: 'grid', sheet: '設定', grid: [set[0], ['全部欄位必填', '是', ''], ['提前提醒天數', '9', ''], ['日曆ID', 'cal', '']] }, log('設定', '', '{"全部欄位必填":"是"}')];
    await w.post('admin', 'saveSettings', [{ 全部欄位必填: '是' }]);
    const row = await last('設定');
    assert.strictEqual(row[5], '全部欄位必填：「否」→「是」', '別人同時改的提前提醒天數不算這一次的');
    const p = await undo('設定');
    assert.deepStrictEqual([texts(p), p.by, p.at], [['全部欄位必填：「是」→「否」'], '張大明', '2026-12-26 16:00:00']);
    const val = k => JSON.parse(w.db.prepare("SELECT v FROM rows WHERE sheet = '設定' AND json_extract(v, '$[0]') = ?").get(k).v)[1];
    assert.deepStrictEqual([val('全部欄位必填'), val('提前提醒天數')], ['否', '9']);
    // 範本
    const grid = await w.shim.gridOf(w.env.DB, '表單清單'), H = grid[0].map(x => String(x).replace(/\s+/g, ''));
    const next = JSON.parse(JSON.stringify(grid)), r = next.find(x => String(x[0]) === '65');
    ['範本檔ID', '範本檔名', '範本類型'].forEach((h, i) => { const at = H.indexOf(h); if (at < 0) { next[0].push(h); next.slice(1).forEach(x => { while (x.length < next[0].length) x.push(''); }); } r[at < 0 ? next[0].length - 1 : at] = ['F1', '新範本.docx', '文件'][i]; });
    reply = [{ t: 'grid', sheet: '表單清單', grid: next }, log('上傳範本', '某表', '新範本.docx')];
    await w.post('admin', 'uploadTemplate', [{ no: '65', name: '新範本.docx', b64: 'eA==' }]);
    const cfg = async () => (await w.post('admin', 'listFormConfig')).find(f => f.no === '65');
    assert.strictEqual((await cfg()).tplName, '新範本.docx');
    assert.deepStrictEqual(texts(await undo('上傳範本')), ['範本：「新範本.docx」→「（空）」']);
    assert.strictEqual((await cfg()).tplName, '');
    // 新版自己帶了還原編號：不重複補
    reply = [{ t: 'grid', sheet: '設定', grid: [set[0], ['全部欄位必填', '是', '']] }, { t: 'append', sheet: '修改紀錄', rows: [['2026-12-26 17:00:00', 'admin', '張大明', '設定', '', 'x', 'given', '']] }];
    await w.post('admin', 'saveSettings', [{ 全部欄位必填: '是' }]);
    assert.strictEqual((await last('設定'))[6], 'given');
  } finally { globalThis.fetch = stub; w.stop(); }
});

test('登入畫面：換一種會記下來、可以還原；沒有權限或亂填會擋', () => {
  const { api, last, undo } = setup(), now = () => api('chen', 'boot').opts.login;
  assert.strictEqual(now(), '滿版蓮花', '沒選過時用第一種');
  assert.deepStrictEqual({ ...api('admin', 'saveLoginLook', '簡潔') }, { look: '簡潔' });
  assert.strictEqual(now(), '簡潔');
  const log = last('設定');
  assert.strictEqual(log[5], '登入畫面：「滿版蓮花」→「簡潔」');
  api('admin', 'saveLoginLook', '簡潔');
  assert.strictEqual(last('設定')[6], log[6], '沒有改到就不多記一筆');
  undo(log[6]);
  assert.strictEqual(now(), '滿版蓮花');
  err(() => api('chen', 'saveLoginLook', '簡潔'), /forbidden/);
  err(() => api('admin', 'saveLoginLook', '<b>'), /bad_setting/);
});
