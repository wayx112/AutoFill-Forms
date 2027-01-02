/**
 * 輸出：把填寫內容做成 Google 文件，再轉成 PDF 或 Word，存進雲端「例行表單輸出／評鑑項次／年度」。
 * 有綁範本（表單清單「範本檔ID」＝Google 文件）時，複製範本並把 {{欄位代碼}} 換成內容；
 * 沒有範本就用系統內建的統一格式。
 *
 * 範本佔位符：
 *   {{機構名稱}} {{院區}} {{表單名稱}} {{期別}} {{填寫人}} {{填寫日期}} {{審核人}} {{審核日期}} {{審核意見}}
 *   {{欄位代碼}}            單選／文字等：填入內容；複選用「、」連接
 *   {{欄位代碼:框}}         單選／複選：所有選項以 ■／□ 列出（仿紙本）
 *   {{檢查項目代碼.項目代碼}}   checklist 某一項的結果；{{….項目代碼.說明}} 該項說明
 *   表格：在範本表格裡放一列含 {{表格代碼.欄代碼}} 的「樣板列」，系統依資料逐列複製。
 */
var BOX_ON = '■', BOX_OFF = '□';

function folderByName_(parent: Folder, name: string) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function homeFolder_() {
  var parents = DriveApp.getFileById(ss_().getId()).getParents();
  return parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
}
function settingFolder_(key: string, name: string) {
  var id = setting_(key);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = folderByName_(homeFolder_(), name);
  saveSetting_(key, f.getId());
  return f;
}
function outFolder_(f: Form, label: string) {
  var root = settingFolder_('輸出資料夾ID', '例行表單輸出');
  var year = String(label || today_()).slice(0, 4);
  return folderByName_(folderByName_(root, f.item || '未分類'), year);
}

// ---------- 值轉文字 ----------
function boxes_(options: string[], v: Value) {
  var sel = v instanceof Array ? v : [v];
  return (options || []).map(function (o) { return (sel.indexOf(o) >= 0 ? BOX_ON : BOX_OFF) + o; }).join('  ');
}
function text_(fd: Field | Col, v: Value) {
  if (v == null || v === '') return '';
  if (fd.type === 'files') return (v || []).map(function (x: { name: string }) { return x.name; }).join('、');
  if (v instanceof Array) return v.join('、');
  if (typeof v === 'object') return '';
  return String(v) + (fd.unit ? ' ' + fd.unit : '');
}
function nameOf_(f: Form, r: Rec) { return [f.item, f.name, r.label, campusSuffix_(campusOf_(r))].filter(function (x) { return x; }).join('_').replace(/[\\\/:*?"<>|\n]/g, ' '); }

// ---------- 內建格式 ----------
function buildDoc_(f: Form, r: Rec, data: RecData, doc: GDoc) {
  var body = doc.getBody();
  body.setMarginTop(42).setMarginBottom(42).setMarginLeft(48).setMarginRight(48);
  var st: Dict = {};
  st[DocumentApp.Attribute.FONT_FAMILY] = 'Noto Sans TC';
  st[DocumentApp.Attribute.FONT_SIZE] = 11;
  body.setAttributes(st);
  var head = function (txt: string, size: number, bold: boolean) {
    var p = body.appendParagraph(txt).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    p.editAsText().setFontSize(size).setBold(!!bold);
    return p;
  };
  var orgParagraph = body.getParagraphs()[0];
  orgParagraph.setText(campusOrg_(campusOf_(r)));
  orgParagraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setFontSize(13).setBold(true);
  head(f.name, 18, true);
  var meta = [(isFixedCycle_(r.cycle) ? '期別：' : '日期：') + r.label];
  if (r.due && isFixedCycle_(r.cycle)) meta.push('應完成日：' + r.due);
  if (f.item) meta.push('評鑑項次：' + f.item);
  head(meta.join('　'), 10, false);

  exportSections_(body, f, data);

  var sp = body.appendParagraph('');
  sp.setSpacingBefore(12);
  var sign = body.appendTable([
    ['填寫人', r.byName || '', '日期', String(r.submitted || r.updated || '').slice(0, 10)],
    ['審核', r.status === ST.ok ? r.reviewer : '', '日期', r.status === ST.ok ? String(r.reviewed).slice(0, 10) : '']
  ]);
  sign.editAsText().setFontSize(10);
  if (r.comment) body.appendParagraph('審核意見：' + r.comment).editAsText().setFontSize(10);
  // 清掉 appendTable 後自動多出的空段落之外的格式
  return doc;
}

function exportSections_(body: GBody, f: Form, data: RecData) {
  (f.schema!.sections || []).forEach(function (sec) {
    var fields = (sec.fields || []).filter(function (fd) { return fd.type !== 'note' && shown_(fd, data); });
    if (!fields.length) return;
    var h = body.appendParagraph(sec.title!);
    h.editAsText().setFontSize(12).setBold(true);
    h.setSpacingBefore(10);
    var simple: any[] = [];
    var flush = function () {
      if (!simple.length) return;
      var t = body.appendTable(simple);
      for (var i = 0; i < t.getNumRows(); i++) {
        t.getRow(i).getCell(0).setWidth(130).editAsText().setBold(true);
        t.getRow(i).editAsText().setFontSize(10);
      }
      simple = [];
    };
    fields.forEach(function (fd) {
      var v = data[fd.k];
      if (fd.type === 'checklist') { flush(); checklistTable_(body, fd, v || {}); return; }
      if (fd.type === 'table') { flush(); gridTable_(body, fd, v); return; }
      var s = (fd.type === 'radio' || fd.type === 'checks') ? boxes_(fd.options!, v) : text_(fd, v);
      simple.push([fd.label, s || ' ']);
    });
    flush();
  });
}

function checklistTable_(body: GBody, fd: Field, v: Value) {
  var opts = fd.options || [];
  var rows = [['項目'].concat(opts).concat(['說明'])], lastG = '';
  (fd.items || []).forEach(function (it: any) {
    if (it.g && it.g !== lastG) { lastG = it.g; rows.push(['【' + it.g + '】'].concat(opts.map(function () { return ''; })).concat([''])); }
    var x = v[it.k] || {};
    rows.push([it.label].concat(opts.map(function (o) { return x.v === o ? BOX_ON : BOX_OFF; })).concat([x.note || '']));
  });
  var t = body.appendTable(rows);
  t.editAsText().setFontSize(9.5);
  t.getRow(0).editAsText().setBold(true);
  for (var i = 0; i < t.getNumRows(); i++) {
    t.getRow(i).getCell(0).setWidth(230);
    for (var j = 1; j <= opts.length; j++) {
      t.getRow(i).getCell(j).setWidth(44).getChild(0).asParagraph().setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    }
  }
}
function gridTable_(body: GBody, fd: Field, v: Value) {
  var cols = fd.cols || [], rows = [];
  var head = (fd.rows ? [''] : []).concat(cols.map(function (c) { return c.label; }));
  rows.push(head);
  if (fd.rows) {
    v = v || {};
    fd.rows.forEach(function (rn, i) {
      var x = v[i] || v[rn] || {};
      rows.push([rn].concat(cols.map(function (c) { return text_(c, x[c.k]) || ' '; })));
    });
  } else {
    (v || []).forEach(function (x: Dict) { rows.push(cols.map(function (c) { return text_(c, x[c.k]) || ' '; })); });
    if (rows.length === 1) rows.push(cols.map(function () { return ' '; }));
  }
  var t = body.appendTable(rows);
  t.editAsText().setFontSize(9.5);
  t.getRow(0).editAsText().setBold(true);
}

// ---------- 範本 ----------
function fillTemplate_(f: Form, r: Rec, data: RecData, doc: GDoc) {
  var body = doc.getBody();
  var esc = function (s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var put = function (key: string, val: any) { body.replaceText(esc('{{' + key + '}}'), String(val == null ? '' : val)); };
  // 表格樣板列
  var tables = body.getTables();
  tables.forEach(function (t) {
    for (var i = t.getNumRows() - 1; i >= 0; i--) {
      var row = t.getRow(i), txt = row.getText(), m = txt.match(/\{\{(\w+)\.\w+\}\}/);
      if (!m) continue;
      var fd = fieldOf_(f.schema, m[1]);
      if (!fd || fd.type !== 'table' || fd.rows) continue;
      var list = data[fd.k] || [];
      for (var n = list.length - 1; n >= 0; n--) {
        var copy = t.insertTableRow(i + 1, row.copy());
        (fd.cols || []).forEach(function (c) { copy.replaceText(esc('{{' + fd!.k + '.' + c.k + '}}'), text_(c, list[n][c.k])); });
      }
      t.removeRow(i);
    }
  });
  (f.schema!.sections || []).forEach(function (sec) {
    (sec.fields || []).forEach(function (fd) {
      var v = shown_(fd, data) ? data[fd.k] : null;
      if (fd.type === 'checklist') {
        (fd.items || []).forEach(function (it: any) {
          var x = (v || {})[it.k] || {};
          put(fd.k + '.' + it.k, x.v || '');
          put(fd.k + '.' + it.k + '.說明', x.note || '');
          (fd.options || []).forEach(function (o) { put(fd.k + '.' + it.k + '.' + o, x.v === o ? BOX_ON : BOX_OFF); });
        });
      } else if (fd.type === 'table' && fd.rows) {
        fd.rows.forEach(function (_rn, i) {
          var x = (v || {})[i] || {};
          (fd.cols || []).forEach(function (c) { put(fd.k + '.' + i + '.' + c.k, text_(c, x[c.k])); });
        });
      } else if (fd.type !== 'table') {
        put(fd.k, text_(fd, v));
        if (fd.options) put(fd.k + ':框', boxes_(fd.options, v));
      }
    });
  });
  put('機構名稱', campusOrg_(campusOf_(r)));
  put('院區', campusOf_(r));
  put('表單名稱', f.name);
  put('期別', r.label);
  put('填寫人', r.byName);
  put('填寫日期', String(r.submitted || r.updated || '').slice(0, 10));
  put('審核人', r.status === ST.ok ? r.reviewer : '');
  put('審核日期', r.status === ST.ok ? String(r.reviewed).slice(0, 10) : '');
  put('審核意見', r.comment || '');
  body.replaceText('\\{\\{[^}]*\\}\\}', '');           // 沒填到的佔位符清空
  return doc;
}
function fieldOf_(schema: Schema | null, k: string): Field | null {
  var out: Field | null = null;
  (schema!.sections || []).forEach(function (s) { (s.fields || []).forEach(function (fd) { if (fd.k === k) out = fd; }); });
  return out;
}

// ---------- 轉檔 ----------
/** mark：寫在檔案的「說明」，之後才認得出是哪一筆紀錄的（核可存檔用）。 */
function convert_(docId: string, folder: Folder, name: string, fmt: string, mark?: string) {
  var out: any[] = [], add = function (blob: GoogleAppsScript.Base.Blob) {
    var file = folder.createFile(blob);
    if (mark) file.setDescription(mark);
    out.push({ name: file.getName(), url: file.getUrl(), id: file.getId() });
  };
  if (fmt === 'PDF' || fmt === '兩者') {
    add(DriveApp.getFileById(docId).getAs(MimeType.PDF).setName(name + '.pdf'));
  }
  if (fmt === 'Word' || fmt === '兩者') {
    add(UrlFetchApp.fetch('https://docs.google.com/document/d/' + docId + '/export?format=docx',
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } }).getBlob().setName(name + '.docx'));
  }
  return out;
}

function inFolder_(file: DriveFile, rootId: string) {
  if (!file || !rootId) return false;
  try { if (typeof file.isTrashed === 'function' && file.isTrashed()) return false; } catch (e) {}
  var seen: Dict = {}, queue: (DriveFile | Folder)[] = [file], depth = 0;
  while (queue.length && depth++ < 4) {
    var next: Folder[] = [];
    for (var i = 0; i < queue.length; i++) {
      var it = queue[i].getParents();
      while (it && it.hasNext()) {
        var p = it.next(), pid = p.getId();
        if (pid === rootId) return true;
        if (!seen[pid]) { seen[pid] = 1; next.push(p); }
      }
    }
    queue = next;
  }
  return false;
}
/**
 * 範本檔要在「範本資料夾ID」底下（最多四層子資料夾），不然填任何一個檔案代號都能讀到機構雲端硬碟裡的檔案。
 * 直接比對設定裡的代號，不呼叫 settingFolder_：它打不開資料夾時會另開一個新的並改掉設定，之後每張表單都會輸出不了。
 */
function tplAllowed_(fileId: string) {
  var df, root = setting_('範本資料夾ID') || settingFolder_('範本資料夾ID', '例行表單範本').getId();
  try { df = DriveApp.getFileById(String(fileId || '')); } catch (e) { throw new Error('no_file'); }
  if (!inFolder_(df, root)) throw new Error('tpl_out');
  return df;
}

/** 把一份紀錄做成檔案，放進 folder。做到一半失敗也會把暫存的 Google 文件收掉。 */
function makeFiles_(f: Form, r: Rec, folder: Folder, name: string, fmt: string, mark?: string) {
  var data = dataOf_(r), tpl = f.tpl && (f.tplType || '文件') === '文件', doc = tpl ? null : DocumentApp.create(name + '（暫存）');
  var tmp = tpl ? tplAllowed_(f.tpl).makeCopy(name + '（暫存）', folder).getId() : doc!.getId();
  try {
    doc = tpl ? fillTemplate_(f, r, data, DocumentApp.openById(tmp)) : buildDoc_(f, r, data, doc!);
    doc.saveAndClose();
    return convert_(tmp, folder, name, fmt, mark);
  } finally { DriveApp.getFileById(tmp).setTrashed(true); }
}

/** 輸出一份紀錄。fmt：PDF／Word／兩者（空白＝表單預設）。回傳檔案連結。 */
function exportRecord(id: string, fmt: string) {
  guard_('exportRecord');
  var r = recOf_(id);
  if (!r) throw new Error('no_rec');
  var f = formOf_(r.no);
  if (!canSeeRec_(f, r)) throw new Error('forbidden');
  fmt = /^(PDF|Word|兩者)$/.test(fmt) ? fmt : f.fmt;
  var files = makeFiles_(f, r, outFolder_(f, r.label), nameOf_(f, r), fmt);
  withLock_(function () {
    MEMO_.recs = null;
    var cur = recOf_(id);
    if (cur) writeRec_(cur.row, { '輸出檔': files.map(function (x) { return x.url; }).join('\n') });
  });
  log_('輸出', f.name + ' ' + r.label, files.map(function (x) { return x.name; }).join('、'));
  return files;
}

/** 每日表的月彙整：項目 × 日期一張表（✓ 正常、✗ 異常），下方列出異常說明。ym＝'2027-01'；campus＝哪個院區的，沒給就是自己的院區。 */
function exportMonth(no: string, ym: string, fmt: string, campus: string) {
  guard_('exportMonth');
  var f = formOf_(no);
  if (!canSee_(f)) throw new Error('forbidden');
  if (!f.schema || !f.schema.monthExport) throw new Error('no_month');
  campus = needCampus_(campus);
  if (!/^\d{4}-\d{2}$/.test(String(ym))) throw new Error('bad_period');
  var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)), days = new Date(y, m, 0).getDate();
  var fd: any = null;
  (f.schema!.sections || []).forEach(function (s: any) { (s.fields || []).forEach(function (x: any) { if (x.type === 'checklist' && !fd) fd = x; }); });
  var byDay: Dict = {};
  recRows_().forEach(function (r) { if (r.no === f.no && r.label.slice(0, 7) === ym && campusOf_(r) === campus) byDay[Number(r.label.slice(8, 10))] = r; });
  var name = [f.item, f.name, ym + '月彙整', campusSuffix_(campus)].filter(function (x) { return x; }).join('_');
  var doc = DocumentApp.create(name + '（暫存）'), body = doc.getBody();
  body.setPageWidth(842).setPageHeight(595).setMarginLeft(24).setMarginRight(24).setMarginTop(28).setMarginBottom(28);
  var orgParagraph = body.getParagraphs()[0];
  orgParagraph.setText(campusOrg_(campus));
  orgParagraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setBold(true).setFontSize(12);
  body.appendParagraph(f.name + '（' + y + ' 年 ' + m + ' 月）').setAlignment(DocumentApp.HorizontalAlignment.CENTER).editAsText().setBold(true).setFontSize(16);
  if (fd) {
    monthChecklist_(body, fd, byDay, days, m);
  } else {
    var filled = false;
    for (var d = 1; d <= days; d++) {
      var rec = byDay[d];
      if (!rec) continue;
      filled = true;
      body.appendParagraph(rec.label + '　填寫人：' + (rec.byName || '')).editAsText().setBold(true).setFontSize(11);
      exportSections_(body, f, dataOf_(rec));
    }
    if (!filled) body.appendParagraph('本月尚無紀錄');
  }
  doc.saveAndClose();
  var files = convert_(doc.getId(), outFolder_(f, ym), name, /^(PDF|Word|兩者)$/.test(fmt) ? fmt : f.fmt);
  DriveApp.getFileById(doc.getId()).setTrashed(true);
  log_('輸出月彙整', f.name + ' ' + ym, files.map(function (x) { return x.name; }).join('、'));
  return files;
}

function monthChecklist_(body: GBody, fd: Field, byDay: Dict, days: number, m: number) {
  var head = ['項目'], rows = [];
  for (var d = 1; d <= days; d++) head.push(String(d));
  rows.push(head);
  var good = (fd.options || [])[0], notes: string[] = [];
  (fd.items || []).forEach(function (it: any) {
    var row = [it.label];
    for (var d = 1; d <= days; d++) {
      var r = byDay[d], x = r ? ((dataOf_(r)[fd.k] || {})[it.k] || {}) : {};
      row.push(!x.v ? '' : x.v === good ? '✓' : '✗');
      if (x.v && x.v !== good) notes.push(m + '/' + d + ' ' + it.label + '：' + (x.note || x.v));
    }
    rows.push(row);
  });
  var who = ['檢查人'];
  for (var d = 1; d <= days; d++) who.push(byDay[d] ? (byDay[d].byName || '').slice(-2) : '');
  rows.push(who);
  var t = body.appendTable(rows);
  t.editAsText().setFontSize(7);
  t.getRow(0).editAsText().setBold(true);
  for (var i = 0; i < t.getNumRows(); i++) {
    t.getRow(i).getCell(0).setWidth(170);
    for (var j = 1; j <= days; j++) t.getRow(i).getCell(j).setWidth(19).setPaddingLeft(1).setPaddingRight(1);
  }
  body.appendParagraph('✓ 正常　✗ 異常　空白＝未填').editAsText().setFontSize(9);
  if (notes.length) {
    body.appendParagraph('異常說明').editAsText().setBold(true).setFontSize(11);
    notes.forEach(function (n) { body.appendListItem(n).editAsText().setFontSize(9).setBold(false); });
  }
}

var UPLOAD_TYPES_ = /^(image\/(jpeg|png|gif|webp|heic|heif)|application\/pdf)$/;
/** 看檔案開頭的位元組，確認真的是它說的格式，不是改了名字的 SVG 或網頁。 */
function matchMagic_(bytes: number[], type: string) {
  var u = function (i: number) { return bytes[i] & 0xff; };
  if (type === 'application/pdf') return bytes.length >= 5 && u(0) === 0x25 && u(1) === 0x50 && u(2) === 0x44 && u(3) === 0x46 && u(4) === 0x2d;
  if (type === 'image/png') return bytes.length >= 8 && u(0) === 0x89 && u(1) === 0x50 && u(2) === 0x4e && u(3) === 0x47 && u(4) === 0x0d && u(5) === 0x0a && u(6) === 0x1a && u(7) === 0x0a;
  if (type === 'image/jpeg') return bytes.length >= 3 && u(0) === 0xff && u(1) === 0xd8 && u(2) === 0xff;
  if (type === 'image/gif') return bytes.length >= 6 && u(0) === 0x47 && u(1) === 0x49 && u(2) === 0x46 && u(3) === 0x38 && (u(4) === 0x37 || u(4) === 0x39) && u(5) === 0x61;
  if (type === 'image/webp') return bytes.length >= 12 && u(0) === 0x52 && u(1) === 0x49 && u(2) === 0x46 && u(3) === 0x46 && u(8) === 0x57 && u(9) === 0x45 && u(10) === 0x42 && u(11) === 0x50;
  if (/^image\/hei[cf]$/.test(type)) return bytes.length >= 12 && /^ftyp(hei|hev|mif|msf)/.test([4, 5, 6, 7, 8, 9, 10].map(function (i) { return String.fromCharCode(u(i)); }).join(''));     // iPhone 和部分 Android 手機的照片
  return false;
}
/** 附件上傳（照片、掃描檔，10 MB 以內）。o.campus＝哪個院區的紀錄；第一個以外的院區各放一個子資料夾。 */
function uploadFile(o: Input) {
  guard_('uploadFile');
  o = o || {};
  var f = formOf_(o.no);
  if (!canFill_(f, o.campus ? askCampus_(o.campus) : null)) throw new Error('forbidden');
  var type = String(o.type || '').toLowerCase().trim();
  if (!UPLOAD_TYPES_.test(type)) throw new Error('bad_type');
  var bytes = Utilities.base64Decode(String(o.b64 || ''));
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error('too_big');
  if (!matchMagic_(bytes, type)) throw new Error('bad_type');
  var root = settingFolder_('附件資料夾ID', '例行表單附件');
  var folder = folderByName_(root, (f.item ? f.item + '_' : '') + f.name), sub = campusSuffix_(o.campus || askCampus_(''));
  if (sub) folder = folderByName_(folder, sub);
  var name = String(o.name || 'file').replace(/[\\\/:*?"<>|]/g, ' ').slice(0, 120);
  var file = folder.createFile(Utilities.newBlob(bytes, type, today_() + '_' + name));
  log_('上傳附件', f.name, file.getName());
  return { name: name, id: file.getId(), url: file.getUrl() };
}
