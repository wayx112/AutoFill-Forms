// 管理者審核需他人複核：開啟時，管理員核可的紀錄要由另一位管理員複核；關閉時維持原本流程。
// 執行：TZ=Asia/Taipei node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { load, FORMS, STAFF } = require('./harness');

function setup(reviewOn) {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const head = sh.d[0];
  const col = n => head.indexOf(n) + 1;
  const row = name => sh.d.findIndex(r => r[0] === name) + 1;
  // 張大明＝系統管理員、林大同＝管理員、陳小美＝主任、王小明＝副主任
  [['張大明', 'admin'], ['林大同', 'boss'], ['陳小美', 'chen'], ['王小明', 'wang']].forEach(([n, id]) => {
    sh.set(row(n), col('帳號'), id); sh.set(row(n), col('密碼'), 'pass1234');
  });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  if (reviewOn) h.run("saveSetting_('管理者審核需他人複核', '是')");
  return h;
}
function submitDaily(h, token) {
  const cur = h.api(token, 'openRecord', { no: '211', cycle: '每日', label: h.run('today_()') });
  const items = {};
  cur.schema.sections[1].fields[0].items.forEach(it => { items[it.k] = { v: '正常' }; });
  const data = { date: cur.rec.label, time: '08:10', who: '王小明', items, result: '全部正常' };
  return h.api(token, 'saveRecord', { no: '211', cycle: '每日', label: cur.rec.label, data, action: 'submit' });
}

test('開啟：管理員核可 → 待複核；同一位管理員不能複核；另一位管理員複核後才核可', () => {
  const h = setup(true);
  const wang = h.login('wang', 'pass1234').token, admin = h.login('admin', 'pass1234').token, boss = h.login('boss', 'pass1234').token;
  const saved = submitDaily(h, wang);
  const stage1 = h.api(admin, 'reviewRecord', saved.rec.id, true, '');
  assert.strictEqual(stage1.rec.status, '待複核');
  assert.strictEqual(stage1.rec.reviewer, '張大明');
  assert.strictEqual(stage1.can.review, false, '審核的人不能再複核');
  assert.throws(() => h.api(admin, 'reviewRecord', saved.rec.id, true, ''), /forbidden/);
  assert.ok(h.api(boss, 'reviewQueue').some(r => r.id === saved.rec.id), '另一位管理員的待辦看得到');
  assert.ok(!h.api(admin, 'reviewQueue').some(r => r.id === saved.rec.id), '審核的人的待辦不再出現');
  assert.throws(() => h.api(wang, 'saveRecord', { id: saved.rec.id, data: saved.data, action: 'draft' }), /locked_rec/, '待複核時填寫的人不能改');
  const done = h.api(boss, 'reviewRecord', saved.rec.id, true, '');
  assert.strictEqual(done.rec.status, '核可');
  assert.strictEqual(done.rec.reviewer, '張大明', '審核人保留');
  assert.strictEqual(done.rec.checker, '林大同');
  assert.strictEqual(done.can.review, false);
});

test('開啟：複核退回會回到填寫的人', () => {
  const h = setup(true);
  const wang = h.login('wang', 'pass1234').token, admin = h.login('admin', 'pass1234').token, boss = h.login('boss', 'pass1234').token;
  const saved = submitDaily(h, wang);
  h.api(admin, 'reviewRecord', saved.rec.id, true, '');
  assert.throws(() => h.api(boss, 'reviewRecord', saved.rec.id, false, ''), /need_comment/);
  const back = h.api(boss, 'reviewRecord', saved.rec.id, false, '請補上實際時間');
  assert.strictEqual(back.rec.status, '退回');
  assert.strictEqual(back.rec.reviewer, '林大同');
  assert.ok(h.api(wang, 'myTodo').back.some(c => c.id === saved.rec.id));
});

test('關閉：管理員核可直接定案（與原本相同）；主任核可也不需複核', () => {
  const h = setup(false);
  const wang = h.login('wang', 'pass1234').token, admin = h.login('admin', 'pass1234').token;
  const saved = submitDaily(h, wang);
  const ok = h.api(admin, 'reviewRecord', saved.rec.id, true, '');
  assert.strictEqual(ok.rec.status, '核可');
  assert.strictEqual(ok.rec.checker, '');
});

test('關閉審核：送出即定案，審核待辦與審核權限都隱藏', () => {
  const h = setup(true);
  h.run("saveSetting_('關閉審核', '是')");
  const wang = h.login('wang', 'pass1234').token, admin = h.login('admin', 'pass1234').token;
  const saved = submitDaily(h, wang);
  assert.strictEqual(saved.rec.status, '核可', '送出即定案');
  assert.strictEqual(saved.rec.reviewer, '');
  assert.strictEqual(h.api(admin, 'boot').can.review, false, '審核分頁隱藏');
  assert.strictEqual(h.api(admin, 'reviewQueue').length, 0);
  assert.throws(() => h.api(admin, 'reviewRecord', saved.rec.id, true, ''), /forbidden/);
});

test('審核留言、管理者代修與歷程紀錄：保留原填寫人並記錄差異', () => {
  const h = setup(false);
  const wang = h.login('wang', 'pass1234').token, admin = h.login('admin', 'pass1234').token;
  const saved = submitDaily(h, wang);
  assert.strictEqual(saved.rec.history.length, 1);
  assert.strictEqual(saved.rec.history[0].act, '送審');
  // 純留言不改狀態
  const commented = h.api(admin, 'reviewRecord', saved.rec.id, 'comment', '請確認冷氣濾網');
  assert.strictEqual(commented.rec.status, '送審');
  assert.strictEqual(commented.rec.history.length, 2);
  assert.strictEqual(commented.rec.history[1].act, '留言');
  assert.strictEqual(commented.rec.history[1].msg, '請確認冷氣濾網');
  // 管理者代修：原填寫人保留，並記錄欄位變更差異
  const editedData = Object.assign({}, saved.data, { time: '09:30' });
  const coedited = h.api(admin, 'saveRecord', { id: saved.rec.id, data: editedData, action: 'coedit', editNote: '協助更正時間' });
  assert.strictEqual(coedited.rec.status, '送審');
  assert.strictEqual(coedited.rec.byName, '王小明', '代修保留原填寫人');
  assert.strictEqual(coedited.rec.history.length, 3);
  assert.strictEqual(coedited.rec.history[2].act, '代修');
  assert.ok(coedited.rec.history[2].diffs.length >= 1, '記錄欄位差異');
});

test('表單設定可修改項次／週期／單位與指定填寫人／審核人', () => {
  const h = setup(false);
  const admin = h.login('admin', 'pass1234').token;
  const list = h.api(admin, 'saveFormConfig', { no: '211', item: 'C9', cycle: '每週', resp: '副主任', sup: '主任', fill: 'wang', review: 'chen' });
  const f = list.find(x => x.no === '211');
  assert.strictEqual(f.item, 'C9');
  assert.deepStrictEqual(f.cycles, ['每週']);
  assert.strictEqual(f.resp, '副主任');
  assert.strictEqual(f.sup, '主任');
  assert.ok(f.assignees.includes('王小明'), '手動指定填寫人應正確對應');
  assert.ok(f.reviewers.includes('陳小美'), '手動指定審核人應正確對應');
});

test('代修只限送審或待複核：已核可的紀錄不能代修', () => {
  const h = setup(false);
  const wang = h.login('wang', 'pass1234').token, chen = h.login('chen', 'pass1234').token;
  const saved = submitDaily(h, wang);
  h.api(chen, 'reviewRecord', saved.rec.id, true, '');
  const editedData = Object.assign({}, saved.data, { time: '11:11' });
  assert.throws(() => h.api(chen, 'saveRecord', { id: saved.rec.id, data: editedData, action: 'coedit' }), /locked_rec/);
});
