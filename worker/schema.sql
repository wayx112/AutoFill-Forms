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
