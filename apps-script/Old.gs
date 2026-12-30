/**
 * 以前的紀錄：網站啟用前就填好的檔案（Word、Excel、PDF、照片）。
 *
 *   - 檔案放在 Google 雲端硬碟「以前的紀錄」資料夾（每張表單一個子資料夾），不開放連結，只有這份程式讀得到。
 *   - 清單（檔名、年度、放在哪裡）只存在 Cloudflare 的 D1（old_files），不抄回試算表。
 *   - 打開檔案：Cloudflare 驗過登入和權限，給一個幾分鐘就失效的連結，點了才來這裡拿內容（worker/src/old.js）。
 * 檔名和內容都有住民和員工的個資：不要寫進操作紀錄、錯誤訊息或程式碼。
 */
var OLD_MAX = 25 * 1024 * 1024;

/** 這個人可以看哪些表單的舊檔案；各有幾個由 Cloudflare 補上。 */
function oldForms() {
  guard_('oldForms');
  var can = can_('records.folder');
  return forms_().filter(canSee_).map(function (f) { var o = oldForm_(f); o.canFolder = can; return o; });
}
/** 一張表單的舊檔案；檔案清單由 Cloudflare 補上。 */
function oldFiles(no) {
  guard_('oldFiles');
  var f = formOf_(no);
  if (!canSee_(f)) throw new Error('forbidden');
  var o = oldForm_(f);
  o.canFolder = can_('records.folder'); o.folder = '';
  return o;
}
function oldForm_(f) { return { no: f.no, alias: formAlias_(f.no), name: f.name, item: f.item }; }

// ---------- Google 雲端硬碟（只有帶同步金鑰的 Cloudflare 能呼叫，見 Sync.gs 的 syncPost_） ----------
function oldRoot_() {
  var id = props_().getProperty('oldFolder');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = folderByName_(homeFolder_(), '以前的紀錄');
  props_().setProperty('oldFolder', f.getId());
  return f;
}
/** 一張表單的資料夾，沒有就建。名稱＝「項次_表單名稱」。項次和名稱都一樣的表單共用一個。 */
function oldFolderName_(f) { return ((f.item ? f.item + '_' : '') + f.name).normalize('NFC'); }      // 相容字換成標準字，才對得上電腦上建的資料夾
function oldFolder_(f) { return folderByName_(oldRoot_(), oldFolderName_(f)); }
/** 存一個檔案。id＝內容的 SHA-256：收到的內容對不起來就不存。 */
function oldPut_(o) {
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
function oldGet_(id) {
  var file = DriveApp.getFileById(String(id)), dir = file.getParents();
  var top = dir.hasNext() ? dir.next().getParents() : null;
  if (!top || !top.hasNext() || top.next().getId() !== oldRoot_().getId()) throw new Error('no_file');
  return { b64: Utilities.base64Encode(file.getBlob().getBytes()) };
}
/** 把雲端硬碟的資料夾和網站的清單對起來（Cloudflare 每 10 分鐘呼叫一次）。
 *  known＝清單裡已經有的 { 檔案代號: 表單序號 }。只看每張表單資料夾的第一層，再下一層的不管。
 *  回傳 root（最外層「以前的紀錄」）、folders（每張表單的資料夾代號，還沒有的先建好）、files（直接放進資料夾的新檔案）、moved（換到別張表單的）、gone（丟到垃圾桶的）。 */
function oldScan_(known) {
  var folders = {}, owner = {}, byName = {}, files = [], moved = [], gone = [];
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
        var dir = (x.parents || []).filter(function (p) { return owner[p]; })[0], no = known[x.id];
        if (x.trashed) { if (no) gone.push(x.id); return; }
        if (!dir) return;
        if (no) { if (folders[no] !== dir) moved.push([x.id, owner[dir]]); return; }
        // Google 文件、捷徑沒有雜湊，也沒有原始檔可以給人下載
        if (!x.sha256Checksum || !Number(x.size) || Number(x.size) > OLD_MAX) return;
        var date = ymd_(new Date(x.modifiedTime));
        files.push({ id: x.sha256Checksum, no: owner[dir], name: x.name, year: oldYear_(x.name, date), date: date, size: Number(x.size), type: x.mimeType, file: x.id });
      });
  }
  return { root: oldRoot_().getId(), folders: folders, files: files, moved: moved, gone: gone };
}
/** 年度：檔名有寫就用檔名的（2025、20250304、114年、1140304），沒有就用最後修改的年份。 */
function oldYear_(name, date) {
  var m = /(?:^|\D)(20[12]\d)(?=\D|$|\d{4}(?:\D|$))/.exec(name);
  if (m) return Number(m[1]);
  m = /(?:^|\D)(1[01]\d)(?=年|\d{4}(?:\D|$))/.exec(name);
  return m ? Number(m[1]) + 1911 : Number(date.slice(0, 4));
}
/** 這幾個資料夾第一層的檔案。換頁的代號會跟著資料夾的數量變長（8 個約 800 字），網址太長就拆成兩半再問。 */
function listIn_(ids, fields) {
  try { return driveList_('(' + ids.map(function (id) { return "'" + id + "' in parents"; }).join(' or ') + ')', fields); }
  catch (e) { if (ids.length < 2 || !/^url_long/.test(e.message)) throw e; }
  var m = ids.length >> 1;
  return listIn_(ids.slice(0, m), fields).concat(listIn_(ids.slice(m), fields));
}
function driveList_(q, fields) {
  var out = [], page = '';
  do {
    var url = 'https://www.googleapis.com/drive/v3/files?pageSize=1000&q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent('nextPageToken,files(' + fields + ')') + (page ? '&pageToken=' + encodeURIComponent(page) : '');
    if (url.length > 1900) throw new Error('url_long_' + url.length);      // UrlFetchApp 的上限是 2 KB
    var res = UrlFetchApp.fetch(url,
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var j = {};
    try { j = JSON.parse(res.getContentText()); } catch (e) {}
    if (res.getResponseCode() !== 200) throw new Error('drive_list_' + res.getResponseCode() + ' ' + String((j.error && j.error.message) || '').slice(0, 100));
    out = out.concat(j.files || []);
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
