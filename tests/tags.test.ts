// 表單標籤（凱琳、填寫、上傳）：沒選過的自己判斷，表單中心和表單設定都能改，看得到表的人都看得到，可以還原。
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { load, FORMS, STAFF } from './harness.ts';

const IDS = { 張大明: 'admin', 陳小美: 'chen', 王小明: 'wang', 李小華: 'lee' };
function setup(forms = FORMS) {
  const h = load({ '表單清單': forms, '員工': STAFF });
  const sh = h.sheets['員工'];
  h.run('staffTable_()');
  const col = n => sh.d[0].indexOf(n) + 1;
  Object.entries(IDS).forEach(([n, id]) => { const r = sh.d.findIndex(x => x[0] === n) + 1; sh.set(r, col('帳號'), id); sh.set(r, col('密碼'), 'pass1234'); });
  const tok: Record<string, string> = {};
  Object.values(IDS).forEach(id => { tok[id] = h.login(id, 'pass1234').token; });
  const api = (who, fn, ...a) => h.api(tok[who], fn, ...a);
  const cfg = no => api('admin', 'listFormConfig').find(f => f.no === no);
  const cell = no => { const d = h.sheets['表單清單'].d, r = d.find(x => String(x[0]) === no); return r[d[0].indexOf('標籤')]; };
  return { h, api, cfg, cell };
}

test('標籤：沒選過的自己判斷，凱琳的表是「凱琳」、其他是「填寫」；管理者改了大家都看得到', () => {
  const { h, api, cfg, cell } = setup();
  const d = h.sheets['表單清單'].d, at = n => d[0].indexOf(n), row = no => d.find(r => String(r[0]) === no);
  assert.strictEqual(cfg('211').tag, '填寫');
  assert.deepStrictEqual(api('admin', 'saveFormTag', { no: '211', tag: '上傳' }), { no: '211', tag: '上傳' });
  assert.strictEqual(cell('211'), '上傳');
  assert.strictEqual(api('wang', 'listForms').find(f => f.no === '211').tag, '上傳');
  assert.strictEqual(api('wang', 'openForm', '211').form.tag, '上傳');
  assert.throws(() => api('wang', 'saveFormTag', { no: '211', tag: '填寫' }), /forbidden/);
  assert.throws(() => api('admin', 'saveFormTag', { no: '211', tag: '別的' }), /bad_tag/);
  api('admin', 'saveFormTag', { no: '211', tag: '填寫' });
  assert.strictEqual(cell('211'), '', '改回自動判斷的那一個就留空白');
  row('211')[at('標籤')] = '試算表上打錯';
  assert.strictEqual(cfg('211').tag, '填寫');
  // 導入系統標 ⅴ、沒有自己的填寫頁：在凱琳做
  row('211')[at('標籤')] = ''; row('211')[at('導入系統')] = 'ⅴ';
  const own = cfg('211');
  assert.strictEqual(own.tag, own.hasSchema ? '填寫' : '凱琳');
});

test('標籤：有凱琳連結的表是「凱琳」；改標籤不改表單的做法', () => {
  const forms = FORMS.map((r, i) => r.concat(i ? '' : '凱琳連結'));
  const k = forms.findIndex(r => String(r[0]) === '211');
  forms[k][forms[0].indexOf('導入系統')] = 'ⅴ'; forms[k][forms[0].length - 1] = 'https://kai.example/a';
  const { api, cfg } = setup(forms);
  assert.strictEqual(cfg('211').tag, '凱琳');
  api('admin', 'saveFormTag', { no: '211', tag: '上傳' });
  assert.deepStrictEqual([cfg('211').tag, cfg('211').kai], ['上傳', true]);
});

test('標籤：表單設定的視窗也能改，沒有送就不動，別人的設定不會因此衝突', () => {
  const { api, cfg, cell } = setup();
  const seen = cfg('211');
  api('admin', 'saveFormTag', { no: '211', tag: '上傳' });
  const l = api('admin', 'saveFormConfig', { no: '211', rev: seen.rev, item: 'C9' });
  assert.strictEqual(l.find(f => f.no === '211').tag, '上傳');
  api('admin', 'saveFormConfig', { no: '211', item: 'C9', tag: '凱琳' });
  assert.strictEqual(cell('211'), '凱琳');
  assert.throws(() => api('admin', 'saveFormConfig', { no: '211', item: 'C9', tag: '' }), /bad_tag/);
});

test('標籤：操作紀錄寫得出改了什麼，可以還原；沒有改到不留紀錄；刪掉的表加回來，標籤還在', () => {
  const { api, cfg } = setup();
  const log = () => api('admin', 'getLog', 300).filter(r => r[3] === '標籤');
  const was = cfg('65').tag;
  api('admin', 'saveFormTag', { no: '65', tag: '上傳' });
  api('admin', 'saveFormTag', { no: '65', tag: '上傳' });
  assert.strictEqual(log().length, 1);
  assert.strictEqual(log()[0][5], was + '→上傳');
  api('admin', 'deleteFormItem', { no: '65' });
  const back = id => api('admin', 'undoChange', { id, rev: api('admin', 'undoInfo', id).rev });
  back(api('admin', 'getLog', 300).find(r => r[3] === '刪除表單項次')[6]);
  assert.strictEqual(cfg('65').tag, '上傳');
  back(log()[0][6]);
  assert.strictEqual(cfg('65').tag, was);
});

test('標籤顏色：管理者改了大家都看得到，會記下來、可以還原；沒有權限或亂填會擋', () => {
  const { api } = setup(), now = () => ({ ...api('wang', 'boot').opts.tagColors });
  assert.deepStrictEqual(now(), { 凱琳: '藍', 填寫: '灰', 上傳: '橘' }, '沒選過時用預設');
  assert.deepStrictEqual({ ...api('admin', 'saveTagColors', { colors: { 填寫: '綠' } }).colors }, { 凱琳: '藍', 填寫: '綠', 上傳: '橘' });
  assert.deepStrictEqual(now(), { 凱琳: '藍', 填寫: '綠', 上傳: '橘' });
  const log = () => api('admin', 'getLog', 300).filter(r => /^標籤顏色/.test(r[5]));
  assert.strictEqual(log()[0][5], '標籤顏色：「凱琳：藍、填寫：灰、上傳：橘」→「凱琳：藍、填寫：綠、上傳：橘」');
  api('admin', 'saveTagColors', { colors: { 填寫: '綠' } });
  assert.strictEqual(log().length, 1, '沒有改到就不多記一筆');
  api('admin', 'undoChange', { id: log()[0][6], rev: api('admin', 'undoInfo', log()[0][6]).rev });
  assert.strictEqual(now().填寫, '灰');
  assert.throws(() => api('wang', 'saveTagColors', { colors: { 填寫: '綠' } }), /forbidden/);
  assert.throws(() => api('admin', 'saveTagColors', { colors: { 填寫: 'red' } }), /bad_setting/);
  assert.throws(() => api('admin', 'saveTagColors', { colors: { 別的: '紅' } }), /bad_setting/);
});

test('標籤：Worker 上存進 D1、抄回試算表；Google 端還是舊程式時，上傳範本不會把標籤弄丟', async () => {
  execFileSync(process.execPath, [path.join(import.meta.dirname, '../worker/build.ts')]);
  const worker: any = (await import('../worker/src/index.ts')).default, { applyOps, gridOf } = await import('../worker/src/shim.ts');
  const db: any = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(import.meta.dirname, '../worker/schema.sql'), 'utf8'));
  const run = (s: { sql: string; args: any[] }) => ({ results: db.prepare(s.sql).all(...s.args) as any[] });
  const stmt = (sql, args) => ({ sql, args, bind: (...a) => stmt(sql, a), all: async () => run({ sql, args }), run: async () => run({ sql, args }), first: async () => run({ sql, args }).results[0] || null });
  const env: any = { GAS_URL: 'https://gas.example/', SYNC_KEY: 'k'.repeat(24), DB: { prepare: sql => stmt(sql, []), batch: async l => { db.exec('BEGIN'); try { const o = l.map(run); db.exec('COMMIT'); return o; } catch (e) { db.exec('ROLLBACK'); throw e; } } } };
  const staff = STAFF.filter(r => r.length > 1).map((r, i) => r.concat(i ? [IDS[r[0]] || '', IDS[r[0]] ? 'pass1234' : ''] : ['帳號', '密碼']));
  await applyOps(env.DB, [{ t: 'grid', sheet: '員工', grid: staff }, { t: 'grid', sheet: '表單清單', grid: FORMS }]);
  let tok = '', sheet = null;                                      // sheet＝試算表上的「表單清單」
  const pending = [], real = globalThis.fetch;
  globalThis.fetch = async (_u, o: any) => {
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
    assert.strictEqual((await post('saveFormTag', { no: '211', tag: '上傳' })).tag, '上傳');
    const cell = g => g.find(r => String(r[0]) === '211')[g[0].indexOf('標籤')];
    assert.strictEqual(cell(sheet), '上傳', '抄回試算表');
    await post('uploadTemplate', { no: '211', name: 'a.docx', type: '', b64: 'AA==' });
    assert.strictEqual(cell(await gridOf(env.DB, '表單清單')), '上傳');
    const f = (await post('listFormConfig', {})).find(x => x.no === '211');
    assert.deepStrictEqual([f.tpl, f.tag], ['TPL1', '上傳']);
  } finally { globalThis.fetch = real; }
});
