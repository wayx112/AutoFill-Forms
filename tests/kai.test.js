// 資料在凱琳系統的表單：列得出來、打開是連結、做完回來按確認就完成，不用審核。
const test = require('node:test');
const assert = require('node:assert');
const { load, FORMS, STAFF } = require('./harness');

const URL_ = 'https://sfb-ms.caringcm.com.tw/MEDICAL/MEASURE_LSTS';
const HEAD = FORMS[0].concat(['凱琳對應功能', '凱琳連結']);
const ROWS = [
  ['65', '每日', '', 'B2', '生命徵象表', '護理師、副主任', '主任', 'ⅴ', '', '生理數值登錄／總表', URL_],
  ['33', '發生時', '', 'A6', '異常事件通報單', '護理師', '主任', 'ⅴ', '', '意外事件通報', URL_ + '?x'],
  ['63', '每月', '', '', '某月報', '護理師', '主任', 'ⅴ', '', '月報', 'javascript:alert(1)'],
  ['211', '每日', '', 'C9', '日常火源自行檢查表', '護理師', '主任', '', '', '', URL_]
];
function setup({ show = '是', remind = '是', from = '-5' } = {}) {
  const h = load({ '表單清單': [HEAD, ...ROWS], '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const head = sh.d[0], col = n => head.indexOf(n) + 1, row = name => sh.d.findIndex(r => r[0] === name) + 1;
  [['張大明', 'admin'], ['陳小美', 'chen'], ['王小明', 'wang'], ['李小華', 'lee']].forEach(([n, id]) => {
    sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234');
  });
  h.run(`saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40))); saveSetting_('表單頁顯示凱琳表單', '${show}'); saveSetting_('凱琳表單也提醒', '${remind}');`);
  h.ctx.KAI_FROM = h.run(`ymd_(addDays_(new Date(), ${from}))`);
  return Object.assign(h, { tok: id => h.login(id, 'pass1234').token, today: h.run('today_()') });
}
const DONE = { done: ['已完成'] };

test('設定關著時和以前一樣：看不到、不能按確認', () => {
  const h = setup({ show: '否' }), lee = h.tok('lee');
  assert.deepStrictEqual(h.api(lee, 'listForms').map(f => f.no), ['211']);
  assert.ok(!h.api(lee, 'myTodo').overdue.some(c => c.no === '65'));
  assert.throws(() => h.api(lee, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'submit' }), /forbidden/);
});

test('列得出來，帶著凱琳的連結；本系統填的表不帶', () => {
  const h = setup(), lee = h.tok('lee'), by = Object.fromEntries(h.api(lee, 'listForms').map(f => [f.no, f]));
  assert.deepStrictEqual(by['65'].kai, { url: URL_, fn: '生理數值登錄／總表' });
  assert.strictEqual(by['65'].ready, true);
  assert.strictEqual(by['211'].kai, null, '沒有標 ⅴ 的還是在這裡填');
  assert.strictEqual(by['63'].kai, null, '不是網址的不當成連結');
  assert.strictEqual(by['63'].ready, false);
  assert.ok(h.api(lee, 'boot').aliases['65'], '網址代號');
  assert.deepStrictEqual(h.api(lee, 'openForm', '65').form.kai.url, URL_);
});

test('按確認就完成：不進審核、待辦拿掉、總覽算完成；按錯可以自己取消', () => {
  const h = setup(), lee = h.tok('lee'), chen = h.tok('chen');
  assert.ok(h.api(lee, 'myTodo').today.some(c => c.no === '65' && c.kai));
  const open = h.api(lee, 'openRecord', { no: '65', cycle: '每日', label: h.today });
  assert.strictEqual(open.form.kai.url, URL_);
  const done = h.api(lee, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'submit', rev: open.rec.rev });
  assert.strictEqual(done.rec.status, '確認');
  assert.strictEqual(done.rec.byName, '李小華');
  assert.strictEqual(done.rec.history[0].act, '確認');
  assert.strictEqual(done.can.del, true);
  assert.strictEqual(done.can.review, false);
  assert.ok(!h.api(lee, 'myTodo').today.some(c => c.no === '65'));
  assert.deepStrictEqual(h.api(chen, 'reviewQueue'), []);
  assert.deepStrictEqual(h.api(chen, 'reviewHistory'), []);
  const row = h.api(chen, 'overview').rows.find(r => r.no === '65');
  assert.strictEqual(row.cur[0].status, '確認');
  assert.throws(() => h.api(chen, 'reviewRecord', done.rec.id, true, '', [], done.rec.rev), /forbidden/);
  // 另一個人也剛好打開同一期：不會變成兩份
  assert.throws(() => h.api(h.tok('wang'), 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'submit', rev: '' }), /conflict/);
  h.api(lee, 'deleteRecord', done.rec.id, done.rec.rev);
  assert.ok(h.api(lee, 'myTodo').today.some(c => c.no === '65'), '取消後回到待辦');
});

test('沒有草稿；關閉審核時狀態也還是確認', () => {
  const h = setup(), lee = h.tok('lee');
  assert.throws(() => h.api(lee, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'draft' }), /bad_request/);
  assert.throws(() => h.api(lee, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: {}, action: 'submit' }), /missing/);
  h.run("saveSetting_('關閉審核', '是')");
  const r = h.api(lee, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'submit', rev: '' });
  assert.strictEqual(r.rec.status, '確認');
  assert.strictEqual(r.rec.reviewed, '');
});

test('發生時才做的：每按一次是新的一筆', () => {
  const h = setup(), lee = h.tok('lee');
  for (let i = 0; i < 2; i++) h.api(lee, 'saveRecord', { no: '33', data: DONE, action: 'submit', rev: '' });
  const x = h.api(lee, 'openForm', '33');
  assert.strictEqual(x.records.length, 2);
  assert.strictEqual(x.records[0].label, h.today);
});

test('開始日以前的不催；凱琳的表不提醒時，待辦不列、表單中心還是有', () => {
  const h = setup(), lee = h.tok('lee');
  assert.strictEqual(h.api(lee, 'myTodo').overdue.find(c => c.no === '65').group.length, 5);
  assert.strictEqual(h.api(lee, 'openForm', '65').periods.filter(p => p.late).length, 5);
  assert.strictEqual(h.api(h.tok('chen'), 'overview').rows.find(r => r.no === '65').late, 5);
  const later = setup({ from: '3' }), t2 = later.tok('lee');
  assert.ok(!Object.values(later.api(t2, 'myTodo')).flat().some(c => c && c.no === '65'));
  assert.strictEqual(later.api(t2, 'openForm', '65').periods[0].label, later.today, '這一期還是開得到');
  const off = setup({ remind: '否' }), t3 = off.tok('lee'), todo = off.api(t3, 'myTodo');
  assert.ok(!Object.values(todo).flat().some(c => c && (c.no === '65' || c.no === '33')));
  assert.ok(off.api(t3, 'listForms').some(f => f.no === '65'));
});

test('管理：算沒有填寫頁；自己做了填寫頁之後就在這裡填', () => {
  const h = setup(), admin = h.tok('admin');
  const f = () => h.api(admin, 'listFormConfig').find(x => x.no === '65');
  assert.deepStrictEqual([f().kai, f().hasSchema, f().ready], [true, false, true]);
  assert.throws(() => h.api(admin, 'getFieldRules', '65'), /no_schema/);
  const s = h.api(admin, 'getFormSchema', '65');
  assert.notStrictEqual(s.schema.sections[0].title, '完成確認');
  h.api(admin, 'saveFormSchema', { no: '65', rev: s.rev, schema: s.schema });
  assert.deepStrictEqual([f().kai, f().hasSchema], [false, true]);
});

test('操作紀錄的還原：確認整筆拿掉', () => {
  const h = setup(), lee = h.tok('lee'), admin = h.tok('admin');
  const r = h.api(lee, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'submit', rev: '' });
  const u = h.api(admin, 'recordChanges', r.rec.id)[0], info = h.api(admin, 'undoInfo', u.id);
  h.api(admin, 'undoChange', { id: u.id, rev: info.rev });
  assert.strictEqual(h.api(lee, 'openRecord', { no: '65', cycle: '每日', label: h.today }).rec.id, '');
});

test('院區分開：每個院區各自確認，總部的人確認時要先說是哪個院區的', () => {
  const h = setup(), sh = h.sheets['員工'], head = sh.d[0];
  const set = (name, c, v) => { sh.set(sh.d.findIndex(r => r[0] === name) + 1, head.indexOf(c) + 1, v); h.run('bumpCache_()'); };
  h.run("saveSetting_('院區清單', '民雄、大林')"); h.run("saveSetting_('啟用日期（大林）', ymd_(addDays_(new Date(), -3)))");
  set('王小明', '院區', '總部');
  const lee = h.tok('lee'), wang = h.tok('wang'), done = tok => h.api(tok, 'openForm', '65', '民雄').periods[0].status;
  h.api(lee, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'submit' });
  assert.strictEqual(done(wang), '確認');
  assert.deepStrictEqual(h.api(wang, 'openForm', '65').places.map(p => [p.campus, p.cur.status]), [['民雄', '確認'], ['大林', '']]);
  assert.deepStrictEqual(h.api(wang, 'myTodo').today.filter(c => c.no === '65').map(c => c.campus), ['大林'], '民雄確認過了，只剩大林');
  assert.throws(() => h.api(wang, 'saveRecord', { no: '65', cycle: '每日', label: h.today, data: DONE, action: 'submit' }), /need_campus/);
  h.api(wang, 'saveRecord', { no: '65', campus: '大林', cycle: '每日', label: h.today, data: DONE, action: 'submit' });
  assert.ok(!h.api(wang, 'myTodo').today.some(c => c.no === '65'));
});
