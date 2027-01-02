/**
 * 還原：把操作紀錄裡的某一次修改改回修改前的樣子（管理 › 操作紀錄、填寫頁的「修改紀錄」）。
 *
 * 每次修改時 log_() 順便把「修改前」存進「還原資料」，操作紀錄那一列記著它的編號。
 *   - 只存有變的格子，所以只改回那一次改的，之後別人改的其他地方不受影響。
 *   - 同一格之後又被改過時，畫面會先提醒（later）。
 *   - 還原也是一次修改：一樣留紀錄，也可以再還原回來。
 *   - 需要的權限和原本做那件事一樣；送審、核可、退回這些狀態要改回去，要有「修改待複核、已核可的紀錄」。
 *   - 密碼、寄出的信、輸出的檔案不能還原，密碼也不會存進來。
 *
 * 「還原資料」只存在 Cloudflare（不抄到 Google 試算表），保留 UNDO_DAYS 天，由 worker/src/index.ts 的排程清掉。
 *
 * 類型：cells＝幾個格子（表單清單、指派、設定、員工的職務）；staff＝人員；staffDel＝刪除人員；perms＝職位權限；
 *       formAdd／formDel＝新增、刪除表單；rec＝存檔、送審、代修、審核；recNew／recDel＝開新的一份、刪除。
 */
var UNDO_SHEET = '還原資料';
var UNDO_HEAD = ['編號', '時間', '帳號', '姓名', '動作', '對象', '類型', '紀錄ID', '改了什麼', '還原自', '內容'];   // 內容要在最後一欄（shim.ts 分開存）
var UNDO_DAYS = 180;
var UNDO_: { id: string; text: string } | null = null;                  // 正在還原哪一筆：{id, text}。這時 log_() 記成「還原」

/** log_() 用：存下修改前的內容，回傳編號。存不下（內容太大）就回空字串，這一筆不能還原。 */
function putUndo_(action: string, target: string, u: Undo, text: (v: any, n?: number) => string) {
  var body = JSON.stringify(u.data), far = !!CAPTURE_ || !!cache_().off;      // Cloudflare 一格可以存比較多
  if (body.length > (far ? 400000 : CHUNK)) return '';
  var id = Utilities.getUuid().replace(/-/g, '');
  var row = [id, now_(), text(SESSION_ ? SESSION_.id : '', 100), text(SESSION_ ? SESSION_.name : '', 100), action, text(target, 300), u.type, u.rec || '',
             text(u.what, 300), UNDO_ ? UNDO_.id : '', body];
  if (CAPTURE_) CAPTURE_.append.push({ sheet: UNDO_SHEET, row: row });         // Google 端代為執行時：跟著回應送回 Cloudflare 存
  else table_(UNDO_SHEET, UNDO_HEAD).sh.appendRow(row);
  return id;
}

// ---------- 比對 ----------
/** 一列現在的內容：{標題: 值}。 */
function rowNow_(t: Table, row: number) {
  var v = t.sh.getRange(row, 1, 1, t.w).getValues()[0], o: Dict = {};
  t.head.forEach(function (h, i) { if (h && !(h in o)) o[h] = enc_(v[i] == null ? '' : v[i]); });
  return o;
}
function cellText_(v: Cell) { return str_(dec_(v)); }
function cellSum_(v: Cell) { return revOf_(cellText_(v)); }
/** 有變的格子：{欄: [原本的值, 改成的值的代號]}。 */
function cellDiff_(was: Dict, now: Dict, only: string[] | null) {
  var c: Dict = {};
  (only || Object.keys(now)).forEach(function (h) { if (h in now && cellText_(was[h]) !== cellText_(now[h])) c[h] = [was[h] == null ? '' : was[h], cellSum_(now[h])]; });
  return c;
}
/** 記著一列，改完再比對：var w = watch_(t, 列號); …寫入…; w() → {items: [{s, k, id, name, row, c}], lines: [文字]}，沒變是空的。 */
function watch_(t: Table, row: number) {
  var was = rowNow_(t, row);
  return function () {
    var now = rowNow_(t, row), c = cellDiff_(was, now, t.name === ASSIGN_SHEET ? ['填寫人', '審核人'] : null), out: { items: UndoItem[]; lines: string[] } = { items: [], lines: [] };
    if (Object.keys(c).length) out.items.push(itemOf_(t.name, row, now, c));
    Object.keys(c).forEach(function (h) { out.lines = out.lines.concat(cellLines_(t.name, t.name === SETTINGS_SHEET ? cellText_(now['項目']) : h, c[h][0], now[h], c, firstLine_(cellText_(now['表單名稱'])))); });
    return out;
  };
}
/** 幾個格子的修改 → log_() 的最後一個參數。perm＝還原時需要的權限；grants＝職務的權限跟著變了什麼（putDutyPerms_）。沒有改到東西回 null。 */
function cellsUndo_(perm: string, items: UndoItem[], grants?: any): Undo | null {
  if (!items.length && !grants) return null;
  var d: Dict = { perm: perm, items: items };
  if (grants) d.grants = grants;
  return { type: 'cells', data: d };
}
var UNDO_KEY: Dict<string> = { '表單清單': '序號', '指派': '表單序號', '設定': '項目' };
function itemOf_(sheet: string, row: number, now: Dict, c: Dict): UndoItem {
  return sheet === STAFF_SHEET ? { s: sheet, id: nid_(cellText_(now['帳號'])), name: cellText_(now['姓名']), row: row, c: c }
    : { s: sheet, k: cellText_(now[UNDO_KEY[sheet]]), name: firstLine_(cellText_(now['表單名稱'])), c: c };
}
/** 那一列現在在哪裡；已經不在了回 0。 */
function findItem_(t: Table, it: any) {
  var all = rows_(t), hit: any[];
  if (it.s !== STAFF_SHEET) hit = all.filter(function (r) { return str_(r[UNDO_KEY[it.s]]) === it.k; });
  else {
    all = all.filter(function (r) { return str_(r['在職']) !== GONE_; });
    hit = it.id ? all.filter(function (r) { return nid_(r['帳號']) === it.id; }) : [];
    if (!hit.length) hit = all.filter(function (r) { return str_(r['姓名']) === it.name && r._row === it.row; });
    if (!hit.length) { hit = all.filter(function (r) { return str_(r['姓名']) === it.name; }); if (hit.length > 1) hit = []; }
  }
  return hit[0] ? hit[0]._row : 0;
}

// ---------- 給人看的文字 ----------
var UNDO_LABEL: Dict<string> = { '表單名稱': '名稱', '評鑑項次': '項次', '督促協助單位': '督促單位', '啟用填寫': '開放填寫', '範本檔名': '範本', '排程間隔': '間隔',
                   '填寫人': '指定填寫人', '審核人': '指定審核人', '對應總表職稱': '職務', '對應總表職稱（建議）': '職務' };
/** 一格的變化寫成幾行「項目：「原本」→「改成」」。o＝這一列改掉的全部格子；name＝表單名稱。 */
function cellLines_(sheet: string, col: string, a: any, b: any, o: any, name?: string): string[] {
  if (sheet === FORMS_SHEET && col === '欄位設定') {
    var def = FORM_DEFS[name!] || FORM_DEFS[baseName_(name!)] || null;            // 空白＝用內建的填寫頁
    return schemaLines_(cellText_(a) || def, cellText_(b) || def);
  }
  if (col === '範本類型' || col === '範本檔ID' && '範本檔名' in o) return [];
  if (col === '範本檔ID') return [diffLine_('範本', '一個檔案', '同名的另一個檔案')];
  var show = function (v: Cell) { v = cellText_(v); return col === '啟用填寫' ? (v === '否' ? '否' : '是') : v; };
  var s = diffLine_(UNDO_LABEL[col] || col, show(a), show(b));
  return s ? [s] : [];
}
var FIELD_PROPS_: Dict<string> = { label: '名稱', type: '類型', req: '必填', off: '停用', options: '選項', items: '項目', cols: '表格欄', rows: '表格列', unit: '單位', hint: '說明', min: '最小', max: '最大',
                     int: '只能整數', digits: '只能數字', maxLen: '字數上限', pattern: '格式', patternMsg: '格式提示', show: '出現條件', auto: '自動帶入', multi: '可選多個' };
/** 兩份欄位設定差在哪裡。 */
function schemaLines_(a: any, b: any) {
  var read = function (s: any) {
    var out: { f: Dict; order: string[]; title: string } = { f: {}, order: [], title: '' };
    try { s = typeof s === 'string' ? JSON.parse(s || 'null') : s; } catch (e) { s = null; }
    ((s && s.sections) || []).forEach(function (sec: Section) {
      out.title += '|' + sec.title;
      (sec.fields || []).forEach(function (fd: Field) { out.f['k:' + fd.k] = fd; out.order.push(fd.k); });
    });
    return out;
  };
  var x = read(a), y = read(b);
  if (!x.order.length || !y.order.length) return [diffLine_('填寫頁', x.order.length ? x.order.length + ' 個欄位' : '沒有', y.order.length ? y.order.length + ' 個欄位' : '沒有')].filter(Boolean);
  var out: any[] = [], name = function (fd: any) { return '「' + String(fd.label || fd.text || fd.k).slice(0, 30) + '」'; };
  var val = function (v: any) {
    if (v === true) return '是';
    if (v === false) return '否';
    return v instanceof Array ? v.map(function (i) { return i && typeof i === 'object' ? i.label || i.k : i; }) : v;
  };
  var add = function (label: string, p: any, q: any) { var s = diffLine_(label, p, q); if (s) out.push(s); };
  Object.keys(x.f).forEach(function (k) { if (!y.f[k]) add('欄位' + name(x.f[k]), '有', '沒有'); });
  Object.keys(y.f).forEach(function (k) {
    var p = x.f[k], q = y.f[k], n = out.length;
    if (!p) return add('欄位' + name(q), '沒有', '有');
    if (JSON.stringify(p) === JSON.stringify(q)) return;
    Object.keys(FIELD_PROPS_).forEach(function (h) {
      var bool = typeof p[h] === 'boolean' || typeof q[h] === 'boolean';
      add('欄位' + name(p) + '的' + FIELD_PROPS_[h], val(bool ? !!p[h] : p[h]), val(bool ? !!q[h] : q[h]));
    });
    if (out.length === n) add('欄位' + name(p), '細部設定', '另一種細部設定');
  });
  if (!out.length && x.order.join() !== y.order.join()) add('欄位順序', x.order.length + ' 欄', '另一種順序');
  if (x.title !== y.title) add('區段', x.title.slice(1).split('|').join('、'), y.title.slice(1).split('|').join('、'));
  return out;
}

// ---------- 填寫紀錄 ----------
function sameVal_(a: any, b: any) { var n = function (v: any) { return JSON.stringify(v == null || v === '' ? '' : v); }; return n(a) === n(b); }
/** 內容的代號：和欄位的先後順序無關。 */
function dataSum_(d: RecData) { return revOf_(Object.keys(d).sort().map(function (k) { return [k, d[k]]; })); }
function labelsOf_(schema: Schema | null, keys: string[]) {
  var out: any[] = [];
  ((schema && schema.sections) || []).forEach(function (s) { (s.fields || []).forEach(function (fd) { if (keys.indexOf(fd.k) >= 0) out.push(fd.label || fd.k); }); });
  return out.length > 5 ? out.slice(0, 5).join('、') + ' 等 ' + out.length + ' 項' : out.join('、');
}
var REC_AUTO = ['更新時間', '摘要', '歷程', 'json', 'base'];       // 每次都會跟著變，不用記
/** 一次存檔或審核改了什麼。row＝改之前的那一列（rowNow_），data 沒給＝內容沒動。沒有變回 null。 */
function recUndo_(f: Form, r: Rec, row: Dict, fields: any, was?: any, data?: RecData): Undo | null {
  var d: Dict = { id: r.id, no: r.no, was: {}, now: {}, cells: {} }, keys: string[] = [];
  Object.keys(fields).forEach(function (k) {
    if (REC_AUTO.indexOf(k) < 0 && cellText_(row[k]) !== cellText_(fields[k])) d.cells[k] = [cellText_(row[k]), cellText_(fields[k])];
  });
  if (data) Object.keys(Object.assign({}, was, data)).forEach(function (k) {
    if (sameVal_(was[k], data[k])) return;
    d.was[k] = was[k] == null ? null : was[k]; d.now[k] = revOf_(data[k] == null ? '' : data[k]);
    keys.push(k);
  });
  if (fields.base != null && fields.base !== (r._base || '')) d.base = baseOf_(r);
  if (!keys.length && !Object.keys(d.cells).length) return null;
  var st = d.cells['狀態'], what = labelsOf_(f.schema, keys);
  return { type: 'rec', rec: r.id, what: [st ? (st[0] || '草稿') + '→' + st[1] : '', what ? '改了 ' + what : ''].filter(Boolean).join('，'), data: d };
}
/** 刪掉一份，回傳可以救回來的內容。 */
function dropRec_(r: Rec): Undo {
  var t = recTable_(), row = rowNow_(t, r.row), broken = false;
  loadBig_(r);
  try { JSON.parse(r._json || '{}'); } catch (e) { broken = true; }
  REC_BIG.forEach(function (c) { delete row[c]; });
  t.sh.deleteRow(r.row);
  MEMO_.recs = null;
  return { type: 'recDel', rec: r.id, what: '刪除整份', data: { id: r.id, no: r.no, row: row, json: broken ? r._json : dataOf_(r), base: baseOf_(r) } };
}

// ---------- 還原 ----------
function undoRow_(id: string): UndoRow {
  var r = rows_(table_(UNDO_SHEET, UNDO_HEAD)).filter(function (x) { return str_(x['編號']) === String(id || '-'); })[0], d = null;
  if (r) try { d = JSON.parse(r['內容']); } catch (e) {}
  if (!d) throw new Error('undo_old');
  return { id: str_(r['編號']), at: str_(r['時間']), by: str_(r['姓名']) || str_(r['帳號']), act: str_(r['動作']), target: str_(r['對象']), type: str_(r['類型']), d: d };
}
/**
 * 這一筆還原起來會怎樣：
 *   lines [{text, later}]  會改回什麼（later＝這一格之後又被改過）
 *   notes                  另外要讓人知道的
 *   why                    不能還原的原因（錯誤碼），可以的話是空字串
 *   state                  現在的樣子，確認時要和看到的一樣
 *   go()                   真的去改
 */
function undoPlan_(u: UndoRow) {
  var p: Plan = { lines: [], notes: [], why: '', state: '', go: null }, d = u.d;
  var gone = function (code: string) { p.why = code; return p; };
  if (u.type === 'cells') { need_(d.perm); planCells_(p, u, d.items); }
  else if (u.type === 'staff') { need_('staff.edit'); planStaff_(p, u, d); }
  else if (u.type === 'staffDel') { need_('staff.edit'); planBack_(p, u, d); }
  else if (u.type === 'perms') { need_('perms.manage'); planPerms_(p, d.roles); }
  else if (u.type === 'formAdd') {
    need_('forms.delete');
    var f = forms_().filter(function (x) { return x.no === d.no; })[0];
    if (!f) return gone('undo_gone');
    if (recRows_().some(function (r) { return r.no === d.no; })) return gone('has_records');
    p.lines.push({ text: diffLine_('表單「' + f.name + '」', '有', '刪掉') });
    p.go = function () { dropForm_(f); };
  } else if (u.type === 'formDel') {
    need_('forms.delete');
    if (forms_().some(function (x) { return x.no === d.no; })) return gone('undo_taken');
    p.lines.push({ text: diffLine_('表單「' + firstLine_(cellText_(d.row['表單名稱'])) + '」', '已刪除', '加回來') });
    p.go = function () { backForm_(u, d); };
  } else planRec_(p, u, d);
  if (!p.why && !p.lines.length) p.why = 'undo_same';
  return p;
}
/** 一個職務在職位權限頁上的樣子。 */
function permText_(o: Dict<boolean> | null) {
  if (!o) return '沒有加到職位權限';
  return PERMS_.filter(function (x) { return o[x.key] === true; }).map(function (x) { return x.label; }).join('、') || '還沒有勾';
}
function planCells_(p: Plan, u: UndoRow, items: any[]) {
  var titles: string[] = [], grants: Dict = {}, over = permOverrides_(), todo: [Table, number, Dict][] = [], many = items.length > 1 && items.some(function (it) { return it.name && it.name !== items[0].name; });
  items.forEach(function (it) {
    var t = table_(it.s, []), row = findItem_(t, it);
    if (!row) { p.notes.push('「' + (it.name || it.k) + '」已經不在了，這部分不會改回。'); return; }
    var now = rowNow_(t, row), back: Dict = {};
    Object.keys(it.c).forEach(function (h) {
      if (!t.col[h] || cellText_(now[h]) === cellText_(it.c[h][0])) return;
      if (it.s === SETTINGS_SHEET && /ID$/.test(it.k) && cellText_(it.c[h][0]) === '') {        // Google 端不收空白的資料夾代號（Sync.ts 的 keepOwn_）
        p.notes.push('「' + it.k + '」原本是空白，要清掉請到系統設定頁。');
        return;
      }
      back[h] = it.c[h][0];
      if (it.s === STAFF_SHEET) {                                                              // 換掉的職務可能帶有權限
        var a = splitTitles_(cellText_(now[h])), b = splitTitles_(cellText_(back[h]));
        titles = titles.concat(a.concat(b).filter(function (x) { return a.indexOf(x) < 0 || b.indexOf(x) < 0; }));
      }
    });
    Object.keys(back).forEach(function (h) {
      var later = cellSum_(now[h]) !== it.c[h][1];
      cellLines_(it.s, it.s === SETTINGS_SHEET ? it.k : h, now[h], back[h], back, it.name).forEach(function (s) { p.lines.push({ text: (many ? it.name + '的' : '') + s, later: later }); });
    });
    p.state += cellSum_(JSON.stringify(Object.keys(back).map(function (h) { return now[h]; })));
    if (Object.keys(back).length) todo.push([t, row, back]);
    if (it.s === SETTINGS_SHEET && it.k === '每日提醒時間' && Object.keys(back).length) p.retime = true;
  });
  Object.keys(u.d.grants || {}).forEach(function (k) {
    var now = own_(over, k), to = u.d.grants[k][0];
    if (JSON.stringify(now) === JSON.stringify(to)) return;
    grants[k] = to;
    p.lines.push({ text: diffLine_(k + '的權限', permText_(now as any), permText_(to)), later: revOf_(now) !== u.d.grants[k][1] });
    p.state += revOf_(now);
    if (!isTop_() && PERMS_.some(function (x) { return (now && (now as Dict)[x.key] === true || to && to[x.key] === true) && !can_(x.key); })) p.why = 'duty_perm';
  });
  var gr = Object.keys(grants).length;
  if (!isTop_() && hasMore_(titles.map(dutyKey_))) p.why = 'duty_perm';
  if (!todo.length && !gr && p.notes.length) p.why = 'undo_gone';
  p.go = function () {
    var done: any[] = [], was = gr ? putDutyPerms_(grants) : null;
    todo.forEach(function (x) {
      var w = watch_(x[0], x[1]);
      Object.keys(x[2]).forEach(function (h) { x[0].sh.getRange(x[1], x[0].col[h]).setNumberFormat('@').setValue(dec_(x[2][h])); });
      done = done.concat(w().items);
    });
    MEMO_ = {};
    log_(u.act, u.target, p.lines.map(function (x) { return x.text; }).join('；'), cellsUndo_(u.d.perm, done, was));
  };
}
var STAFF_UNDO = ['姓名', '職稱', '部門', '院區', '帳號', '系統職位', 'Email', '在職', '對應總表職稱', '對應總表職稱（建議）'];
function planStaff_(p: Plan, _u: UndoRow, d: any) {
  var t = staffTable_(), row = findItem_(t, d);
  if (!row) { p.why = 'undo_gone'; return; }
  var cur = staff_().filter(function (a) { return a.row === row; })[0];
  if (cur) needRank_(cur);
  var now = rowNow_(t, row), back: Dict = {}, val = function (h: string) { return cellText_(h in back ? back[h] : now[h]); };
  Object.keys(d.c).forEach(function (h) {
    if (cellText_(now[h]) === cellText_(d.c[h][0])) return;
    back[h] = d.c[h][0];
    var show = function (v: Cell) { return h === '在職' ? (ON_RE.test(cellText_(v)) ? '是' : '否') : v; };
    cellLines_(STAFF_SHEET, h, show(now[h]), show(back[h]), back)
      .forEach(function (s) { p.lines.push({ text: s, later: cellSum_(now[h]) !== d.c[h][1] }); });
  });
  if (d.made) p.notes.push('不會刪掉這個人，只會改成不在職，不能登入。');
  if (d.pw) p.notes.push('密碼不會改回，需要的話請另外重設。');
  p.state = revOf_(now);
  p.go = function () {
    var o: Dict = { row: row, id: val('帳號'), name: val('姓名'), title: val('職稱'), dept: val('部門'), campus: val('院區'), email: val('Email'),
              roles: parseRoles_(val('系統職位')), on: ON_RE.test(val('在職')) };
    ['對應總表職稱', '對應總表職稱（建議）'].forEach(function (h) { if (h in back) o.titles = cellText_(back[h]); });
    saveAccount(o);                                   // 職位高低、最後一位系統管理員、帳號重複這些檢查都在裡面
  };
}
/** 把刪除的人加回原本那一列，指定他填寫、審核的表單也放回去。 */
function planBack_(p: Plan, u: UndoRow, d: any) {
  var t = staffTable_(), val = function (h: string) { return cellText_(d.cells[h]); }, id = nid_(val('帳號')), name = val('姓名');
  var titles = splitTitles_(val(dutyKeyOf_(d.cells))), same = id ? acctOf_(id) : staffByName_(name);
  if (same) { p.why = same.name === name ? 'undo_here' : 'dup_id'; return; }
  if (d.used) need_('staff.password');                                         // 和刪除時一樣
  if (titles.length) { need_('duties.manage'); checkDuty_(titles); }
  checkNewRoles_(parseRoles_(val('系統職位') || val('建議系統職位')), []);
  var now = d.row <= t.sh.getLastRow() ? rowNow_(t, d.row) : {}, todo: [Table, number, string, Cell][] = [];
  var mine = cellText_(now['在職']) === GONE_ && (!cellText_(now['姓名']) || cellText_(now['姓名']) === name);      // 試算表上可能有人動過
  p.lines.push({ text: diffLine_('人員「' + name + '」', '已刪除', '加回來') });
  d.items.forEach(function (it: any) {
    var at = table_(it.s, []), row = findItem_(at, it), cell = row ? rowNow_(at, row) : {};
    Object.keys(it.c).forEach(function (h) {
      if (!row || cellSum_(cell[h]) !== it.c[h][1]) { p.notes.push('「' + it.name + '」的指定人員之後改過了，維持現在的。'); return; }
      p.lines.push({ text: it.name + '的' + diffLine_(UNDO_LABEL[h], cellText_(cell[h]), cellText_(it.c[h][0])) });
      todo.push([at, row, h, it.c[h][0]]);
    });
  });
  if (d.pw) p.notes.push('密碼沒有留下來，要重新設定。');
  p.state = revOf_(now);
  p.go = function () {
    var row = mine ? d.row : newRow_(t.sh), on = d.cells['在職'];
    t.sh.getRange(row, 1, 1, t.w).setNumberFormat('@').setValues([t.head.map(function (h) { return h && d.cells[h] != null ? dec_(d.cells[h]) : ''; })]);
    todo.forEach(function (x) { x[0].sh.getRange(x[1], x[0].col[x[2]]).setNumberFormat('@').setValue(dec_(x[3])); });
    MEMO_ = {};
    log_(u.act, u.target, '加回名單', { type: 'staff', data: { s: STAFF_SHEET, id: id, name: name, row: row, made: true, c: { '在職': ['否', cellSum_(on)] } } });
  };
}
function planPerms_(p: Plan, roles: Grants) {
  var g = grants_(), grant: Dict = {};
  Object.keys(roles).forEach(function (role) {
    if (!own_(g, role)) return;                       // 職務之後可能改名或移除了
    var on: Dict = {}, touched = false;
    PERMS_.forEach(function (x) {
      if (x.locked) return;
      on[x.key] = g[role][x.key];
      var to = roles[role][x.key];
      if (typeof to !== 'boolean' || to === on[x.key]) return;
      p.lines.push({ text: diffLine_(role + '：' + x.label, on[x.key] ? '開' : '關', to ? '開' : '關') });
      on[x.key] = to; touched = true;
    });
    if (touched) grant[role] = Object.keys(on).filter(function (k) { return on[k]; });
  });
  p.state = permsRev_();
  p.go = function () { savePerms({ rev: permsRev_(), grant: grant }); };
}
function planRec_(p: Plan, u: UndoRow, d: any) {
  var f = forms_().filter(function (x) { return x.no === d.no; })[0], r = recOf_(d.id);
  if (!f || !f.schema) { p.why = 'no_form'; return; }
  if (!canSee_(f) || r && !canSeeRec_(f, r)) throw new Error('forbidden');
  if (u.type === 'recDel') {
    var cyc = cellText_(d.row['週期']), lb = cellText_(d.row['期別']).replace(/^'/, '');
    var was = { campus: cellText_(d.row['院區'] || ''), by: cellText_(d.row['填寫人帳號']), byName: cellText_(d.row['填寫人']) };
    if (!can_('records.deleteAny') || !myCampus_(was)) throw new Error('forbidden');
    if (r) p.why = 'undo_same';
    else if (isFixedCycle_(cyc) && recFor_(d.no, cyc, lb, campusOf_(was))) p.why = 'undo_period';
    p.lines.push({ text: diffLine_('整份紀錄', '已刪除', '救回來（' + cellText_(d.row['狀態']) + '，' + cellText_(d.row['填寫人']) + '填寫）') });
    p.go = function () {
      var t = recTable_(), o = Object.assign({}, d.row, { json: typeof d.json === 'string' ? d.json : JSON.stringify(d.json), base: d.base ? JSON.stringify(d.base) : '' });
      Object.keys(d.row).forEach(function (h) { o[h] = cellText_(d.row[h]); });
      var h0 = []; try { h0 = JSON.parse(o['歷程'] || '[]'); } catch (e) {}
      o['歷程'] = pushHistory_({ history: h0 }, undoHist_([])); o['更新時間'] = now_();
      writeRec_(newRow_(t.sh), o);
      MEMO_ = {};
      log_(u.act, u.target, '', { type: 'recNew', rec: d.id, what: '救回整份', data: { id: d.id, no: d.no, sum: dataSum_(recOf_(d.id) ? dataOf_(recOf_(d.id)) : {}), st: o['狀態'] } });
    };
    return;
  }
  if (!r) { p.why = 'undo_rec_gone'; return; }
  p.state = recRev_(r);
  var cur = dataOf_(r);
  if (u.type === 'recNew') {
    if (!canDelete_(r) && !can_('records.editAny')) throw new Error('forbidden');
    if (dataSum_(cur) !== d.sum || r.status !== d.st) { p.why = 'undo_newer'; return; }
    p.lines.push({ text: diffLine_('整份紀錄', '有', '刪掉') });
    p.notes.push('刪掉之後，還是可以從操作紀錄再救回來。');
    p.go = function () { log_(u.act, u.target, '', dropRec_(r)); };
    return;
  }
  // 狀態和審核人這些要一起改回；之後又送審或審核過就不動
  var row = rowNow_(recTable_(), r.row), st = d.cells['狀態'], keys = Object.keys(d.cells), fields: Dict = {};
  var still = keys.every(function (k) { return cellText_(row[k]) === d.cells[k][1]; });
  if (st && !can_('records.editAny')) throw new Error('forbidden');
  if (still) keys.forEach(function (k) { fields[k] = d.cells[k][0]; });
  else if (st) {
    if (!Object.keys(d.was).length) { p.why = 'undo_newer'; return; }
    p.notes.push('之後又送審或審核過，所以狀態維持「' + r.status + '」，只改回內容。');
  }
  if (!st && !(canEdit_(f, r) && !isLocked_(r.status) || (r.status === ST.sub || r.status === ST.chk) && canCoedit_(f, r))) throw new Error(isLocked_(r.status) ? 'locked_rec' : 'forbidden');
  if (fields['狀態'] != null) p.lines.push({ text: diffLine_('狀態', r.status, fields['狀態']) });
  ['填寫人', '期別'].forEach(function (k) { if (fields[k] != null) { var s = diffLine_(k, cellText_(row[k]), fields[k]); if (s) p.lines.push({ text: s }); } });
  var next = JSON.parse(JSON.stringify(cur)), known: Dict = {}, lost = 0;
  f.schema.sections.forEach(function (s: any) { (s.fields || []).forEach(function (fd: Field) { known['k:' + fd.k] = fd; }); });
  Object.keys(d.was).forEach(function (k) {
    var fd = known['k:' + k];
    if (!fd) { lost++; return; }
    var to = d.was[k];
    if (sameVal_(cur[k], to)) return;
    if (to == null) delete next[k]; else next[k] = to;
    var a: Dict = {}, b: Dict = {}; a[k] = cur[k]; b[k] = to;
    var later = revOf_(cur[k] == null ? '' : cur[k]) !== d.now[k];
    diffData_({ sections: [{ fields: [fd] }] }, a, b).forEach(function (s) { p.lines.push({ text: s, later: later }); });
  });
  if (lost) p.notes.push('有 ' + lost + ' 個欄位已經從表單拿掉，不會改回。');
  var status = fields['狀態'] != null ? fields['狀態'] : r.status;
  if (status === ST.sub || status === ST.chk || status === ST.ok) {
    var had = missing_(f.schema, cur), miss = missing_(f.schema, next).filter(function (x) { return had.indexOf(x) < 0; });
    if (miss.length) p.why = 'undo_missing:' + miss.join('、');
  }
  p.go = function () {
    next = addRowIds_(f.schema, next);
    var diffs = p.lines.map(function (x) { return x.text; });
    if (diffs.length > DIFF_MAX) diffs = diffs.slice(0, DIFF_MAX).concat(['另外還有 ' + (diffs.length - DIFF_MAX) + ' 處']);
    Object.assign(fields, { json: JSON.stringify(next), '摘要': summaryOf_(f.schema, next), '更新時間': now_(), '歷程': pushHistory_(r, undoHist_(diffs)) });
    if (still && 'base' in d) fields.base = d.base ? JSON.stringify(d.base) : '';
    var undo = recUndo_(f, r, row, fields, cur, next);
    writeRec_(r.row, fields);
    MEMO_.recs = null;
    log_(u.act, u.target, undo ? undo.what : '', undo);
  };
}
function undoHist_(diffs: string[]) { return { at: now_(), by: SESSION_.name, role: SESSION_.role, act: '還原', msg: UNDO_ ? UNDO_.text : '', diffs: diffs }; }

/** 還原之前先看：會改回什麼、能不能還原。 */
function undoInfo(id: string) {
  guard_('undoInfo');
  var u = undoRow_(id), p = undoPlan_(u);
  return { id: u.id, at: u.at, by: u.by, act: u.act, target: u.target, lines: p.why ? [] : p.lines.slice(0, DIFF_MAX).map(function (x) { return { text: x.text, later: !!x.later }; }),
           more: p.why ? 0 : Math.max(0, p.lines.length - DIFF_MAX), notes: p.notes, why: p.why ? fail_(new Error(p.why)).msg : '', rev: planRev_(u, p) };
}
function planRev_(u: UndoRow, p: Plan) { return revOf_([u.id, p.why, p.state, p.lines]); }
/** 還原：o.id、o.rev（undoInfo 給的；看過之後又有人改就回 conflict）。 */
function undoChange(o: Input) {
  guard_('undoChange');
  o = o || {};
  if (!o.rev) throw new Error('bad_request');
  return withLock_(function () {
    MEMO_ = {};
    var u = undoRow_(o.id), p = undoPlan_(u);
    checkRev_(o.rev, planRev_(u, p));
    if (p.why) throw new Error(p.why);
    UNDO_ = { id: u.id, text: '改回 ' + u.by + ' ' + u.at.slice(0, 16) + ' 的「' + u.act + '」' };
    try { p.go!(); } finally { UNDO_ = null; }
    MEMO_ = {};
    return { ok: true, retime: !!p.retime };         // retime：提醒時間改了，要再叫一次 installTriggers
  });
}
/** 填寫頁的「修改紀錄」：這一份每次改了什麼，最近的在前。 */
function recordChanges(id: string) {
  guard_('recordChanges');
  var r = recOf_(id);
  if (!r) throw new Error('no_rec');
  var f = formOf_(r.no);
  if (!canSeeRec_(f, r)) throw new Error('forbidden');
  var all = can_('records.editAny') && myCampus_(r), edit = canEdit_(f, r) && !isLocked_(r.status) || (r.status === ST.sub || r.status === ST.chk) && canCoedit_(f, r);
  var list = rows_(table_(UNDO_SHEET, UNDO_HEAD)).filter(function (x) { return str_(x['紀錄ID']) === r.id && str_(x['類型']) !== 'recDel'; }).reverse().slice(0, 50);
  var off = undone_(list.map(function (x) { return [str_(x['編號']), str_(x['還原自'])]; }));
  return list.map(function (x) {
    var what = str_(x['改了什麼']), type = str_(x['類型']);
    return { id: str_(x['編號']), at: str_(x['時間']), by: str_(x['姓名']), act: str_(x['動作']), what: what, done: !!off[str_(x['編號'])],
             can: type === 'recNew' ? canDelete_(r) : /^(草稿|送審|待複核|核可|退回)→/.test(what) ? all : edit };
  });
}
/** 哪些已經還原過。list＝[[編號, 還原自]]，最近的在前；還原又被還原的不算。 */
function undone_(list: any[]) {
  var off: Dict = {};
  list.forEach(function (x) { if (x[1] && !off[x[0] || '-']) off[x[1]] = 1; });
  return off;
}

// ---------- Google 端的程式比較舊時 ----------
var FILL_ACT: Dict<string> = { saveSettings: '設定', uploadTemplate: '上傳範本', saveFormConfig: '表單設定' };
/**
 * 系統設定和範本由 Google 端執行，那邊的程式要按「一鍵更新」才會換新；還沒換的不會帶回還原資料。
 * Cloudflare 比對前後的內容自己補上。was、now＝{工作表: 整張表}；ops＝Google 送回的操作紀錄。
 */
function fillUndo_(fn: string, o: any, was: any, now: any, ops: Op[]) {
  var log = (((ops[0] || {}) as any).rows || []).filter(function (r: any) { return r[3] === FILL_ACT[fn]; })[0];
  if (!log || log[6] || !o) return ops;
  var items: any[] = [], lines: string[] = [];
  var row = function (grid: Grid, id: string) {
    var out: Dict = {}, hit = (grid || []).filter(function (r, i) { return i && cellText_(r[0]) === String(id); })[0];
    if (hit) grid[0].forEach(function (h, i) { h = String(h).replace(/\s+/g, ''); if (h && !(h in out)) out[h] = hit[i] == null ? '' : hit[i]; });
    return out;
  };
  var add = function (sheet: string, id: string, only: string[] | null) {
    var a = row(was[sheet], id), b = row(now[sheet], id), c = cellDiff_(a, b, only);
    if (!Object.keys(c).length) return;
    items.push(itemOf_(sheet, 0, b, c));
    Object.keys(c).forEach(function (h) { lines = lines.concat(cellLines_(sheet, sheet === SETTINGS_SHEET ? id : h, c[h][0], b[h], c, firstLine_(cellText_(b['表單名稱'])))); });
  };
  // 只看這次送出的項目：等 Google 回應的幾秒裡，別人改的不能算進來
  if (fn === 'saveSettings') SETTING_EDITABLE.forEach(function (k) { if (o[k] != null) add(SETTINGS_SHEET, k, ['值']); });
  else add(FORMS_SHEET, o.no, fn === 'uploadTemplate' ? ['範本檔ID', '範本檔名', '範本類型', '欄位設定', '啟用填寫'] : null);
  if (fn === 'saveFormConfig') add(ASSIGN_SHEET, o.no, ['填寫人', '審核人']);
  if (fn !== 'uploadTemplate') log[5] = lines.join('；').slice(0, 2000) || '沒有改到東西';
  var undo = cellsUndo_(fn === 'saveSettings' ? 'settings.manage' : 'forms.manage', items);
  if (!undo) return ops;
  CAPTURE_ = { append: [] } as unknown as Capture;
  try { log[6] = putUndo_(log[3], log[4], undo, function (v: any, n?: number) { return String(v || '').slice(0, n); }); log[7] = ''; }
  finally { var got = CAPTURE_!.append; CAPTURE_ = null; }
  return ops.concat(got.map(function (x) { return { t: 'append', sheet: x.sheet, rows: [[x.row[0], log[0], log[1], log[2]].concat(x.row.slice(4))] }; }));
}

// ---------- 表單項次 ----------
/** 刪除一張表單（和它的指派）。能不能刪由呼叫的人先檢查。 */
function dropForm_(f: Form) {
  var t = table_(FORMS_SHEET, FORM_EXTRA), row = rowNow_(t, f.row), a = assignRows_()[f.no], as = null;
  t.sh.deleteRow(f.row);
  if (a && a._row) { var at = table_(ASSIGN_SHEET, ASSIGN_HEAD); as = rowNow_(at, a._row); at.sh.deleteRow(a._row); }
  log_('刪除表單項次', f.name, JSON.stringify({ no: f.no }), { type: 'formDel', data: { no: f.no, row: row, assign: as } });
  MEMO_ = {};
}
function backForm_(u: UndoRow, d: any) {
  [[FORMS_SHEET, FORM_EXTRA, d.row], [ASSIGN_SHEET, ASSIGN_HEAD, d.assign]].forEach(function (x) {
    if (!x[2]) return;
    var t = table_(x[0], x[1]), row = newRow_(t.sh);
    t.sh.getRange(row, 1, 1, t.w).setNumberFormat('@').setValues([t.head.map(function (h) { return h && x[2][h] != null ? dec_(x[2][h]) : ''; })]);
  });
  log_('新增表單項次', u.target, '', { type: 'formAdd', data: { no: d.no } });
}
