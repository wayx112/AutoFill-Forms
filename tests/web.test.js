// 前端的純函式。Node 要能直接讀 .ts（22.18 以上），舊版就略過
const test = require('node:test');
const assert = require('node:assert');

test('存草稿等回應時又填了別的：動過的欄位留著，其他用後端存好的', { skip: !process.features.typescript }, async () => {
  const { keepTyped } = await import('../web/src/features/record/keepTyped.ts');
  const rows = [{ room: '鳳梨房' }], sent = { a: '一', b: '二', rows };
  // 沒動過的欄位拿後端的（例如後端補上的列代號），動過的留著
  assert.deepStrictEqual(keepTyped(sent, { ...sent, a: '一，又補一句' }, { a: '一', b: '二', rows: [{ room: '鳳梨房', _id: 'r1' }] }),
    { a: '一，又補一句', b: '二', rows: [{ room: '鳳梨房', _id: 'r1' }] });
  // 新填的、清空的也算動過
  assert.deepStrictEqual(keepTyped(sent, { ...sent, b: '', c: '三' }, { a: '一', b: '二', rows }), { a: '一', b: '', c: '三', rows });
});
