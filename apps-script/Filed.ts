/**
 * 核可後自動存檔：紀錄一核可，就做成檔案放進那張表單的雲端資料夾「以前的紀錄／表單／2026 核可紀錄」。
 * 第一個以外的院區放在自己的「2026 核可紀錄（大林）」。
 *
 *   - 什麼時候做：Cloudflare 存檔時順手記下哪幾筆要做（D1 的 filed），排程每 10 分鐘叫這裡做一次；失敗會再試（worker/src/filed.ts）。
 *   - 核可後又改過內容：做一份新的，把舊的換掉。已經不是核可、或整份刪掉了：把放過的檔案移到垃圾桶。
 *   - 只動自己放的檔案：每個檔案的「說明」寫著紀錄代號，對不上的不碰。
 */
function filePut_(q: any) {
  var id = String(q.id || ''), mark = '網站紀錄 ' + id, r = recOf_(id), ok = !!r && r.status === ST.ok, old = (q.old || []).slice(), files: any[] = [], fail = '';
  try {
    var f = ok ? formOf_(r.no) : null;
    if (f && !(f.schema && f.schema.noExport)) {
      var year = (/^\d{4}/.exec(r.label) || [String(r.reviewed || today_()).slice(0, 4)])[0], at = campusSuffix_(campusOf_(r)), sub = year + ' 核可紀錄' + (at ? '（' + at + '）' : '');
      var folder = withLock_(function () { return folderByName_(oldFolder_(f), sub); }), name = filedName_(f, r);
      // 上一次做好了、但結果沒有傳回去的，也要換掉
      [name + '.pdf', name + '.docx'].forEach(function (n) { for (var it = folder.getFilesByName(n); it.hasNext();) old.push(it.next().getId()); });
      files = makeFiles_(f, r, folder, name, f.fmt, mark).map(function (x) { return x.id; });
      log_('核可存檔', f.name + ' ' + r.label, '放進「' + sub + '」');
    }
    var gone = old.filter(function (x: any) { return files.indexOf(x) < 0 && dropFiled_(x, mark); });
    if (!files.length && gone.length) log_('收回存檔', r ? r.name + ' ' + r.label : '紀錄 ' + id, '這份紀錄已經不是核可');
  } catch (e) {
    fail = String((e && e.message) || e).slice(0, 200) || 'error';
    if (q.tries === 3) log_('核可存檔失敗', r ? r.name + ' ' + r.label : '紀錄 ' + id, fail + '（之後還會再試）');
  }
  return { files: files, fail: fail };
}
/** 檔名：固定週期的一期只有一份；有發生才填的，同一天可能好幾份，後面加上摘要或時間。 */
function filedName_(f: Form, r: Rec) {
  var more = isFixedCycle_(r.cycle) ? '' : r.summary.slice(0, 40) || String(r.created).slice(11, 16).replace(':', '');
  return nameOf_(f, r) + (more ? '_' + more.replace(/[\\\/:*?"<>|\n]/g, ' ') : '');
}
/** 移到垃圾桶，回傳有沒有移。說明對不上（不是這一筆的）、已經在垃圾桶、或找不到的都不動。 */
function dropFiled_(id: string, mark: string) {
  var file;
  try { file = DriveApp.getFileById(id); } catch (e) { return false; }
  if (file.isTrashed() || file.getDescription() !== mark) return false;
  file.setTrashed(true);
  return true;
}
