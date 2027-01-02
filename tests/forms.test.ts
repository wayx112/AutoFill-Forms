// forms/表單欄位總表.json 的每一份欄位設定（含通用填寫頁、打勾頁）：格式正確，而且能填寫、送審、核可、輸出。
// 執行：TZ=Asia/Taipei node --test tests/forms.test.ts
import test from 'node:test';
import assert from 'node:assert';
import { load, STAFF } from './harness.ts';
import master from '../forms/表單欄位總表.json' with { type: 'json' };

const expand = f => ({
  ...(f.periodKey && { periodKey: f.periodKey }), ...(f.noExport && { noExport: true }), summary: f.summary || [],
  sections: f.sections.map(s => (typeof s === 'string' ? master.共用[s] : s))
});
const FORMS = Object.entries(master.表單).map(([no, f]) => ({ no, name: f.name, schema: expand(f) }))
  .concat({ no: '900', name: '通用填寫頁', schema: expand(master.通用) }, { no: '901', name: '打勾頁', schema: expand(master.打勾) });
const fieldsOf = s => s.sections.flatMap(x => x.fields);

test('欄位設定的格式：代號、選項、顯示條件、摘要都對得起來', () => {
  const h = load({});
  for (const { no, name, schema } of FORMS) {
    const at = no + ' ' + name, fs = fieldsOf(schema), by = Object.fromEntries(fs.map(f => [f.k, f]));
    assert.ok(schema.sections.every(Boolean), at + '：引用了不存在的共用區塊');
    assert.ok(h.ctx.validateSchema_(schema) > 0, at);
    assert.ok(JSON.stringify(schema).length < 45000, at + '：超過試算表一格的上限');
    for (const k of schema.summary) assert.ok(by[k], `${at}：摘要「${k}」沒有這個欄位`);
    if (schema.periodKey) assert.strictEqual((by[schema.periodKey] || {}).type, 'date', at + '：periodKey 要是日期欄位');
    for (const f of fs) {
      const w = `${at}「${f.label || f.k}」`;
      if (f.show) (f.show.in || [f.show.eq]).forEach(o => assert.ok((by[f.show.k].options || []).includes(o), `${w}：顯示條件「${o}」不在選項裡`));
      if (f.noteOn) assert.ok(f.options.includes(f.noteOn), w + '：noteOn 不在選項裡');
      if (f.options) assert.strictEqual(new Set(f.options).size, f.options.length, w + '：選項重複');
      if (f.type === 'table') {
        assert.ok(!!f.rows !== !!f.add, w + '：表格要固定列或可加列，選一種');
        f.cols.filter(c => c.type === 'select').forEach(c => assert.ok(c.options && c.options.length, w + c.label + '：沒有選項'));
      }
    }
  }
});

test('通用填寫頁、打勾頁：適用序號沒有重複，也沒有已經有專用欄位的表單', () => {
  const nos = [...master.通用.適用序號, ...master.打勾.適用序號].map(String);
  assert.strictEqual(new Set(nos).size, nos.length);
  assert.deepStrictEqual(nos.filter(n => master.表單[n]), []);
});

const one = f => {
  if (f.tap || f.options) return f.options[0];
  if (f.type === 'number') return Math.max(f.min || 0, 1);
  if (f.type === 'date') return '2026-12-20';
  if (f.type === 'time') return '09:30';
  if (f.digits) return '1'.repeat(f.maxLen || 5);
  return '測試' + f.label.slice(0, 6);
};
const rowOf = cols => Object.fromEntries(cols.map(c => [c.k, one(c)]));
function sample(f) {
  if (f.type === 'checks') return [f.options[0]];
  if (f.type === 'files') return [];
  if (f.type === 'checklist') return Object.fromEntries(f.items.map(i => [i.k, { v: f.options[0] }]));
  if (f.type === 'table') return f.rows ? Object.fromEntries(f.rows.map((_, i) => [i, rowOf(f.cols)])) : [rowOf(f.cols), rowOf(f.cols)];
  return one(f);
}
/** 後端會幫可加列表格的每一列補上固定代號 _id（退回的意見靠它對到同一列），比對內容時拿掉。 */
const noRowId = data => Object.fromEntries(Object.entries(data).map(([k, v]) =>
  [k, Array.isArray(v) ? v.map(r => { if (!r || typeof r !== 'object') return r; const { _id, ...rest } = r; return rest; }) : v]));
/** 只記下文字的 Google 文件。 */
function fakeDoc(out) {
  const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => ''
    : k === 'setText' ? s => { out.push(s); } : any), apply: () => any });
  const body = new Proxy({}, { get: (_, k) => (k === 'appendTable'
    ? rows => { rows.forEach(r => { assert.strictEqual(r.length, rows[0].length, '每一列的格數要一樣'); out.push(...r); });
      return new Proxy({}, { get: (_t, m) => (m === 'getNumRows' ? () => rows.length : any) }); }
    : k === 'appendParagraph' ? s => { out.push(s); return any; } : any) });
  return { getBody: () => body, getId: () => 'temp', saveAndClose() {} };
}

for (const [no, form] of Object.entries<any>(master.表單).filter(([, f]) => f.monthExport)) {
  test(no + ' 月彙整能寫入機構名稱和每日內容', () => {
    const h = load({}), out = [], schema = expand(form);
    const data = Object.fromEntries(fieldsOf(schema).map(f => [f.k, sample(f)]));
    const rec = { no, label: '2026-12-03', campus: '大林', byName: '測試員' };
    Object.assign(h.ctx, {
      guard_() {}, canSee_: () => true, needCampus_: c => c, recRows_: () => [rec], dataOf_: () => data,
      formOf_: () => ({ no, name: form.name, schema: { ...schema, monthExport: true } }),
      DocumentApp: { create: () => fakeDoc(out), HorizontalAlignment: {} },
      DriveApp: { getFileById: () => ({ setTrashed() {} }) },
      outFolder_() {}, convert_: () => [], log_() {}
    });
    h.ctx.exportMonth(no, '2026-12', 'PDF', rec.campus);
    assert.strictEqual(out[0], h.ctx.campusOrg_(rec.campus));
    assert.ok(out.includes(form.name + '（2026 年 12 月）'));
    if (data.rows) {
      assert.ok(out.some(x => x.includes(rec.label)));
      assert.ok(out.includes(data.rows[0].resident));
    } else {
      assert.ok(out.includes('✓'));
    }
  });
}

test('每一份都能存檔、送審、核可，輸出的文件有填的內容', () => {
  const rows = [['序號', '週期', '其他週期', '評鑑項次', '表單名稱', '負責單位', '督促協助單位', '導入系統', '備註', '欄位設定']]
    .concat(FORMS.map((f, i) => [f.no, i % 2 ? '每月' : '發生時', '', 'A1', f.name, '副主任', '主任', '', '', JSON.stringify(f.schema)]));
  const h = load({ '表單清單': rows, '員工': STAFF });
  h.run('staffTable_()');
  const sh = h.sheets['員工'], head = sh.d[0];
  [['張大明', 'admin'], ['王小明', 'wang']].forEach(([n, id]) => {
    const r = sh.d.findIndex(x => x[0] === n) + 1;
    sh.set(r, head.indexOf('帳號') + 1, id); sh.set(r, head.indexOf('密碼') + 1, 'pass1234');
  });
  h.run("saveSetting_('啟用日期', ymd_(addDays_(new Date(), -40)))");
  const wang = h.login('wang', 'pass1234').token, admin = h.login('admin', 'pass1234').token;
  assert.deepStrictEqual(h.api(admin, 'listFormConfig').filter(f => f.noExport).map(f => f.no), ['901']);
  h.ctx.DocumentApp = { Attribute: {}, HorizontalAlignment: {} };

  for (const { no, name, schema } of FORMS) {
    const at = no + ' ' + name, fs = fieldsOf(schema).filter(f => f.type !== 'note');
    const open = h.api(wang, 'openRecord', { no });
    assert.strictEqual(open.can.edit, true, at);
    const base = { no, cycle: open.rec.cycle, label: open.rec.label };
    if (fs.some(f => f.req)) assert.throws(() => h.api(wang, 'saveRecord', { ...base, data: {}, action: 'submit' }), /missing:/, at + '：空白不能送審');
    const data = Object.fromEntries(fs.map(f => [f.k, sample(f)]));
    const saved = h.api(wang, 'saveRecord', { ...base, data, action: 'submit' });
    assert.strictEqual(saved.rec.status, '送審', at);
    assert.deepStrictEqual(noRowId(saved.data), data, at + '：讀回來要跟填的一樣');
    assert.strictEqual(saved.can.export, !schema.noExport, at + '：打勾頁不能輸出，其他的都可以');
    if (schema.periodKey && open.rec.cycle === '發生時') assert.strictEqual(saved.rec.label, '2026-12-20', at);
    assert.strictEqual(h.api(admin, 'reviewRecord', saved.rec.id, true, '').rec.status, '核可', at);

    const out = [];
    h.ctx.__doc = fakeDoc(out);
    h.run(`(function () { var r = recOf_('${saved.rec.id}'), f = formOf_('${no}'); buildDoc_(f, r, dataOf_(r), __doc); })()`);
    assert.ok(out.includes(name), at + '：輸出要有表單名稱');
    fs.filter(f => f.type !== 'files' && f.type !== 'table' && f.type !== 'checklist' && !f.show)
      .forEach(f => assert.ok(out.includes(f.label), `${at}：輸出少了「${f.label}」`));
  }
});
