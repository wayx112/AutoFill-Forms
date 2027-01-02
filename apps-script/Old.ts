/**
 * 以前的紀錄：網站啟用前就填好的檔案（Word、Excel、PDF、照片）。
 *
 *   - 檔案放在 Google 雲端硬碟「以前的紀錄」資料夾（每張表單一個子資料夾），不開放連結，只有這份程式讀得到。
 *   - 清單（檔名、年度、放在哪裡）只存在 Cloudflare 的 D1（old_files），不抄回試算表。
 *   - 打開檔案：Cloudflare 驗過登入和權限，給一個幾分鐘就失效的連結，點了才來這裡拿內容（worker/src/old.ts）。
 * 檔名和內容都有住民和員工的個資：不要寫進操作紀錄、錯誤訊息或程式碼。
 */
var OLD_MAX = 25 * 1024 * 1024;

/** 這個人可以看哪些表單的舊檔案；各有幾個由 Cloudflare 補上。舊檔案都是第一個院區的，看不到那個院區的人是空的。 */
function oldForms() {
  guard_('oldForms');
  if (!seesMain_()) return [];
  return forms_().filter(canSee_).map(oldForm_);
}
/** 一張表單的舊檔案；檔案清單由 Cloudflare 補上。 */
function oldFiles(no: string) {
  guard_('oldFiles');
  var f = formOf_(no);
  if (!canSee_(f) || !seesMain_()) throw new Error('forbidden');
  var o = oldForm_(f);
  o.canFolder = can_('records.folder'); o.folder = '';
  o.cycle = fixedCycles_(f)[0] || '';      // Cloudflare 補檔案時給 oldPeriod_ 用
  return o;
}
function oldForm_(f: Form): Dict { return { no: f.no, alias: formAlias_(f.no), name: f.name, item: f.item }; }

/**
 * 從檔名看出一個舊檔案是哪一期：回傳 { label, end }（格式同 periodOf_），看不出來就是 null。
 * 只認寫清楚的：完整日期、年加月、年加季、上下半年、年度；西元和民國都可以。
 * 寫了兩個年份、範圍不清楚、只有流水號的都不猜。
 */
function oldPeriod_(name: string, dir: string, cycle: string) {
  var span = oldSpan_(name, dir);
  if (!span || Number(span[0].slice(0, 4)) > new Date().getFullYear() + 1) return null;      // 119 開頭的多半是消防，不是民國 119 年
  // 比表單的週期細（每年的表、檔名寫到哪一天）就算進那一期；比較粗就照檔名寫的
  var hit = [cycle, '每月', '每二月', '每季', '每半年', '每年'].filter(isFixedCycle_).map(function (c) { return periodOf_(c, span![0]); })
    .filter(function (p, i) { return p.end >= span![1] && ((i === 0 && isFixedCycle_(cycle)) || (p.start === span![0] && p.end === span![1])); })[0];
  if (hit) return { label: hit.label, end: hit.end };
  if (span[0] === span[1]) return { label: span[0], end: span[1] };
  return { label: span[0].slice(0, 7) + '~' + span[1].slice(5, 7), end: span[1] };
}
/** 檔名寫的是哪一天到哪一天。檔名沒寫時間，才看它放的那個資料夾。 */
function oldSpan_(name: string, dir: string) {
  var s = oldText_(name).replace(/\.[a-z]{3,4}$/, ''), dirs = oldText_(dir).split('/').reverse(), doc = /公文/.test(dir);
  s = s.replace(/^(line_album_.*)_\d{6}_\d+$/, '$1');                    // LINE 相簿最後的 6 碼是下載那天
  var a = textSpan_(s, dirs, doc);
  if (a !== undefined) return a;
  var f = textSpan_(dirs[0].replace(/^(1[01]\d)(?=[\u4e00-\u9fff])(?!年)/, '$1年'), [], doc) || null;
  var m = /^(1[01]\d)(?=[\u4e00-\u9fff])|[-_](1[01]\d)$/.exec(s);         // 112跌倒統計、活動計畫-110
  if (m && !doc) {
    var y = Number(m[1] || m[2]) + 1911;
    if (f) return f[0].slice(0, 4) === String(y) ? f : null;
    return [y + '-01-01', y + '-12-31'];
  }
  // 資料夾只寫年度的，檔名又有自己的意思，不算確定；相機流水號的照片才算
  return f && (f[0].slice(5) !== '01-01' || f[1].slice(5) !== '12-31' || /^(s__|img_?|dsc\w?)?[\d_ ()-]+$/.test(s)) ? f : null;
}
function oldText_(v: any) { return String(v || '').normalize('NFKC').toLowerCase(); }
/** 一段文字寫的時間：[開始, 結束]；沒寫是 undefined，寫了但不清楚是 null。只寫月份或季時，年份看 dirs；doc = 公文，前面的數字是文號不是日期。 */
function textSpan_(s: string, dirs: string[], doc: any) {
  var Y = '(?<!\\d)(20[12]\\d|1[01]\\d)', YEAR = Y + '\\s*-?\\s*(?:年|(?=\\D{0,2}[上下]半年|第?[一二三四1-4]季))';
  var all = function (v: string, re: string) { var out = [], r = new RegExp(re, 'g'), m; while ((m = r.exec(v))) out.push(m); return out; };
  var uniq = function <T>(a: T[]) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); };
  var ad = function (y: string) { return Number(y) < 1000 ? Number(y) + 1911 : Number(y); };
  var months = function (y: number, a: number, b: number) { return [ymd_(new Date(y, a - 1, 1)), ymd_(new Date(y, b, 0))]; };
  var RANGE = new RegExp(Y + '\\s*年?度?\\s*[-~至到、]\\s*(20[12]\\d|1[01]\\d|\\d\\d(?=\\D*$))(?!\\d)');      // 108-111年度、2017-18
  if (RANGE.test(s)) return null;

  var q = /第?([一二三四1-4])季/.exec(s), h = /([上下])半年/.exec(s), part = null;
  if (q) { var n = '一二三四'.indexOf(q[1]) + 1 || Number(q[1]); part = [n * 3 - 2, n * 3]; }
  else if (h) part = h[1] === '上' ? [1, 6] : [7, 12];

  var days = uniq((doc ? [] : all(s, Y + '(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])(?!\\d)')).concat(all(s, Y + '\\s*[.\\-/年]\\s*(1[0-2]|0?[1-9])\\s*[.\\-/月]\\s*(3[01]|[12]\\d|0?[1-9])(?!\\d|\\s*月)'))
    .map(function (m) { return new Date(ad(m[1]), (m[2] as any) - 1, m[3] as any); }).map(ymd_)).sort();
  if (days.length > 1) return null;
  if (days.length) {                                                    // 1090115-第4季會議：開會在隔年初，算前一年的第 4 季
    var d = days[0], dy = Number(d.slice(0, 4));
    return part ? months(part[0] > Number(d.slice(5, 7)) ? dy - 1 : dy, part[0], part[1]) : [d, d];
  }

  var ym = (doc ? [] : all(s, Y + '(0[1-9]|1[0-2])(?!\\d)')).concat(all(s, Y + '\\s*(?:年度?|\\.)?\\s*(1[0-2]|0?[1-9])\\s*(?=月|[-~至到]\\s*\\d+\\s*月)'));
  var ys = uniq(all(s, YEAR).concat(all(s, '(?<!\\d)(20[12]\\d)(?!\\d)'), all(s, '^(1[01]\\d)(?=[-_ ])'), ym).map(function (m) { return ad(m[1]); }));
  if (ys.length > 1) return null;
  var r = /(?<!\d)(1[0-2]|0?[1-9])\s*月?份?\s*[-~_至到]\s*(1[0-2]|0?[1-9])\s*月/.exec(s);
  var ms = uniq(all(s, '(?<!\\d)(1[0-2]|0?[1-9])\\s*月(?!\\s*\\d)').map(function (m) { return Number(m[1]); }).concat(ym.map(function (m) { return Number(m[2]); })));
  if (!r && ms.length > 1) return null;
  if (r) part = Number(r[2]) > Number(r[1]) ? [Number(r[1]), Number(r[2])] : null;
  else if (ms.length) part = [ms[0], ms[0]];
  if (r && !part) return null;
  var y = ys[0];
  if (!y && !part) return undefined;
  if (!y) dirs.some(function (d) {
    var l = uniq(all(d, YEAR).concat(all(d, '^(20[12]\\d|1[01]\\d)$')).map(function (m) { return ad(m[1]); }));
    if (l.length === 1 && !RANGE.test(d)) y = l[0];
    return l.length;
  });
  return !y ? null : part ? months(y, part[0], part[1]) : months(y, 1, 12);
}

// ---------- Google 雲端硬碟（只有帶同步金鑰的 Cloudflare 能呼叫，見 Sync.ts 的 syncPost_） ----------
function oldRoot_() {
  var id = props_().getProperty('oldFolder');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = folderByName_(homeFolder_(), '以前的紀錄');
  props_().setProperty('oldFolder', f.getId());
  return f;
}
/** 一張表單的資料夾，沒有就建。名稱＝「項次_表單名稱」。項次和名稱都一樣的表單共用一個。 */
function oldFolderName_(f: Form) { return ((f.item ? f.item + '_' : '') + f.name).normalize('NFC'); }      // 相容字換成標準字，才對得上電腦上建的資料夾
function oldFolder_(f: Form) { return folderByName_(oldRoot_(), oldFolderName_(f)); }
/** 存一個檔案。id＝內容的 SHA-256：收到的內容對不起來就不存。 */
function oldPut_(o: Input) {
  var bytes = Utilities.base64Decode(String(o.b64 || ''));
  if (!bytes.length || bytes.length > OLD_MAX) throw new Error('too_big');
  var sum = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  if (sum !== o.id) throw new Error('bad_request');
  var f = formOf_(o.no);
  var folder = withLock_(function () { return oldFolder_(f); });
  return { file: folder.createFile(Utilities.newBlob(bytes, String(o.type), String(o.name))).getId() };
}
/** 拿一個檔案的內容（base64）。只給「以前的紀錄」底下的，別的檔案就算有金鑰也拿不到。 */
function oldGet_(id: string) {
  var file = DriveApp.getFileById(String(id)), dir = file.getParents();
  var top = dir.hasNext() ? dir.next().getParents() : null;
  if (!top || !top.hasNext() || top.next().getId() !== oldRoot_().getId()) throw new Error('no_file');
  return { b64: Utilities.base64Encode(file.getBlob().getBytes()) };
}
/** 把雲端硬碟的資料夾和網站的清單對起來（Cloudflare 每 10 分鐘呼叫一次）。
 *  known＝清單裡已經有的 { 檔案代號: 表單序號 }。只看每張表單資料夾的第一層，再下一層的不管。
 *  回傳 folders（每張表單的資料夾代號，還沒有的先建好）、files（直接放進資料夾的新檔案）、moved（換到別張表單的）、gone（丟到垃圾桶的）。 */
function oldScan_(known: Dict) {
  var folders: Dict = {}, owner: Dict = {}, byName: Dict = {}, files: any[] = [], moved: [string, string][] = [], gone: any[] = [];
  driveList_("'" + oldRoot_().getId() + "' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false", 'id,name,createdTime')
    .sort(function (a, b) { return a.createdTime < b.createdTime ? 1 : -1; })      // 同名的有兩個時，固定用先建的那一個
    .forEach(function (d) { byName[d.name.normalize('NFC')] = d.id; });
  forms_().forEach(function (f) {
    var name = oldFolderName_(f);
    if (!byName[name]) byName[name] = withLock_(function () { return oldFolder_(f).getId(); });
    folders[f.no] = byName[name];
    if (!owner[byName[name]]) owner[byName[name]] = f.no;
  });
  var ids = Object.keys(owner);
  for (var i = 0; i < ids.length; i += 8) {
    listIn_(ids.slice(i, i + 8), 'id,name,mimeType,size,modifiedTime,parents,trashed,sha256Checksum')
      .forEach(function (x) {
        var dir = (x.parents || []).filter(function (p: any) { return owner[p]; })[0], no = known[x.id];
        if (x.trashed) { if (no) gone.push(x.id); return; }
        if (!dir) return;
        if (no) { if (folders[no] !== dir) moved.push([x.id, owner[dir]]); return; }
        // Google 文件、捷徑沒有雜湊，也沒有原始檔可以給人下載
        if (!x.sha256Checksum || !Number(x.size) || Number(x.size) > OLD_MAX) return;
        var date = ymd_(new Date(x.modifiedTime));
        files.push({ id: x.sha256Checksum, no: owner[dir], name: x.name, year: oldYear_(x.name, date), date: date, size: Number(x.size), type: x.mimeType, file: x.id });
      });
  }
  return { folders: folders, files: files, moved: moved, gone: gone };
}
/** 年度：檔名有寫就用檔名的（2025、20250304、114年、1140304），沒有就用最後修改的年份。 */
function oldYear_(name: string, date: string) {
  var m = /(?:^|\D)(20[12]\d)(?=\D|$|\d{4}(?:\D|$))/.exec(name);
  if (m) return Number(m[1]);
  m = /(?:^|\D)(1[01]\d)(?=年|\d{4}(?:\D|$))/.exec(name);
  return m ? Number(m[1]) + 1911 : Number(date.slice(0, 4));
}
/** 這幾個資料夾第一層的檔案。換頁的代號會跟著資料夾的數量變長（8 個約 800 字），網址太長就拆成兩半再問。 */
function listIn_(ids: string[], fields: string): any[] {
  try { return driveList_('(' + ids.map(function (id) { return "'" + id + "' in parents"; }).join(' or ') + ')', fields); }
  catch (e) { if (ids.length < 2 || !/^url_long/.test(e.message)) throw e; }
  var m = ids.length >> 1;
  return listIn_(ids.slice(0, m), fields).concat(listIn_(ids.slice(m), fields));
}
function driveList_(q: string, fields: string) {
  var out: any[] = [], page = '';
  do {
    var url = 'https://www.googleapis.com/drive/v3/files?pageSize=1000&q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent('nextPageToken,files(' + fields + ')') + (page ? '&pageToken=' + encodeURIComponent(page) : '');
    if (url.length > 1900) throw new Error('url_long_' + url.length);      // UrlFetchApp 的上限是 2 KB
    var res = UrlFetchApp.fetch(url,
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var j: Dict = {};
    try { j = JSON.parse(res.getContentText()); } catch (e) {}
    if (res.getResponseCode() !== 200) throw new Error('drive_list_' + res.getResponseCode() + ' ' + String((j.error && j.error.message) || '').slice(0, 100));
    out = out.concat(j.files || []);
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
