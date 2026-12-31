// 前端的純函式。Node 要能直接讀 .ts（22.18 以上），也要裝好 web/ 的套件，沒有就略過
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), mod = require('module');
const { fileURLToPath, pathToFileURL } = require('url');

const SRC = path.join(__dirname, '../web/src');
const ts = !!process.features.typescript;
const skipAll = !ts || !mod.registerHooks || !fs.existsSync(path.join(SRC, '../node_modules/zod'));
// 前端的 '@/x' 是 web/src/x，Vite 會換掉，Node 要自己換
if (!skipAll) mod.registerHooks({
  resolve(id, ctx, next) {
    if (!/^(@|\.\.?)\//.test(id) || !String(ctx.parentURL).includes('/web/src/')) return next(id, ctx);
    const base = id.startsWith('@/') ? path.join(SRC, id.slice(2)) : path.join(path.dirname(fileURLToPath(ctx.parentURL)), id);
    const hit = [base + '.ts', base + '.tsx', base].find(f => fs.existsSync(f));
    return next(hit ? pathToFileURL(hit).href : id, ctx);
  }
});
const flow = () => import('../web/src/features/record/flow.ts');

const table = { k: 'rows', type: 'table', label: '改善追蹤', cols: [{ k: 'what', label: '事項', type: 'text' }] };
const fixed = { k: 'rooms', type: 'table', label: '寢室', rows: ['草莓房', '橘子房'], cols: [{ k: 'memo', label: '備註', type: 'text' }] };
const check = { k: 'items', type: 'checklist', label: '檢查', options: ['正常', '異常'], items: [{ k: 'a', label: '冷氣' }, { k: 'b', label: '瓦斯' }] };
const files = { k: 'att', type: 'files', label: '附件' };
const schema = (...fields) => ({ sections: [{ title: '內容', fields }] });
const text = list => list.map(d => `${d.label}：${d.from}→${d.to}`);

test('存草稿等回應時又填了別的：動過的欄位留著，其他用後端存好的', { skip: !ts }, async () => {
  const { keepTyped } = await import('../web/src/features/record/keepTyped.ts');
  const rows = [{ room: '鳳梨房' }], sent = { a: '一', b: '二', rows };
  // 沒動過的欄位拿後端的（例如後端補上的列代號），動過的留著
  assert.deepStrictEqual(keepTyped(sent, { ...sent, a: '一，又補一句' }, { a: '一', b: '二', rows: [{ room: '鳳梨房', _id: 'r1' }] }),
    { a: '一，又補一句', b: '二', rows: [{ room: '鳳梨房', _id: 'r1' }] });
  // 新填的、清空的也算動過
  assert.deepStrictEqual(keepTyped(sent, { ...sent, b: '', c: '三' }, { a: '一', b: '二', rows }), { a: '一', b: '', c: '三', rows });
});

test('可加列的表格：存檔前補上列代號', { skip: skipAll }, async () => {
  const { withRowIds } = await flow();
  const s = schema(table, fixed), data = { rows: [{ what: '甲', _id: 'r1' }, { what: '乙' }, { what: '丙', _id: 'r1' }, { what: '丁', _id: '3x' }], rooms: { 0: { memo: '好' } } };
  const out = withRowIds(s, data), ids = out.rows.map(r => r._id);
  assert.strictEqual(ids[0], 'r1');
  ids.forEach(id => assert.match(id, /^[A-Za-z][A-Za-z0-9_-]{0,39}$/));
  assert.strictEqual(new Set(ids).size, 4);
  assert.deepStrictEqual(out.rows.map(r => r.what), ['甲', '乙', '丙', '丁']);
  assert.strictEqual(out.rooms, data.rooms);
  assert.strictEqual(data.rows[1]._id, undefined);
  // 都有代號時就是原本那一份，畫面才不會以為又改過
  assert.strictEqual(withRowIds(s, out), out);
});

test('和退回時比較：舊的列沒有代號時照順序對，有代號就認代號', { skip: skipAll }, async () => {
  const { diffData } = await flow();
  const s = schema(table);
  assert.deepStrictEqual(text(diffData(s, { rows: [{ what: '甲' }, { what: '乙' }] }, { rows: [{ what: '甲', _id: 'r1' }, { what: '乙二', _id: 'r2' }] })),
    ['改善追蹤第 2 筆，事項：乙→乙二']);
  assert.deepStrictEqual(text(diffData(s, { rows: [{ what: '甲', _id: 'r1' }, { what: '乙', _id: 'r2' }] }, { rows: [{ what: '乙', _id: 'r2' }, { what: '丙', _id: 'r3' }] })),
    ['改善追蹤第 2 筆，事項：沒有填→丙', '改善追蹤第 1 筆：有這一筆→刪掉了']);
});

test('和退回時比較：同名的附件換過、正常項目的說明改過都算改', { skip: skipAll }, async () => {
  const { diffData } = await flow();
  const at = id => ({ att: [{ id, name: '簽到.pdf', url: 'u' + id }] });
  assert.deepStrictEqual(text(diffData(schema(files), at(1), at(2))), ['附件：簽到.pdf→簽到.pdf（換過檔案）']);
  assert.deepStrictEqual(diffData(schema(files), at(1), at(1)), []);
  assert.deepStrictEqual(text(diffData(schema(check), { items: { a: { v: '正常' } } }, { items: { a: { v: '正常', note: '濾網洗過' } } })),
    ['冷氣：正常→正常，濾網洗過']);
});

test('改了幾處：後端只列 40 項時要加上沒列出來的', { skip: skipAll }, async () => {
  const { diffCount, parseDiff } = await flow();
  assert.strictEqual(diffCount(['甲：「1」→「2」', '乙：「1」→「2」'].map(parseDiff)), 2);
  assert.strictEqual(diffCount(['甲：「1」→「2」', '乙：「1」→「2」', '另外還有 5 處'].map(parseDiff)), 7);
  assert.strictEqual(diffCount([]), 0);
});

test('重新送審後審核的人有沒有代為修改', { skip: skipAll }, async () => {
  const { fixedAfterSend } = await flow();
  const h = (...acts) => acts.map(act => ({ act }));
  assert.strictEqual(fixedAfterSend(h('送審', '代修', '退回', '送審')), false);
  assert.strictEqual(fixedAfterSend(h('送審', '退回', '送審', '留言', '代修')), true);
  assert.strictEqual(fixedAfterSend(h('代修')), false);
});

test('還原過的送審、退回不算數，再改回來又算', { skip: skipAll }, async () => {
  const { pendingBack, lastSend, whatOf } = await flow();
  const undo = (a, b) => ({ act: '還原', diffs: [`狀態：「${a}」→「${b}」`, '日期：「1」→「2」'] });
  const send = { act: '送審' }, back = { act: '退回' }, again = { act: '送審', msg: '第二次' }, ok = { act: '核可' };
  // 重新送審被還原：又變成等填寫的人修改
  assert.strictEqual(pendingBack([send, back, again, undo('送審', '退回')]), back);
  assert.strictEqual(lastSend([send, back, again, undo('送審', '退回')]), send);
  // 退回被還原：回到待審核
  assert.strictEqual(pendingBack([send, back, undo('退回', '送審')]), undefined);
  // 還原又被還原
  assert.strictEqual(pendingBack([send, back, undo('退回', '送審'), undo('送審', '退回')]), back);
  assert.strictEqual(lastSend([send, back, again, undo('送審', '退回'), undo('退回', '送審')]), again);
  // 核可被還原，再還原送審
  assert.strictEqual(lastSend([send, ok, undo('核可', '送審')]), send);
  assert.strictEqual(lastSend([send, ok, undo('核可', '送審'), undo('送審', '草稿')]), undefined);
  // 只改回內容的不影響
  assert.strictEqual(pendingBack([send, back, { act: '還原', diffs: ['日期：「1」→「2」'] }]), back);
  assert.strictEqual(whatOf('還原')[1], '還原');
});

test('標記的列或欄位不在了：用退回當時的名稱', { skip: skipAll }, async () => {
  const { markLabel, isGone, posOf } = await flow();
  const s = schema(table, check), data = { rows: [{ what: '甲', _id: 'r1' }] };
  assert.strictEqual(markLabel(s, { k: 'rows', row: 'r1', text: '', label: '舊名稱' }, data), '改善追蹤第 1 筆');
  assert.strictEqual(markLabel(s, { k: 'rows', row: 'r9', text: '', label: '改善追蹤第 2 筆' }, data), '改善追蹤第 2 筆');
  assert.strictEqual(markLabel(s, { k: 'items', item: 'z', text: '', label: '熱水器' }, data), '熱水器');
  assert.strictEqual(markLabel(s, { k: 'old', text: '', label: '拿掉的欄位' }, data), '拿掉的欄位');
  assert.strictEqual(isGone(s, posOf({ k: 'items', item: 'z', text: '' }), data), true);
  assert.strictEqual(isGone(s, posOf({ k: 'items', item: 'a', text: '' }), data), false);
});

test('欄位設定檢查不過：說明是中文，並指出是哪一欄', { skip: skipAll }, async () => {
  const { FormSchemaZ, schemaErrorText } = await import('../web/src/schemas/formSchema.ts');
  const say = raw => schemaErrorText(FormSchemaZ.safeParse(raw).error, raw);
  const one = (...fields) => ({ sections: [{ title: '基本資料', fields }] });
  const good = { k: 'a', label: '日期', type: 'date' };
  const bad = [
    [one(good, { k: 'b', label: '溫度', type: 'Number' }), /^第 1 區段「基本資料」第 2 欄「溫度」的類型不能是「Number」，可以用 text（單行文字）、/],
    [one({ k: 'b', label: '紀錄', type: 'table', cols: [{ k: 'c', label: '簽名', type: 'files' }] }), /^第 1 區段「基本資料」第 1 欄「紀錄」第 1 格「簽名」的類型不能是「files」/],
    [one({ label: '溫度' }), /^第 1 區段「基本資料」第 1 欄「溫度」的代號沒有填$/],
    [one({ k: 'b', label: '溫度', req: '是' }), /的必填要是 true 或 false$/],
    [one({ k: 'b', label: '結果', options: ['好', 3] }), /第 1 欄「結果」的選項第 2 個要是文字$/],
    [one({ k: 'b', label: '簡述', maxLen: -1 }), /的字數上限的格式不對$/],
    [{ sections: [{ title: '', fields: [] }] }, /^第 1 區段：區段名稱不可空白$/],
    [one(good, good), /^欄位代號「a」重複（第 1 區段第 2 欄）$/],
    [one(good, { k: 'b', label: ' ' }), /^第 1 區段「基本資料」第 2 欄：標題不可空白$/],
    [one({ k: 'b', label: '結果', type: 'radio', options: [''] }), /第 1 欄「結果」：至少要有一個選項$/],
    [one({ k: 'b', label: '檢查', type: 'checklist', items: [] }), /第 1 欄「檢查」：至少要有一個選項$/],
    [one({ k: 'b', label: '紀錄', type: 'table' }), /第 1 欄「紀錄」：表格至少要有一欄$/],
    [{ sections: [] }, /^至少需要一個區段$/],
    [{}, /^區段沒有填$/],
    [[], /^欄位設定要是一組設定/]
  ];
  // 說明文字不用標題
  assert.ok(FormSchemaZ.safeParse(one({ k: 'n', type: 'note', text: '請依實際情形填寫' })).success);
  bad.forEach(([raw, re]) => { assert.match(say(raw), re); assert.doesNotMatch(say(raw), /Invalid|Expected|Required|must/); });
  assert.match(say(one(...[1, 2, 3, 4, 5].map(i => ({ k: 'k' + i, label: '欄' + i, type: 'x' })))), /；另外還有 2 個地方要改$/);
});

test('職位權限：只送有改的職位，不能改的不送', { skip: skipAll }, async () => {
  const { samplePerms, changedGrant, togglePerm } = await import('../web/src/api/perms.ts');
  const page = samplePerms();
  assert.deepStrictEqual(changedGrant(page, page.grant), {});
  const { next, also } = togglePerm(page.items, page.grant['填寫者'], 'forms.fillAll', true);
  assert.deepStrictEqual(also, ['查看全部表單與紀錄']);
  const sent = changedGrant(page, { ...page.grant, 填寫者: [...next, 'perms.manage'], 系統管理員: [] });
  assert.deepStrictEqual(sent, { 填寫者: ['forms.fill', 'records.export', 'forms.viewAll', 'forms.fillAll'] });
});

test('錯誤訊息：新版後端直接顯示它寫的話，舊版用代碼查', { skip: skipAll }, async () => {
  const { ApiError, errorCode, formatError } = await import('../web/src/api/client.ts');
  // 說明裡剛好有別的代碼時不能認錯
  const e = new ApiError({ err: 'rule:x', code: 'rule', msg: '欄位 locked 不符規定' });
  assert.strictEqual(formatError(e), '欄位 locked 不符規定');
  assert.strictEqual(errorCode(e), 'rule');
  assert.strictEqual(formatError(new ApiError({ err: 'missing:日期、時間' })), '還有必填欄位沒填：日期、時間');
  assert.strictEqual(formatError(new ApiError({ err: 'forbidden' })), '沒有權限做這件事。');
});

test('兩個人改到同一份：我沒動過的用最新的，改過的留著', { skip: !ts }, async () => {
  const { merge } = await import('../web/src/lib/merge.ts');
  const base = { a: '一', b: '二', items: { x: { v: '正常' }, y: { v: '正常' } }, tags: ['甲'] };
  // 不同欄位、同一張檢查表的不同項目都各自保留
  assert.deepStrictEqual(
    merge(base, { ...base, a: '我改的', items: { ...base.items, x: { v: '異常', note: '漏水' } } }, { ...base, b: '他改的', items: { ...base.items, y: { v: '異常', note: '故障' } } }),
    { a: '我改的', b: '他改的', items: { x: { v: '異常', note: '漏水' }, y: { v: '異常', note: '故障' } }, tags: ['甲'] });
  // 同一格兩邊都改：以我的為準；結果和說明是一組
  assert.deepStrictEqual(merge({ i: { x: { v: '正常' } } }, { i: { x: { v: '不適用' } } }, { i: { x: { v: '異常', note: '壞了' } } }), { i: { x: { v: '不適用' } } });
  // 我清空的要清空；對方新填的要留著
  assert.deepStrictEqual(merge({ a: '一' }, { a: '' }, { a: '一', c: '三' }), { a: '', c: '三' });
  // 我沒動過，就完全是最新的
  assert.deepStrictEqual(merge(base, base, { a: '新' }), { a: '新' });
  // 固定列的表格：不同列各自保留
  assert.deepStrictEqual(merge({ r: { 0: { m: '' } } }, { r: { 0: { m: '我' } } }, { r: { 0: { m: '' }, 1: { m: '他' } } }), { r: { 0: { m: '我' }, 1: { m: '他' } } });
});

test('兩個人改到同一張可加列的表格', { skip: !ts }, async () => {
  const { merge } = await import('../web/src/lib/merge.ts');
  const m = (b, x, y) => merge({ t: b }, { t: x }, { t: y }).t;
  const A = { _id: 'a', w: '甲' }, B = { _id: 'b', w: '乙' }, C = { _id: 'c', w: '丙' }, D = { _id: 'd', w: '丁' };
  assert.deepStrictEqual(m([A, B], [A, B, C], [A, B, D]), [A, B, D, C]);
  assert.deepStrictEqual(m([A, B], [{ ...A, w: '甲二' }, B], [A, { ...B, w: '乙二' }]), [{ _id: 'a', w: '甲二' }, { _id: 'b', w: '乙二' }]);
  // 我刪掉的：對方沒改就刪，改過就留著；對方刪掉的也一樣
  assert.deepStrictEqual(m([A, B], [B], [A, B, C]), [B, C]);
  assert.deepStrictEqual(m([A, B], [B], [{ ...A, w: '甲二' }, B]), [{ ...A, w: '甲二' }, B]);
  assert.deepStrictEqual(m([A, B], [A, B, C], [B]), [B, C]);
  assert.deepStrictEqual(m([A, B], [{ ...A, w: '甲二' }, B], [B]), [B, { ...A, w: '甲二' }]);
  // 一開始是空的，兩邊各加一列：兩列都要在
  assert.deepStrictEqual(m(undefined, [{ w: '我' }], [{ _id: 'n1', w: '他' }]), [{ _id: 'n1', w: '他' }, { w: '我' }]);
  // 舊紀錄沒有代號，兩邊各補各的：照順序對，代號用後端的
  assert.deepStrictEqual(m([{ w: '甲' }, { w: '乙' }], [{ _id: 'x1', w: '甲二' }, { _id: 'x2', w: '乙' }], [{ _id: 'n1', w: '甲' }, { _id: 'n2', w: '乙二' }]),
    [{ _id: 'n1', w: '甲二' }, { _id: 'n2', w: '乙二' }].map(({ _id, w }) => ({ w, _id })));
  // 對方只是存了別的欄位，這張表順便補了代號：我改的、加的、刪的都照我的
  assert.deepStrictEqual(m([{ w: '甲' }], [{ w: '甲二' }, { w: '乙' }], [{ _id: 'n1', w: '甲' }]), [{ w: '甲二' }, { w: '乙' }]);
  assert.deepStrictEqual(m([{ w: '甲' }], [], [{ _id: 'n1', w: '甲' }]), []);
  // 附件認 id
  const f = id => ({ id, name: id, url: id });
  assert.deepStrictEqual(m([f('1')], [f('1'), f('2')], [f('1'), f('3')]), [f('1'), f('3'), f('2')]);
});

test('職位權限：換成最新的一份時，還沒存的勾選留著，上下層一起動', { skip: skipAll }, async () => {
  const { samplePerms, rebaseGrant, togglePerm } = await import('../web/src/api/perms.ts');
  const from = samplePerms(), to = samplePerms(), R = '填寫者';
  const flip = (p, g, r, k, on) => ({ ...g, [r]: togglePerm(p.items, g[r], k, on).next });
  const has = (g, r, k) => g[r].includes(k);
  const mine = flip(from, from.grant, R, 'forms.fillAll', true);
  to.grant = flip(to, to.grant, '副主任', 'overview.view', true);
  const out = rebaseGrant(from, mine, to);
  assert.ok(has(out, R, 'forms.fillAll') && has(out, R, 'forms.viewAll') && has(out, '副主任', 'overview.view'));
  // 我沒動過就和最新的一樣
  assert.deepStrictEqual(rebaseGrant(from, from.grant, to), to.grant);
  // 我關掉上層、對方剛好打開下層：下層也要一起關，後端才收
  const off = flip(from, from.grant, '副主任', 'review.do', false);
  const to2 = samplePerms(); to2.grant = flip(to2, to2.grant, '副主任', 'review.check', true);
  assert.ok(!has(rebaseGrant(from, off, to2), '副主任', 'review.check'));
});

test('上一步：同一格連續打字算一步，選字到一半不斷開，點選各算一步；退錯了可以重做', { skip: skipAll }, async () => {
  const { Steps } = await import('../web/src/lib/steps.ts');
  const s = new Steps(), a = { field: 'a', word: 0 };
  let cur = {}, t = 0;
  const type = (patch, by, wait = 100) => { t += wait; const next = { ...cur, ...patch }; s.add(cur, next, by, t); cur = next; };
  type({ a: '一' }, a); type({ a: '一二' }, a); type({ a: '一二三' }, a);
  type({ a: '一二三四' }, a, 5000);
  type({ a: '一二三四ㄨ' }, { field: 'a', word: 1 }, 5000); type({ a: '一二三四五' }, { field: 'a', word: 1 }, 9000);
  type({ a: '一二三四五ㄌ' }, { field: 'a', word: 2 }, 5000); type({ a: '一二三四五六' }, { field: 'a', word: 2 }, 9000);
  type({ b: '是' }, null); type({ b: '否' }, null);
  type({ c: 'x' }, { field: 'c', word: 0 }); type({ c: '' }, { field: 'c', word: 0 });
  const seen = [];
  for (let out; (out = s.back(cur)); cur = out) seen.push(out);
  assert.deepStrictEqual(seen, [{ a: '一二三四五六', b: '是', c: '' }, { a: '一二三四五六', c: '' }, { a: '一二三四五', c: '' }, { a: '一二三四', c: '' }, { a: '一二三', c: '' }, { c: '' }]);
  assert.strictEqual(s.size, 0);
  assert.strictEqual(s.more, 6);
  cur = s.again(cur);
  assert.strictEqual(cur.a, '一二三');
  type({ a: '一二三!' }, a, 1);
  assert.deepStrictEqual([s.more, s.size], [0, 2], '又打了新的就不能重做；重做之後打的字是新的一步');
});

test('上一步：中間存過草稿，只改回那一步的格子，後端補的列代號和別的格子留著', { skip: skipAll }, async () => {
  const { Steps } = await import('../web/src/lib/steps.ts');
  const s = new Steps(), rows = [{ _id: 'r1', x: '甲' }];
  s.add({ rows }, { rows: [...rows, { x: '乙' }] });
  s.add({ rows: [...rows, { x: '乙' }] }, { rows: [...rows, { x: '丙' }] });
  const saved = { rows: [...rows, { _id: 'r2', x: '丙' }], note: '後端補的' };
  assert.deepStrictEqual(s.back(saved), { rows: [...rows, { _id: 'r2', x: '乙' }], note: '後端補的' });
});

test('常用的退回原因：按一下加上，再按一次拿掉，自己打的字留著', { skip: skipAll }, async () => {
  const { WHYS, flipWhy, hasWhy } = await flow();
  let why = flipWhy('', WHYS[0]);
  assert.strictEqual(why, '有漏填');
  why = flipWhy(why, WHYS[3]);
  assert.strictEqual(why, '有漏填、請補說明');
  assert.strictEqual(flipWhy(why, WHYS[0]), '請補說明');
  assert.strictEqual(flipWhy(flipWhy('簽名沒簽 ', WHYS[0]), WHYS[0]), '簽名沒簽');
  assert.strictEqual(hasWhy('第三欄有漏填', WHYS[0]), false);
});

test('哪些算異常：前端和後端每一張表算出來的都一樣', { skip: skipAll }, async () => {
  const { badItems } = await import('../web/src/schemas/formSchema.ts');
  const { load, FORMS, STAFF } = require('./harness');
  const back = load({ '表單清單': FORMS, '員工': STAFF });
  const master = require('../forms/表單欄位總表.json');
  let hit = 0;
  Object.entries(master['表單']).forEach(([no, f]) => {
    const s = { sections: f.sections.map(x => (typeof x === 'string' ? master['共用'][x] : x)) };
    // 0＝每一格都選第一個，1＝第二個，2＝最後一個
    [0, 1, 2].forEach(n => {
      const at = o => (o && o.length ? o[n === 2 ? o.length - 1 : Math.min(n, o.length - 1)] : '測試'), data = {};
      s.sections.flatMap(x => x.fields || []).forEach(fd => {
        const row = () => Object.fromEntries((fd.cols || []).map(c => [c.k, c.type === 'select' ? at(c.options) : '測試']));
        data[fd.k] = fd.type === 'checklist' ? Object.fromEntries((fd.items || []).map(i => [i.k, { v: at(fd.options || ['正常', '異常']), note: n ? '備註' : '' }]))
          : fd.type === 'table' ? (fd.rows && fd.rows.length ? fd.rows.map(row) : [row(), row()])
          : fd.type === 'multi' || fd.type === 'checks' ? [at(fd.options)] : at(fd.options);
      });
      const front = badItems(s, data);
      hit += front.length ? 1 : 0;
      assert.deepStrictEqual([...back.ctx.badItems_(s, data)], front, `第 ${no} 張 ${f.name}`);
    });
  });
  assert.ok(hit > 20, `有算出異常的太少（${hit}），資料可能沒有放進去`);
});
