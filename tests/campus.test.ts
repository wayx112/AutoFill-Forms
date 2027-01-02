// 院區分開：每個人只看得到、填得到、審得到自己院區的；院區是「總部」的人看得到全部，填表前要先選院區。
// 管理員、系統管理員不限院區，也可以在職位權限開放。
// 執行：TZ=Asia/Taipei node --test tests/*.test.ts
import test from 'node:test';
import assert from 'node:assert';
import { load, FORMS, STAFF } from './harness.ts';

// 張大明＝系統管理員、林大同＝管理員、陳小美＝主任、王小明＝副主任（防火管理人）都在民雄；大林另外有一位主任和一位防火管理人
const MORE = [
  ['周大林', '主任', '主任室', '是', '主任', '主任', ''],
  ['徐大林', '總務', '行政組', '是', '防火管理人', '填寫者', '']
];
const IDS = { 張大明: 'admin', 林大同: 'boss', 陳小美: 'chen', 王小明: 'wang', 周大林: 'chou', 徐大林: 'hsu' };

function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF.slice(0, 7).concat(MORE) });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const set = (name, c, v) => { sh.set(sh.d.findIndex(r => r[0] === name) + 1, sh.d[0].indexOf(c) + 1, v); h.run('bumpCache_()'); };
  Object.entries(IDS).forEach(([name, id]) => {
    set(name, '帳號', id); set(name, '密碼', 'pass1234'); set(name, 'Email', id + '@example.com');
    set(name, '院區', /大林/.test(name) ? '大林' : '民雄');
  });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const tok: Record<string, string> = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  return { h, set, call: (id, fn, ...a) => h.api(tok[id], fn, ...a) };
}
/** 送一份「日常火源自行檢查表」，back＝幾天前的那一期。 */
function submit(s, who, back) {
  const label = s.h.run(`ymd_(addDays_(new Date(), -${back}))`), items = {};
  const cur = s.call(who, 'openRecord', { no: '211', cycle: '每日', label });
  cur.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: label, time: '08:10', who: '測試', items, result: '全部正常' };
  return s.call(who, 'saveRecord', { no: '211', cycle: '每日', label, data, action: 'submit' }).rec.id;
}
const ids = list => list.map(r => r.id).sort();

test('主任的待審核只有自己院區的；別院區的打不開，也不能核可、退回、留言、代修', () => {
  const s = setup(), mine = submit(s, 'wang', 1), other = submit(s, 'hsu', 2);
  assert.deepStrictEqual(ids(s.call('chen', 'reviewQueue')), [mine]);
  assert.deepStrictEqual(ids(s.call('chou', 'reviewQueue')), [other]);
  assert.strictEqual(s.call('chen', 'myTodo').reviews, 1, '首頁的數字和審核頁一致');
  const open = s.call('hsu', 'openRecord', { id: other });
  assert.throws(() => s.call('chen', 'openRecord', { id: other }), /forbidden/);
  assert.throws(() => s.call('chen', 'exportRecord', other, 'PDF'), /forbidden/);
  assert.throws(() => s.call('chen', 'recordChanges', other), /forbidden/);
  assert.throws(() => s.call('chen', 'deleteRecord', other), /forbidden/);
  assert.throws(() => s.call('chen', 'reviewRecord', other, true, ''), /forbidden/);
  assert.throws(() => s.call('chen', 'reviewRecord', other, false, '退回'), /forbidden/);
  assert.throws(() => s.call('chen', 'reviewRecord', other, 'comment', '留言'), /forbidden/);
  assert.throws(() => s.call('chen', 'saveRecord', { id: other, data: open.data, action: 'coedit' }), /forbidden/);
  assert.throws(() => s.call('chen', 'saveRecord', { id: other, data: open.data, action: 'draft' }), /forbidden/, '換一種存法也不行');
  assert.strictEqual(s.call('chen', 'reviewRecord', mine, true, '').rec.status, '核可');
  assert.strictEqual(s.call('chou', 'reviewRecord', other, true, '').rec.status, '核可');
});

test('副主任也一樣；管理員、系統管理員不限院區', () => {
  const s = setup(), mine = submit(s, 'chen', 1), other = submit(s, 'hsu', 2);
  assert.deepStrictEqual(ids(s.call('wang', 'reviewQueue')), [mine]);
  assert.throws(() => s.call('wang', 'reviewRecord', other, true, ''), /forbidden/);
  ['admin', 'boss'].forEach(who => assert.deepStrictEqual(ids(s.call(who, 'reviewQueue')), [mine, other].sort(), who));
  assert.strictEqual(s.call('boss', 'reviewRecord', other, true, '').rec.status, '核可');
});

test('審過的紀錄也只列自己院區的，自己審過的一定看得到', () => {
  const s = setup(), mine = submit(s, 'wang', 1), other = submit(s, 'hsu', 2);
  s.call('admin', 'reviewRecord', mine, true, '');
  s.call('chou', 'reviewRecord', other, false, '請補照片');
  assert.deepStrictEqual(ids(s.call('chen', 'reviewHistory')), [mine]);
  assert.deepStrictEqual(ids(s.call('admin', 'reviewHistory')), [mine, other].sort());
  s.set('周大林', '院區', '民雄');
  assert.deepStrictEqual(ids(s.call('chou', 'reviewHistory')), [mine, other].sort(), '調院區後，自己審過的還在');
});

test('職位權限開了「看和審核其他院區的資料」就不限；帶複核權的主任也只能複核自己院區的', () => {
  const s = setup(), other = submit(s, 'hsu', 2);
  const grant = add => { const p = s.call('admin', 'getPerms'); s.call('admin', 'savePerms', { rev: p.rev, grant: { 主任: p.grant['主任'].concat(add) } }); };
  assert.ok(!s.call('admin', 'getPerms').defaults['主任'].includes('review.campuses'));
  grant(['review.check']);
  s.h.run("saveSetting_('管理者審核需他人複核', '是')");
  assert.strictEqual(s.call('admin', 'reviewRecord', other, true, '').rec.status, '待複核');
  assert.deepStrictEqual(s.call('chen', 'reviewQueue'), []);
  assert.throws(() => s.call('chen', 'reviewRecord', other, true, ''), /forbidden/);
  grant(['review.campuses']);
  assert.deepStrictEqual(ids(s.call('chen', 'reviewQueue')), [other]);
  assert.strictEqual(s.call('chen', 'reviewRecord', other, true, '').rec.status, '核可');
});

test('送審通知和畫面上的審核人：只有那個院區的；那個院區沒有審核人時，換成不限院區的人', () => {
  const s = setup();
  s.h.run("saveSetting_('通知方式', 'Email')");
  const mails = () => s.h.calls.splice(0).filter(c => c[0] === 'mail').map(c => c[1]).sort();
  const id = submit(s, 'hsu', 2);
  assert.deepStrictEqual(mails(), ['chou@example.com']);
  assert.deepStrictEqual(s.call('hsu', 'openRecord', { id }).form.reviewers, ['周大林']);
  assert.deepStrictEqual(s.call('hsu', 'openForm', '211').form.reviewers, ['周大林']);
  assert.deepStrictEqual(s.call('admin', 'openForm', '211').form.reviewers, ['陳小美', '王小明'], '沒有說哪個院區＝自己的院區');
  assert.deepStrictEqual(s.call('admin', 'openForm', '211', '大林').form.reviewers, ['周大林']);
  s.set('周大林', '在職', '否');
  submit(s, 'hsu', 3);
  assert.deepStrictEqual(mails(), ['admin@example.com', 'boss@example.com']);
});

// ---------- 資料依院區分開 ----------
const day = (s, back) => s.h.run(`ymd_(addDays_(new Date(), -${back}))`);
const periods = (s, who, campus) => Object.fromEntries(s.call(who, 'openForm', '211', campus).periods.map(p => [p.label, p.status]));
/** 把一個人改成總部的，並讓大林也開始用。 */
function hq(s, name?) { s.set(name || '林大同', '院區', '總部'); s.call('admin', 'saveCampus', { campus: '大林', start: day(s, 5) }); return s; }

test('同一期每個院區各一份：互相看不到，也不會寫進對方那一份', () => {
  const s = setup(), label = day(s, 1), mine = submit(s, 'wang', 1);
  assert.strictEqual(s.call('hsu', 'openRecord', { no: '211', cycle: '每日', label }).rec.id, '', '大林的這一期還是空白的');
  const other = submit(s, 'hsu', 1);
  assert.notStrictEqual(mine, other);
  assert.deepStrictEqual([s.h.run(`recOf_('${mine}').campus`), s.h.run(`recOf_('${other}').campus`)], ['民雄', '大林'], '院區寫在紀錄上');
  assert.deepStrictEqual(ids(s.call('chen', 'openForm', '211').records), [mine]);
  assert.deepStrictEqual(ids(s.call('chou', 'openForm', '211').records), [other]);
  assert.deepStrictEqual(ids(s.call('chen', 'listRecords', '211')), [mine]);
  assert.deepStrictEqual(ids(s.call('admin', 'listRecords', '211')), [mine, other].sort());
  assert.deepStrictEqual(ids(s.call('admin', 'listRecords', '211', '大林')), [other]);
  assert.strictEqual(s.call('admin', 'openForm', '211').records[0].campus, '民雄');
});

test('別的院區：指定了也看不到、填不到；網址代號也打不開', () => {
  const s = setup(), label = day(s, 1), rec = { no: '211', cycle: '每日', label, campus: '大林' };
  assert.throws(() => s.call('wang', 'openForm', '211', '大林'), /forbidden/);
  assert.throws(() => s.call('wang', 'openRecord', rec), /forbidden/);
  assert.throws(() => s.call('wang', 'saveRecord', { ...rec, data: {}, action: 'draft' }), /forbidden/);
  assert.throws(() => s.call('chen', 'overview', '大林'), /forbidden/);
  assert.throws(() => s.call('chen', 'exportMonth', '211', label.slice(0, 7), 'PDF', '大林'), /forbidden/);
  const pa = s.call('hsu', 'openForm', '211').periods.find(p => p.label === label).pa;
  assert.strictEqual(s.call('hsu', 'openRecord', { no: '211', pa }).rec.campus, '大林');
  assert.throws(() => s.call('wang', 'openRecord', { no: '211', pa }), /no_period/);
  assert.notStrictEqual(pa, s.call('wang', 'openForm', '211').periods.find(p => p.label === label).pa);
  assert.strictEqual(s.h.run(`pAlias_('211', '每日', '${label}', '民雄')`), s.h.run(`pAlias_('211', '每日', '${label}')`), '第一個院區原本的連結不變');
});

test('調院區之後，以前填的那一份還是原本院區的；自己填過的看得到', () => {
  const s = setup(), id = submit(s, 'wang', 1);
  s.set('王小明', '院區', '大林');
  assert.strictEqual(s.h.run(`campusOf_(recOf_('${id}'))`), '民雄');
  assert.deepStrictEqual(ids(s.call('chen', 'reviewQueue')), [id]);
  assert.deepStrictEqual(s.call('chou', 'reviewQueue'), []);
  assert.strictEqual(s.call('wang', 'openRecord', { id }).rec.id, id);
  assert.deepStrictEqual(s.call('wang', 'openForm', '211').records, []);
});

test('改版前沒有寫院區的紀錄，照填寫的人算', () => {
  const s = setup(), id = submit(s, 'hsu', 1), sh = s.h.sheets['填寫紀錄'];
  sh.set(sh.d.findIndex(r => r[0] === id) + 1, sh.d[0].indexOf('院區') + 1, '');
  s.h.run('bumpCache_()');
  assert.deepStrictEqual(ids(s.call('chou', 'reviewQueue')), [id]);
  assert.deepStrictEqual(s.call('chen', 'reviewQueue'), []);
});

// ---------- 總部 ----------
test('總部的人：四個院區的資料都看得到，填表一定要先選院區', () => {
  const s = hq(setup()), label = day(s, 1), mine = submit(s, 'wang', 1), other = submit(s, 'hsu', 2);
  const b = s.call('boss', 'boot');
  assert.deepStrictEqual([b.hq, b.who.campus, b.campuses], [true, '總部', ['民雄', '大林', '虎尾', '斗南']]);
  const w = s.call('wang', 'boot');
  assert.deepStrictEqual([w.hq, w.who.campus, w.campuses], [false, '民雄', null]);

  const ask = s.call('boss', 'openForm', '211');
  assert.deepStrictEqual([ask.campus, ask.canFill, ask.periods, ask.records], ['', true, [], []], '還沒選院區');
  assert.deepStrictEqual(ask.places.map(p => [p.campus, !!p.start]), [['民雄', true], ['大林', true], ['虎尾', false], ['斗南', false]]);
  assert.ok(ask.places[0].late > 0 && ask.places[1].late > 0 && !ask.places[2].late);
  assert.strictEqual(periods(s, 'boss', '民雄')[label], '送審');
  assert.strictEqual(periods(s, 'boss', '大林')[label], '');
  assert.deepStrictEqual([s.call('boss', 'openRecord', { id: mine }).rec.campus, s.call('boss', 'openRecord', { id: other }).rec.campus], ['民雄', '大林']);

  const q = { no: '211', cycle: '每日', label };
  assert.throws(() => s.call('boss', 'openRecord', q), /need_campus/);
  assert.throws(() => s.call('boss', 'saveRecord', { ...q, data: { time: '08:00' }, action: 'draft' }), /need_campus/);
  assert.throws(() => s.call('boss', 'saveRecord', { ...q, campus: '總部', data: {}, action: 'draft' }), /forbidden/, '總部不是可以填的院區');
  const made = s.call('boss', 'saveRecord', { ...q, campus: '大林', data: { time: '08:00' }, action: 'draft' });
  assert.strictEqual(made.rec.campus, '大林');
  assert.strictEqual(s.call('hsu', 'openRecord', q).rec.id, made.rec.id, '大林的人打開同一期，就是這一份');
});

test('總部的填寫者：四個院區都看得到，但能看哪些表單還是照職位', () => {
  const s = setup();
  s.set('徐大林', '院區', '總部');
  assert.strictEqual(s.call('hsu', 'boot').campuses.length, 4);
  assert.throws(() => s.call('hsu', 'overview'), /forbidden/);
  assert.deepStrictEqual(s.call('hsu', 'listForms').map(f => f.no), ['211'], '只有自己職務的表單');
  assert.throws(() => s.call('hsu', 'openForm', '33'), /forbidden/);
});

test('總部的人負責的職務，已經開始的每個院區各列一張；還沒開始的不列', () => {
  const s = setup();
  s.set('王小明', '院區', '總部');
  const places = () => { const t = s.call('wang', 'myTodo'); return [...new Set(t.overdue.concat(t.today, t.soon, t.later).filter(c => c.no === '211').map(c => c.campus))]; };
  assert.deepStrictEqual(places(), ['民雄']);
  s.call('admin', 'saveCampus', { campus: '大林', start: day(s, 3) });
  assert.deepStrictEqual(places(), ['民雄', '大林']);
});

test('還沒開始的院區：不列待辦、不算逾期，但可以先填', () => {
  const s = setup(), none = s.call('hsu', 'myTodo');
  assert.deepStrictEqual([none.overdue, none.today, none.soon, none.later], [[], [], [], []]);
  assert.ok(s.call('hsu', 'openForm', '211').periods.every(p => !p.late));
  assert.ok(submit(s, 'hsu', 1));
  s.call('admin', 'saveCampus', { campus: '大林', start: day(s, 3) });
  assert.ok(s.call('hsu', 'myTodo').overdue.length);
  assert.strictEqual(s.call('hsu', 'openForm', '211').periods.filter(p => p.late).length, 2, '三天前開始，昨天填了');
});

test('總覽：一次一個院區；看得到全部院區的人另外有每個院區的合計', () => {
  const s = hq(setup());
  submit(s, 'wang', 0); submit(s, 'hsu', 1);
  const at = (who, c?) => { const o = s.call(who, 'overview', c); return [o.campus, o.rows.find(r => r.no === '211').cur[0].status, (o.places || []).map(p => [p.campus, p.tot && p.tot.review])]; };
  const both = [['民雄', 1], ['大林', 1], ['虎尾', null], ['斗南', null]];
  assert.deepStrictEqual(at('boss'), ['民雄', '送審', both]);
  assert.deepStrictEqual(at('boss', '大林'), ['大林', '', both]);
  assert.deepStrictEqual(at('chou'), ['大林', '', []]);
  assert.strictEqual(s.call('boss', 'overview', '虎尾').tot.late, 0);
});

test('負責人照院區分：指派只寫了民雄的人時，大林照職務；總部的人每個院區都算', () => {
  const s = setup(), who = (c, w?) => s.call('admin', 'openForm', '211', c).form[w || 'assignees'];
  assert.deepStrictEqual([who('民雄'), who('大林')], [['王小明'], ['徐大林']]);
  s.call('admin', 'saveFormConfig', { no: '211', fill: 'chen', review: 'chen' });
  assert.deepStrictEqual([who('民雄'), who('大林')], [['陳小美'], ['徐大林']]);
  assert.deepStrictEqual([who('民雄', 'reviewers'), who('大林', 'reviewers')], [['陳小美'], ['周大林']], '大林沒有指派的人，是大林的主任');
  s.set('陳小美', '院區', '總部');
  assert.deepStrictEqual([who('民雄'), who('大林')], [['陳小美'], ['陳小美']]);
});

test('填表時可以選的人：這個院區的，加上總部的', () => {
  const s = setup();
  s.set('林大同', '院區', '總部');
  const names = s.call('hsu', 'openRecord', { no: '211', cycle: '每日', label: day(s, 1) }).staff.map(p => p.name).sort();
  assert.deepStrictEqual(names, ['周大林', '徐大林', '林大同'].sort());
});

test('以前的紀錄都是第一個院區的：別的院區的主任沒有，總部的有', () => {
  const s = setup();
  assert.strictEqual(s.call('chen', 'boot').perms['records.old'], true);
  assert.strictEqual(s.call('chou', 'boot').perms['records.old'], false);
  assert.deepStrictEqual(s.call('chou', 'oldForms'), []);
  assert.throws(() => s.call('chou', 'oldFiles', '211'), /forbidden/);
  assert.strictEqual(s.call('chou', 'openForm', '211').canFolder, false);
  s.set('周大林', '院區', '總部');
  assert.strictEqual(s.call('chou', 'boot').perms['records.old'], true);
});

// ---------- 設定、人員 ----------
test('每個院區自己的機構名稱和啟用日期：改了馬上生效，可以還原', () => {
  const s = setup(), get = () => s.call('admin', 'getCampuses'), at = c => get().list.find(x => x.name === c);
  assert.deepStrictEqual(get().list.map(c => c.name), ['民雄', '大林', '虎尾', '斗南']);
  assert.deepStrictEqual([!!at('民雄').start, at('大林').start, at('大林').org, at('大林').people], [true, '', '', 2]);
  s.call('admin', 'saveCampus', { campus: '大林', org: '大林測試機構', start: '2027-02-01', rev: get().rev });
  assert.deepStrictEqual([at('大林').org, at('大林').start], ['大林測試機構', '2027-02-01']);
  assert.strictEqual(s.call('hsu', 'boot').org, '大林測試機構');
  assert.notStrictEqual(s.call('wang', 'boot').org, '大林測試機構');
  const log = s.call('admin', 'getLog', 5).find(r => r[3] === '設定');
  assert.match(log[5], /機構名稱（大林）/);
  s.call('admin', 'undoChange', { id: log[6], rev: s.call('admin', 'undoInfo', log[6]).rev });
  assert.deepStrictEqual([at('大林').org, at('大林').start], ['', '']);
});

test('院區設定：舊的版本、不存在的院區、格式不對都會擋；沒有權限的人不能改', () => {
  const s = setup(), rev = s.call('admin', 'getCampuses').rev;
  s.call('admin', 'saveCampus', { campus: '虎尾', start: '2027-03-01', rev });
  assert.throws(() => s.call('admin', 'saveCampus', { campus: '大林', start: '2027-03-01', rev }), /conflict/);
  assert.throws(() => s.call('admin', 'saveCampus', { campus: '總部', start: '2027-03-01' }), /no_campus/);
  assert.throws(() => s.call('admin', 'saveCampus', { campus: '大林', start: '三月' }), /bad_setting/);
  assert.throws(() => s.call('chen', 'getCampuses'), /forbidden/);
  assert.throws(() => s.call('chen', 'saveCampus', { campus: '民雄', org: 'x' }), /forbidden/);
});

test('人員：院區可以選總部；只看得到一個院區的人，不能把自己或別人改到總部、別的院區', () => {
  const s = setup();
  const page = s.call('admin', 'listStaffPage');
  assert.deepStrictEqual([page.campuses, page.hq], [['民雄', '大林', '虎尾', '斗南', '總部'], '總部']);
  const p = s.call('admin', 'getPerms');
  s.call('admin', 'savePerms', { rev: p.rev, grant: { 主任: p.grant['主任'].concat(['staff.view', 'staff.edit']) } });
  const row = name => { const a = s.call('admin', 'listAccounts').find(x => x.name === name); return { row: a.row, rev: a.rev, id: a.id, name: a.name, roles: a.roles, email: a.email }; };
  assert.throws(() => s.call('chen', 'saveAccount', { ...row('陳小美'), campus: '總部' }), /campus_only/);
  assert.throws(() => s.call('chen', 'saveAccount', { ...row('王小明'), campus: '大林' }), /campus_only/);
  assert.throws(() => s.call('chen', 'saveAccount', { name: '新來的', campus: '大林' }), /campus_only/);
  s.call('chen', 'saveAccount', { ...row('王小明'), campus: '民雄' });
  s.call('admin', 'saveAccount', { ...row('王小明'), campus: '總部' });
  assert.strictEqual(s.call('admin', 'listAccounts').find(x => x.name === '王小明').campus, '總部');
  assert.throws(() => s.call('chen', 'saveAccount', { ...row('王小明'), title: '組長' }), /forbidden/, '也不能動看得到全部院區的人');
});

test('刪掉再救回來：別的院區同一期有一份，不算重複', () => {
  const s = setup(), label = day(s, 1), save = who => s.call(who, 'saveRecord', { no: '211', cycle: '每日', label, data: { time: '08:00' }, action: 'draft' }).rec.id;
  const mine = save('wang'); save('hsu');
  s.call('wang', 'deleteRecord', mine);
  const log = s.call('admin', 'getLog', 5).find(r => r[3] === '刪除'), info = s.call('admin', 'undoInfo', log[6]);
  assert.strictEqual(info.why, '');
  s.call('admin', 'undoChange', { id: log[6], rev: info.rev });
  assert.strictEqual(s.h.run(`recOf_('${mine}').campus`), '民雄');
});

test('每天的提醒信：各院區分開寄，還沒開始的院區不寄', () => {
  const s = setup();
  s.h.run("saveSetting_('通知方式', 'Email')");
  const job = () => { s.h.calls.splice(0); s.h.run("props_().deleteProperty && props_().deleteProperty('dailyJob'); dailyJob()"); return s.h.calls.filter(c => c[0] === 'mail'); };
  const to = list => [...new Set(list.map(c => c[1]))];
  let mails = job();
  assert.ok(to(mails).includes('wang@example.com') && !to(mails).includes('hsu@example.com'));
  s.call('admin', 'saveCampus', { campus: '大林', start: day(s, 6) });
  mails = job();
  assert.ok(to(mails).includes('wang@example.com') && to(mails).includes('hsu@example.com'));
  assert.ok(to(mails).includes('chou@example.com'), '逾期太久通知大林自己的主任');
});

test('刪除和上傳附件也分院區：主任有「刪除別人未核可的紀錄」也刪不到別院區的，附件不能放進別院區的資料夾', () => {
  const s = setup(), mine = submit(s, 'wang', 1), other = submit(s, 'hsu', 2), p = s.call('admin', 'getPerms');
  s.call('admin', 'savePerms', { rev: p.rev, grant: { 主任: p.grant['主任'].concat('records.deleteAny') } });
  assert.throws(() => s.call('chen', 'deleteRecord', other), /forbidden/);
  assert.ok(s.call('chen', 'deleteRecord', mine));
  assert.ok(s.call('chou', 'deleteRecord', other));
  const pic = { no: '211', name: 'a.png', type: 'image/png', b64: Buffer.from('\x89PNG\r\n\x1a\n0', 'latin1').toString('base64') };
  assert.throws(() => s.call('wang', 'uploadFile', { ...pic, campus: '大林' }), /forbidden/);
  assert.ok(s.call('wang', 'uploadFile', { ...pic, campus: '民雄' }).id);
  assert.ok(s.call('hsu', 'uploadFile', { ...pic, campus: '大林' }).id);
});
