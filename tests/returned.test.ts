// 被退回的表單：標位置、退回時內容、誰要改、留言、我的紀錄。
// 執行：TZ=Asia/Taipei node --test tests/*.test.ts
import test from 'node:test';
import assert from 'node:assert';
import { load, FORMS, STAFF } from './harness.ts';

const PEOPLE = [['張大明', 'admin'], ['林大同', 'boss'], ['陳小美', 'chen'], ['王小明', 'wang'], ['李小華', 'lee']];
const SCHEMA = { summary: ['time'], sections: [{ title: '檢查', fields: [
  { k: 'time', label: '檢查時間', type: 'time', req: true },
  { k: 'note', label: '經過', type: 'textarea' }, { k: 'pic', label: '照片', type: 'files' }, { k: 'many', label: '處置', type: 'checks', options: ['甲', '乙'] },
  { k: 'chk', label: '環境', type: 'checklist', options: ['合格', '不合格'], items: [{ k: 'a-1', label: '地面' }, { k: 'b', g: '浴室', label: '扶手' }, { k: 'c', g: '浴室', label: '止滑墊' }] },
  { k: 'room', label: '房間', type: 'table', rows: ['橘子房', '蘋果房'], cols: [{ k: 'memo', label: '備註', type: 'text' }] },
  { k: 'fix', label: '改善追蹤', type: 'table', add: true, cols: [{ k: 'what', label: '事項', type: 'text' }] }
] }] };
const FULL = { time: '08:00', chk: { 'a-1': { v: '合格' } }, room: { 0: { memo: '' } }, fix: [{ what: '甲' }, { what: '乙' }] };

function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1, row = n => sh.d.findIndex(r => r[0] === n) + 1;
  PEOPLE.forEach(([n, id]) => { sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234'); });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  h.run('forms_()');
  const fs = h.sheets['表單清單'], fc = n => fs.d[0].findIndex(x => String(x).replace(/\s/g, '') === n) + 1;
  fs.set(fs.d.findIndex(r => String(r[0]) === '211') + 1, fc('欄位設定'), JSON.stringify(SCHEMA));
  const post = q => { h.run('MEMO_ = {}; SESSION_ = null; CACHE_ON_ = false;'); return JSON.parse(h.ctx.doPost({ postData: { contents: JSON.stringify(q) } }).s); };
  const tok: Record<string, string> = {};
  PEOPLE.forEach(([, id]) => { tok[id] = post({ fn: 'login', params: { id, pw: 'pass1234' } }).res.token; });
  const call = (who, fn, params) => post({ fn, tok: tok[who], params });
  const ok = (who, fn, params) => { const r = call(who, fn, params); assert.ok(!r.err, fn + '：' + r.err); return r.res; };
  const label = ok('wang', 'boot', {}).today;
  const send = (data, more?) => ok('wang', 'saveRecord', { no: '211', cycle: '每日', label, action: 'submit', data, ...more });
  return { h, sh, col, row, call, ok, send, label, post, tok };
}
const last = x => x.rec.history[x.rec.history.length - 1];

test('退回：標位置、位置要真的存在、只有標記也能退', () => {
  const s = setup(), sent = s.send(FULL), id = sent.rec.id;
  const ids = sent.data.fix.map(r => r._id);
  assert.ok(ids[0] && ids[1] && ids[0] !== ids[1], '可增減列的表格有列代號');
  assert.ok(!('_id' in sent.data.room[0]), '固定列不用');
  const back = marks => s.call('chen', 'reviewRecord', { id, ok: false, comment: '', marks });
  assert.strictEqual(back([]).code, 'need_comment');
  assert.strictEqual(back([{ k: 'time', text: ' ' }]).code, 'need_comment');
  for (const m of [{ k: 'nope' }, { k: 'chk', item: 'zz' }, { k: 'room', row: 5 }, { k: 'fix', row: 'rnope' }, { k: 'time', row: 0 }, null])
    assert.strictEqual(back([m && { ...m, text: 'x' }]).code, 'bad_request', JSON.stringify(m));
  assert.strictEqual(back('x').code, 'bad_request');
  const marks = [{ k: 'fix', row: ids[1], text: '寫清楚' }, { k: 'chk', item: 'a-1', text: 'a' }, { k: 'chk', item: 'c', text: 'c' }, { k: 'room', row: 0, col: 'memo', text: 'r' }, { k: 'time', text: 't' }];
  const r = back(marks).res;
  assert.strictEqual(r.rec.status, '退回');
  assert.deepStrictEqual(last(r).marks.map(m => m.label), ['改善追蹤第 2 筆', '地面', '浴室：止滑墊', '橘子房', '檢查時間']);
  assert.deepStrictEqual(last(r).marks.map(({ label, ...m }) => m), marks);
  assert.strictEqual(r.rec.comment, '改善追蹤第 2 筆：寫清楚（共 5 處）');
  const card = s.ok('wang', 'myTodo', {}).back[0];
  assert.deepStrictEqual([card.id, card.reviewer, card.comment, card.markCount, card.firstMark], [id, '陳小美', '', 5, { label: '改善追蹤第 2 筆', text: '寫清楚' }]);
  assert.ok(card.pa && card.due);
});

test('舊的位置參數也能帶標記；沒有 _id 的舊紀錄在退回時補上', () => {
  const s = setup(), sent = s.send(FULL), id = sent.rec.id;
  const rs = s.h.sheets['填寫紀錄'], c = rs.d[0].indexOf('內容') + 1;
  rs.set(2, c, JSON.stringify(FULL));                                   // 改版前存的：列沒有 _id
  const r = s.post({ fn: 'reviewRecord', tok: s.tok.chen, args: [id, false, '看標記', [{ k: 'fix', row: '1', text: '寫清楚' }]] }).res;
  assert.ok(r.data.fix[1]._id);
  assert.strictEqual(last(r).marks[0].row, r.data.fix[1]._id);
  assert.deepStrictEqual(r.base, r.data);
});

test('退回時內容：存草稿仍是退回，重送後還在，核可清掉；歷程寫到列和欄', () => {
  const s = setup(), sent = s.send(FULL), id = sent.rec.id, d = sent.data;
  assert.strictEqual(sent.base, null);
  s.ok('chen', 'reviewRecord', { id, ok: false, comment: '補備註' });
  const v1 = { ...d, room: { 0: { memo: '已交護理站保管' } } };
  const draft = s.ok('wang', 'saveRecord', { id, action: 'draft', data: v1 });
  assert.deepStrictEqual([draft.rec.status, draft.base.room[0].memo, draft.data.room[0].memo], ['退回', '', '已交護理站保管']);
  assert.strictEqual(s.ok('wang', 'myTodo', {}).back.length, 1, '存草稿後首頁還是列在被退回');
  const again = s.send({ ...v1, fix: [{ ...d.fix[1], what: '乙二' }, { what: '丙' }] }, { id });
  assert.strictEqual(again.rec.status, '送審');
  assert.strictEqual(again.base.fix.length, 2);
  assert.deepStrictEqual(last(again).diffs, ['橘子房，備註：「（空）」→「已交護理站保管」', '改善追蹤第 1 筆，事項：「乙」→「乙二」', '改善追蹤第 2 筆，事項：「（空）」→「丙」', '改善追蹤第 1 筆：「有這一筆」→「刪掉了」']);
  assert.strictEqual(s.ok('wang', 'myTodo', {}).back.length, 0);
  const twice = s.ok('chen', 'reviewRecord', { id, ok: false, comment: '再補' });
  assert.strictEqual(twice.base.fix[0].what, '乙二', '再退回就換成這次的內容');
  s.send(twice.data, { id });
  const done = s.ok('chen', 'reviewRecord', { id, ok: true });
  assert.deepStrictEqual([done.rec.status, done.base], ['核可', null]);
});

test('被退回的只列給原本填的人；他停用時換成其他負責人，都沒有就是退回的人', () => {
  const s = setup(), sent = s.send(FULL), id = sent.rec.id;
  s.ok('chen', 'reviewRecord', { id, ok: false, comment: '補' });
  const who = () => PEOPLE.map(p => p[1]).filter(u => { const t = s.call(u, 'myTodo', {}); return t.res && t.res.back.some(c => c.id === id); });
  const others = () => PEOPLE.map(p => p[1]).filter(u => { const t = s.call(u, 'myTodo', {}).res; return t && ['overdue', 'today', 'soon', 'later'].some(k => t[k].some(c => c.id === id)); });
  assert.deepStrictEqual([who(), others()], [['wang'], []]);
  const assign = names => s.h.run(`(function () { var t = table_(ASSIGN_SHEET, ASSIGN_HEAD), row = rows_(t).filter(function (r) { return String(r['表單序號']) === '211'; })[0]; var at = row ? row._row : t.sh.getLastRow() + 1; t.sh.getRange(at, t.col['表單序號']).setValue('211'); t.sh.getRange(at, t.col['填寫人']).setValue('${names}'); bumpCache_(); })()`);
  assign('王小明、李小華');
  assert.deepStrictEqual(who(), ['wang']);
  s.sh.set(s.row('王小明'), s.col('在職'), '否'); s.h.run('bumpCache_()');   // 直接改試算表時，onEdit 會讓快取失效
  assert.deepStrictEqual(who(), ['lee']);
  assign('王小明');
  assert.deepStrictEqual(who(), ['chen']);
  assign('王小明、吳小玲');                       // 有職位但沒有帳號的人登入不了，不能只列給他
  assert.deepStrictEqual(who(), ['chen']);
  assign('王小明');
  // 換人處理時，通知信也要換人；停用的帳號不能再收到內容
  const to = () => s.h.run("(function () { MEMO_ = {}; var got = [], old = mail_, r = recOf_('" + id + "'); useMail_ = function () { return true; }; mail_ = function (a) { got.push(a); }; staff_().forEach(function (a) { a.email = a.id + '@x'; }); try { notifyReturned_(formOf_('211'), r); } finally { mail_ = old; } return got.join(); })()");
  assert.strictEqual(to(), '', '退回的人自己不用收');
  assign('李小華');
  assert.strictEqual(to(), 'lee@x');
  s.sh.set(s.row('王小明'), s.col('在職'), '是'); s.h.run('bumpCache_()');
  assign('王小明、李小華');
  assert.strictEqual(to(), 'wang@x');
  // 表單停用：誰的首頁都不列
  const fsh = s.h.sheets['表單清單'], fc = fsh.d[0].findIndex(x => String(x).replace(/\s/g, '') === '啟用填寫') + 1;
  fsh.set(fsh.d.findIndex(r => String(r[0]) === '211') + 1, fc, '否'); s.h.run('bumpCache_()');
  assert.deepStrictEqual(who(), []);
});

test('留言：填寫人在送審、退回時可以，核可後和草稿不行；看不到表單的人不行', () => {
  const s = setup(), id = s.ok('wang', 'saveRecord', { no: '211', cycle: '每日', label: s.label, action: 'draft', data: FULL }).rec.id;
  const say = who => s.call(who, 'reviewRecord', { id, ok: 'comment', comment: '說明' });
  assert.strictEqual(say('wang').code, 'forbidden');
  s.send(FULL, { id });
  const r = say('wang').res;
  assert.deepStrictEqual([last(r).act, last(r).by, r.can.comment], ['留言', '王小明', true]);
  s.ok('chen', 'reviewRecord', { id, ok: false, comment: '補' });
  assert.ok(say('wang').res); assert.ok(say('chen').res);
  assert.strictEqual(say('lee').code, 'forbidden');
  s.send(FULL, { id }); s.ok('chen', 'reviewRecord', { id, ok: true });
  assert.strictEqual(say('wang').code, 'forbidden');
  assert.strictEqual(s.ok('wang', 'openRecord', { id }).can.comment, false);
});

test('歷程的差異：長文字看得到改的地方、附件寫檔名、項目帶組名、空的換空的不算', () => {
  const s = setup(), long = '一'.repeat(77), pic = u => [{ name: 'image.jpg', id: u, url: 'https://drive.google.com/file/d/' + u + '/view' }];
  const sent = s.send({ ...FULL, note: long, pic: pic('F1'), chk: { c: { v: '合格' } } }), id = sent.rec.id;
  s.ok('chen', 'reviewRecord', { id, ok: false, comment: '補' });
  const r = s.send({ ...sent.data, note: long + '，結果正常。', pic: pic('F2'), many: [], chk: { c: { v: '不合格', note: '鬆了' }, b: { v: '', note: '' } } }, { id });
  const tail = '一'.repeat(10);
  assert.deepStrictEqual(last(r).diffs, ['經過：「…' + tail + '」→「…' + tail + '，結果正常。」', '照片：「image.jpg」→「image.jpg（換過）」', '浴室：止滑墊：「合格」→「不合格／鬆了」']);
});

test('留言再多也不會把退回和標記擠掉；內容讀不出來時不能退回；單引號不會不見', () => {
  const s = setup(), sent = s.send({ ...FULL, note: "a'b\\'c" }), id = sent.rec.id;
  assert.strictEqual(sent.data.note, "a'b\\'c");
  s.ok('chen', 'reviewRecord', { id, ok: false, comment: '', marks: [{ k: 'time', text: 'x\u0001'.repeat(100) }] });
  for (let i = 0; i < 52; i++) s.ok('wang', 'reviewRecord', { id, ok: 'comment', comment: '第 ' + i });
  const h = s.ok('wang', 'openRecord', { id }).rec.history;
  assert.strictEqual(h.length, 50);
  assert.deepStrictEqual([h[0].act, h[1].act, h[1].marks.length, h[49].msg], ['送審', '退回', 1, '第 51']);
  assert.ok(!/\u0001/.test(h[1].marks[0].text));
  s.send(FULL, { id });
  const rs = s.h.sheets['填寫紀錄'], c = rs.d[0].indexOf('內容') + 1, bad = '{"time":"08:00","memo":"i';
  rs.set(2, c, bad); s.h.run('bumpCache_()');
  assert.strictEqual(s.call('chen', 'reviewRecord', { id, ok: false, comment: '補' }).code, 'broken_rec');
  assert.strictEqual(rs.get(2, c), bad);
});

test('抄到試算表：表單紀錄表剛好 26 欄時，新欄位要先加寬', () => {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  h.run("table_(REC_SHEET, REC_HEAD.slice(0, 26))");
  const sh = h.sheets['填寫紀錄'];
  assert.deepStrictEqual([sh.d[0].length, sh.maxCols], [26, 26]);
  h.run("applyOps_([{ t: 'rows', sheet: REC_SHEET, head: REC_HEAD, put: [], del: [] }])");
  assert.strictEqual(sh.d[0][29], '退回時內容4');
});

test('可增減列的 _id：前端自己先給的會照用，連續存檔不會變成刪掉又新增；重複或格式不對的才換掉', () => {
  const s = setup(), sent = s.send(FULL), id = sent.rec.id, [x, y] = sent.data.fix;
  const co = fix => s.ok('chen', 'saveRecord', { id, action: 'coedit', data: { ...sent.data, fix } });
  // 存檔途中畫面還沒拿到後端補的 _id：再存一次就對不到列
  co([x, y, { what: '丙' }]);
  assert.deepStrictEqual(last(co([x, y, { what: '丙二' }])).diffs, ['改善追蹤第 3 筆，事項：「（空）」→「丙二」', '改善追蹤第 3 筆：「有這一筆」→「刪掉了」']);
  // 前端送出前先給 _id 就沒事
  const kept = co([x, y, { _id: 'rclient1', what: '丁' }]);
  assert.strictEqual(kept.data.fix[2]._id, 'rclient1');
  assert.deepStrictEqual(last(co([x, y, { _id: 'rclient1', what: '丁二' }])).diffs, ['改善追蹤第 3 筆，事項：「丁」→「丁二」']);
  const ids = co([x, { ...y, _id: x._id }, { _id: '1', what: '戊' }]).data.fix.map(r => r._id);
  assert.ok(ids[0] === x._id && ids[1] !== x._id && ids[2] !== '1' && new Set(ids).size === 3);
  // 退回之後新增的列沒有 _id：標記和原本的列不受影響
  const cur = s.ok('chen', 'reviewRecord', { id, ok: false, comment: '', marks: [{ k: 'fix', row: x._id, text: '補' }] }).data;
  s.ok('wang', 'saveRecord', { id, action: 'draft', data: { ...cur, fix: [cur.fix[0], { what: '新' }] } });
  const again = s.ok('wang', 'saveRecord', { id, action: 'submit', data: { ...cur, fix: [{ ...cur.fix[0], what: '甲二' }, { what: '新二' }] } });
  assert.strictEqual(again.data.fix[0]._id, x._id);
  assert.deepStrictEqual(last(again).diffs, ['改善追蹤第 1 筆，事項：「甲」→「甲二」', '改善追蹤第 2 筆，事項：「（空）」→「新二」', '改善追蹤第 2 筆：「有這一筆」→「刪掉了」', '改善追蹤第 3 筆：「有這一筆」→「刪掉了」']);
});

test('只管表單的人看不到人員頁，但名單有職務和審核權可以預覽審核人', () => {
  const s = setup(), p = s.ok('admin', 'getPerms', {});
  s.ok('admin', 'savePerms', { rev: p.rev, grant: { '管理員': p.grant['管理員'].concat('forms.manage') } });
  assert.strictEqual(s.call('boss', 'listStaffPage', {}).code, 'forbidden');
  const list = s.ok('boss', 'listDuties', {}).staff, of = n => list.find(a => a.name === n);
  assert.deepStrictEqual([of('陳小美').canReview, of('李小華').canReview, typeof of('李小華').titles], [true, false, 'string']);
  assert.ok(!('id' in list[0]) && !('email' in list[0]));
});

test('我的紀錄：只有自己填的', () => {
  const s = setup(), id = s.send(FULL).rec.id;
  const mine = s.ok('wang', 'myRecords', {});
  assert.deepStrictEqual(mine.map(r => [r.id, r.no, r.status]), [[id, '211', '送審']]);
  assert.ok(mine[0].name && mine[0].label && mine[0].updated && !('_json' in mine[0]) && !('_base' in mine[0]));
  assert.deepStrictEqual(s.ok('chen', 'myRecords', {}), []);
});

test('關掉「審核時代為修改」後，審核的人不能改別人已送審的內容；負責填寫的人照舊', () => {
  const s = setup(), id = s.send(FULL).rec.id;
  const edit = who => { const o = s.ok(who, 'openRecord', { id }); return [o.can.edit, s.call(who, 'saveRecord', { id, rev: o.rec.rev, data: o.data, action: 'draft' }).code || 'ok']; };
  assert.deepStrictEqual(edit('chen'), [true, 'ok'], '預設：主任可以改');
  const p = s.ok('admin', 'getPerms', {}), grant = { ...p.grant }; delete grant['系統管理員'];
  Object.keys(grant).forEach(k => { grant[k] = grant[k].filter(x => x !== 'review.coedit'); });
  s.ok('admin', 'savePerms', { rev: p.rev, grant });
  assert.deepStrictEqual(edit('chen'), [false, 'forbidden']);
  assert.deepStrictEqual(edit('wang'), [true, 'ok']);
});

test('關掉「審核時代為修改」後，不帶 id 改別人已送審的同一期也會被擋', () => {
  const s = setup();
  s.send(FULL);
  const byPeriod = () => s.call('chen', 'saveRecord', { no: '211', cycle: '每日', label: s.label, data: FULL, action: 'draft' });
  assert.ok(byPeriod().res, '預設權限可以改');
  const p = s.ok('admin', 'getPerms', {}), grant = { ...p.grant }; delete grant['系統管理員'];
  Object.keys(grant).forEach(k => { grant[k] = grant[k].filter(x => x !== 'review.coedit'); });
  s.ok('admin', 'savePerms', { rev: p.rev, grant });
  assert.strictEqual(byPeriod().code, 'forbidden');
});
