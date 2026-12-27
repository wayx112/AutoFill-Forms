-- 每張工作表的每一列存成一筆：r＝列號（1＝標題列），v＝該列的值（JSON 陣列，日期是 {"$d":毫秒}）
-- 填寫紀錄的「內容～內容4」放在 big（列表用不到，打開紀錄才讀），k2＝表單序號
CREATE TABLE IF NOT EXISTS rows (
  sheet TEXT NOT NULL,
  r INTEGER NOT NULL,
  v TEXT NOT NULL,
  big TEXT,
  k2 TEXT,
  PRIMARY KEY (sheet, r)
);
CREATE INDEX IF NOT EXISTS rows_k2 ON rows (sheet, k2);
-- 指令碼屬性（登入簽章用的密鑰等）與暫存（登入失敗次數）
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER);
-- 以前的紀錄：網站啟用前就填好的檔案。內容在 Google 雲端硬碟，這裡只有清單；id＝內容的 SHA-256，file＝雲端硬碟的檔案代號
CREATE TABLE IF NOT EXISTS old_files (
  id TEXT PRIMARY KEY,
  no TEXT NOT NULL,
  name TEXT NOT NULL,
  dir TEXT NOT NULL,
  year INTEGER NOT NULL,
  date TEXT NOT NULL,
  size INTEGER NOT NULL,
  type TEXT NOT NULL,
  file TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS old_files_no ON old_files (no);
-- 每張表單在雲端硬碟「以前的紀錄」裡的資料夾代號
CREATE TABLE IF NOT EXISTS old_folders (no TEXT PRIMARY KEY, folder TEXT NOT NULL);
-- 核可後自動存檔（worker/src/filed.js）。rec＝紀錄ID；want＝還沒做的這一次的代號，做好就清掉；files＝放好的檔案代號（JSON 陣列）；tries、at＝試過幾次、最早什麼時候再試
CREATE TABLE IF NOT EXISTS filed (
  rec TEXT PRIMARY KEY,
  want TEXT,
  files TEXT NOT NULL DEFAULT '[]',
  tries INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL DEFAULT 0
);
