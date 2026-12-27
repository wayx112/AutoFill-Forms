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
  return forms_().filter(canSee_).map(oldForm_);
}
/** 一張表單的舊檔案；檔案清單由 Cloudflare 補上。 */
function oldFiles(no) {
  guard_('oldFiles');
  var f = formOf_(no);
  if (!canSee_(f)) throw new Error('forbidden');
  return oldForm_(f);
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
/** 存一個檔案。id＝內容的 SHA-256：收到的內容對不起來就不存。 */
function oldPut_(o) {
  var bytes = Utilities.base64Decode(String(o.b64 || ''));
  if (!bytes.length || bytes.length > OLD_MAX) throw new Error('too_big');
  var sum = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  if (sum !== o.id) throw new Error('bad_request');
  var f = formOf_(o.no);
  var folder = withLock_(function () { return folderByName_(oldRoot_(), (f.item ? f.item + '_' : '') + f.name); });
  return { file: folder.createFile(Utilities.newBlob(bytes, String(o.type), String(o.name))).getId() };
}
/** 拿一個檔案的內容（base64）。只給「以前的紀錄」底下的，別的檔案就算有金鑰也拿不到。 */
function oldGet_(id) {
  var file = DriveApp.getFileById(String(id)), dir = file.getParents();
  var top = dir.hasNext() ? dir.next().getParents() : null;
  if (!top || !top.hasNext() || top.next().getId() !== oldRoot_().getId()) throw new Error('no_file');
  return { b64: Utilities.base64Encode(file.getBlob().getBytes()) };
}
