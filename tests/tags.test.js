// 表單標籤：表單中心和表單設定都能改，看得到表的人都看得到，兩個人同時改不會互相蓋掉，可以還原。
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { load, FORMS, STAFF } = require('./harness');

const IDS = { 張大明: 'admin', 陳小美: 'chen', 王小明: 'wang', 李小華: 'lee' };
function setup() {
  const h = load({ '表單清單': FORMS, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1;
  Object.entries(IDS).forEach(([n, id]) => { const r = sh.d.findIndex(x => x[0] === n) + 1; sh.set(r, col('帳號'), id); sh.set(r, col('密碼'), 'pass1234'); });
  const tok = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  const api = (who, fn, ...a) => h.api(tok[who], fn, ...a);
  const cfg = no => api('admin', 'listFormConfig').find(f => f.no === no);
  const cell = no => { const d = h.sheets['表單清單'].d, r = d.find(x => String(x[0]) === no); return r[d[0].indexOf('標籤')]; };
  return { h, api, cfg, cell };
}

test('標籤：管理者寫，填寫者也看得到；頓號、逗號、# 和重複的會整理好', () => {
  const { api, cfg, cell } = setup();
  assert.deepStrictEqual(cfg('211').tags, []);
  assert.deepStrictEqual(api('admin', 'saveFormTags', { no: '211', tags: ['消防', '#評鑑，每天做', ' 消防 '] }), { no: '211', tags: ['消防', '評鑑', '每天做'] });
  assert.strictEqual(cell('211'), '消防、評鑑、每天做');
  assert.deepStrictEqual(api('wang', 'listForms').find(f => f.no === '211').tags, ['消防', '評鑑', '每天做']);
  assert.deepStrictEqual(api('wang', 'openForm', '211').form.tags, ['消防', '評鑑', '每天做']);
  assert.throws(() => api('wang', 'saveFormTags', { no: '211', tags: [] }), /forbidden/);
  assert.throws(() => api('admin', 'saveFormTags', { no: '211', tags: ['字'.repeat(21)] }), /bad_tag/);
  assert.throws(() => api('admin', 'saveFormTags', { no: '211', tags: Array.from({ length: 11 }, (_, i) => '第' + i) }), /bad_tag/);
  assert.strictEqual(cell('211'), '消防、評鑑、每天做', '不合規的不寫進去');
  assert.deepStrictEqual(api('admin', 'saveFormTags', { no: '211', tags: [] }).tags, []);
});

test('標籤：兩個人同時改，各自加的和拿掉的都算；表單設定的版本不受影響', () => {
  const { api, cfg, cell } = setup();
  api('admin', 'saveFormTags', { no: '211', tags: ['消防', '評鑑'] });
  const seen = cfg('211');
  api('admin', 'saveFormTags', { no: '211', tags: ['消防', '評鑑', '夜班'], was: seen.tags });
  // 另一個人的畫面還停在 seen：拿掉「評鑑」、加「廚房」
  const l = api('admin', 'saveFormConfig', { no: '211', rev: seen.rev, item: 'C9', tags: ['消防', '廚房'], tagsWas: seen.tags });
  assert.deepStrictEqual(l.find(f => f.no === '211').tags, ['消防', '夜班', '廚房']);
  assert.strictEqual(cell('211'), '消防、夜班、廚房');
  api('admin', 'saveFormConfig', { no: '211', item: 'C9' });
  assert.strictEqual(cell('211'), '消防、夜班、廚房', '沒有送標籤時不動');
});

test('標籤：操作紀錄寫得出改了什麼，可以還原；沒有改到不留紀錄；刪掉的表加回來，標籤還在', () => {
  const { api, cfg } = setup();
  const log = () => api('admin', 'getLog', 300).filter(r => r[3] === '標籤');
  api('admin', 'saveFormTags', { no: '65', tags: ['評鑑'] });
  api('admin', 'saveFormTags', { no: '65', tags: ['評鑑'] });
  assert.strictEqual(log().length, 1);
  assert.match(log()[0][5], /標籤：「（空）」→「評鑑」/);
  api('admin', 'deleteFormItem', { no: '65' });
  const back = id => api('admin', 'undoChange', { id, rev: api('admin', 'undoInfo', id).rev });
  back(api('admin', 'getLog', 300).find(r => r[3] === '刪除表單項次')[6]);
  assert.deepStrictEqual(cfg('65').tags, ['評鑑']);
  back(log()[0][6]);
  assert.deepStrictEqual(cfg('65').tags, []);
});

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) {}
test('標籤：Worker 上存進 D1、抄回試算表；Google 端還是舊程式時，上傳範本不會把標籤弄丟', { skip: !DatabaseSync }, async () => {
  execFileSync(process.execPath, [path.join(__dirname, '../worker/build.cjs')]);
  const worker = (await import('../worker/src/index.js')).default, { applyOps, gridOf } = await import('../worker/src/shim.js');
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(__dirname, '../worker/schema.sql'), 'utf8'));
  const run = s => ({ results: db.prepare(s.sql).all(...s.args) });
  const stmt = (sql, args) => ({ sql, args, bind: (...a) => stmt(sql, a), all: async () => run({ sql, args }), run: async () => run({ sql, args }), first: async () => run({ sql, args }).results[0] || null });
  const env = { GAS_URL: 'https://gas.example/', SYNC_KEY: 'k'.repeat(24), DB: { prepare: sql => stmt(sql, []), batch: async l => { db.exec('BEGIN'); try { const o = l.map(run); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } } } };
  const staff = STAFF.filter(r => r.length > 1).map((r, i) => r.concat(i ? [IDS[r[0]] || '', IDS[r[0]] ? 'pass1234' : ''] : ['帳號', '密碼']));
  await applyOps(env.DB, [{ t: 'grid', sheet: '員工', grid: staff }, { t: 'grid', sheet: '表單清單', grid: FORMS }]);
  let tok = '', sheet = null;                                      // sheet＝試算表上的「表單清單」
  const pending = [], real = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    const q = JSON.parse(o.body);
    (q.ops || []).forEach(x => { if (x.sheet === '表單清單') sheet = x.grid.map(r => r.slice()); });
    if (q.fn !== '_call') return new Response(JSON.stringify({ ok: true }));
    const at = sheet[0].indexOf('範本檔ID');
    sheet.find(r => String(r[0]) === '211')[at] = 'TPL1';
    return new Response(JSON.stringify({ res: [], ops: [{ t: 'grid', sheet: '表單清單', grid: sheet }] }));
  };
  try {
    const post = async (fn, params) => {
      const req = new Request('https://api.example/', { method: 'POST', headers: { 'CF-Connecting-IP': '1.1.1.1' }, body: JSON.stringify({ fn, tok, params }) });
      const x = await (await worker.fetch(req, env, { waitUntil: p => pending.push(p) })).json();
      while (pending.length) await pending.shift();
      if (x.err) throw new Error(x.err);
      return x.res;
    };
    tok = (await post('login', { id: 'admin', pw: 'pass1234' })).token;
    assert.deepStrictEqual((await post('saveFormTags', { no: '211', tags: ['消防'] })).tags, ['消防']);
    const cell = g => g.find(r => String(r[0]) === '211')[g[0].indexOf('標籤')];
    assert.strictEqual(cell(sheet), '消防', '抄回試算表');
    await post('uploadTemplate', { no: '211', name: 'a.docx', type: '', b64: 'AA==' });
    assert.strictEqual(cell(await gridOf(env.DB, '表單清單')), '消防');
    const f = (await post('listFormConfig', {})).find(x => x.no === '211');
    assert.deepStrictEqual([f.tpl, f.tags], ['TPL1', ['消防']]);
  } finally { globalThis.fetch = real; }
});
