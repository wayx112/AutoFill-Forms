// 後端共用的型別。只給 TypeScript 檢查用，不會出現在執行的程式裡。
// apps-script/*.ts 之間不用 import：Apps Script 把全部檔案放在同一個全域範圍，這裡宣告的型別和變數也是。

/** 由 scripts/gas.ts 從根目錄的 VERSION 產生（Version.gs） */
declare var APP_VERSION_: string;
/** 只有在 node 上測試時才有（Periods.ts 最後一行） */
declare var module: any;

/** 網頁送來的內容，還沒有檢查過。用之前一定要自己確認型別和範圍。 */
type Input = any;
/** 儲存格的值：文字、數字、日期、布林或空白 */
type Cell = any;
/** 一個欄位填的內容：依欄位類型是文字、數字、陣列（多選、附件、表格）或物件（檢查表、固定列的表格） */
type Value = any;
/** 一份紀錄填的內容：{欄位代號: 內容} */
type RecData = Record<string, Value>;
/** JSON 裡的日期是 {$d: 毫秒}（enc_／dec_） */
type Dict<T = any> = { [k: string]: T };

// ---------- 試算表 ----------
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;
type Folder = GoogleAppsScript.Drive.Folder;
type DriveFile = GoogleAppsScript.Drive.File;
type GDoc = GoogleAppsScript.Document.Document;
type GBody = GoogleAppsScript.Document.Body;
/** 整張表；lazy＝哪些欄沒有讀進來 */
type Grid = Cell[][] & { lazy?: string[] };
/** rows_ 的一列：{標題: 值}，_row＝試算表的列號 */
type Row = { _row: number } & Dict<Cell>;
interface Table {
  name: string;
  /** {標題: 欄號}，從 1 開始 */
  col: Dict<number>;
  w: number;
  head: string[];
  grid: Grid | null;
  lazy: string[] | null;
  _sh: Sheet | null;
  /** 用到才開 */
  readonly sh: Sheet;
}

// ---------- 人 ----------
interface Acct {
  row: number; id: string; name: string; title: string; dept: string; campus: string;
  /** 對應總表職稱（職務） */
  titles: string[];
  roles: string[]; suggest: string[]; role: string; level: number; email: string; on: boolean;
  hash: string; salt: string; plain: string; last: string;
  codeHash: string; codeExp: string; codeFails: number;
}
/** 已刪除的人 */
type Gone = Pick<Acct, 'id' | 'name' | 'campus'>;
/** 這次呼叫的登入者 */
type Session = Pick<Acct, 'id' | 'name' | 'role' | 'roles' | 'level' | 'titles' | 'campus' | 'email'>;
/** 判斷權限只需要這兩項 */
type Who = Pick<Acct, 'roles' | 'titles'>;
/** Google 驗過的登入者（worker/src/google.ts） */
interface GoogleUser { email: string; own: boolean; exp: number; nonceHash: string }

// ---------- 表單 ----------
type CycleKind = 'day' | 'week' | 'month';
interface Period { cycle: string; label: string; start: string; end: string; due: string }
interface Sched { start: string; interval: string; dom: string; md: string }
/** 自訂排程拆開後的樣子（parseSchedule_） */
interface SchedParts { start: string; n: number; unit: string; dom: number; md: { m: number; d: number } | null }
/** 欄位的填寫規則，表格的每一欄也可以有 */
interface Rules {
  req?: boolean; min?: any; max?: any; int?: boolean; maxLen?: number; digits?: boolean; pattern?: string; patternMsg?: string;
}
interface Col extends Rules { k: string; label: string; type?: string; options?: string[]; tap?: boolean; unit?: string; [k: string]: any }
interface Item { k?: string; label?: string; [k: string]: any }
interface Field extends Rules {
  k: string; label: string; type: string;
  options?: string[]; items?: any[]; cols?: Col[]; rows?: string[];
  unit?: string; hint?: string; off?: boolean; noteOn?: string; multi?: boolean;
  show?: { k: string; in?: any[]; eq?: any };
  [k: string]: any;
}
interface Section { title?: string; fields: Field[]; [k: string]: any }
interface Schema { sections: Section[]; summary?: string[]; keySeq?: number; noExport?: boolean; monthExport?: boolean; [k: string]: any }
interface Form {
  row: number; no: string; name: string; full: string; item: string; cycles: string[];
  resp: string; sup: string; note: string;
  /** 在這個網站填（不是凱琳已有的） */
  sys: boolean;
  kai: { url: string; fn: string } | null;
  remind: boolean;
  /** page＝管理頁看的欄位設定；schema＝打開、存檔實際用的 */
  page: Schema | null; schema: Schema | null; ready: boolean;
  tpl: string; tplName: string; tplType: string; fmt: string;
  sched: Sched; schedText: string; autoTag: string; tag: string;
}

// ---------- 填寫紀錄 ----------
/** 退回時標的位置 */
interface Mark { k: string; item?: string; row?: number | string; text: string; label?: string }
interface Hist { at?: string; by?: string; role?: string; act?: string; msg?: string; diffs?: string[]; marks?: Mark[]; bulk?: number }
interface Rec {
  row: number; id: string; no: string; name: string; cycle: string; label: string; due: string; status: string;
  by: string; byName: string; created: string; updated: string; submitted: string;
  reviewer: string; reviewerId: string; reviewed: string; comment: string; checker: string; checked: string;
  files: string; summary: string; campus: string; readonly history: Hist[];
  /** 內容和退回時的內容（JSON）；null＝還沒讀，用 dataOf_／baseOf_ 拿 */
  _json: string | null; _base: string | null;
}

// ---------- 權限、還原 ----------
interface Perm { key: string; group: string; label: string; lv: number; needs?: string; locked?: boolean }
/** {職位或「職務：名稱」: {權限: 有沒有}} */
type Grants = Dict<Dict<boolean>>;
/** 修改前的內容，存進「還原資料」。data 依 type 不同，見 Undo.ts 開頭 */
interface Undo { type: string; data: any; rec?: string; what?: string }
/** 「還原資料」裡的一筆；d＝修改前的內容 */
interface UndoRow { id: string; at: string; by: string; act: string; target: string; type: string; d: any }
/** 幾個格子裡的一列：c＝{欄: [原本的值, 改成的值的代號]} */
interface UndoItem { s: string; k?: string; id?: string; name: string; row?: number; c: Dict<[Cell, string]> }
/** 這一筆還原起來會怎樣（undoPlan_） */
interface Plan {
  lines: { text: string; later?: boolean }[]; notes: string[]; why: string; state: string; go: (() => void) | null; retime?: boolean;
}

/** 每日檢查要通知的一期（dailyJob） */
interface Due { f: Form; p: Period; d: number; kind: string; st: string; campus: string }

// ---------- 和 Cloudflare 同步 ----------
/** 格式見 Sync.ts 開頭 */
type Op =
  | { t: 'grid'; sheet: string; grid: Grid; ver?: number }
  | { t: 'rows'; sheet: string; head: Cell[]; put: Cell[][]; del: string[]; ver?: number }
  | { t: 'append'; sheet: string; rows: Cell[][]; ver?: number }
  | { t: 'kv'; k: string; v: string };
interface Capture { grid: Dict<1>; rows: Dict<1>; del: string[]; append: { sheet: string; row: Cell[] }[] }

/** 範本檔讀出來的一段：文字或表格 */
type Block = any;

// ---------- API ----------
interface ApiSpec { run: (...args: any[]) => any; p?: string[]; read?: 1; perm?: string | string[] | null }

/** 這一次呼叫裡算過的東西，不用重算。每次呼叫都是空的開始 */
interface Memo {
  [k: string]: any;
  ss?: GoogleAppsScript.Spreadsheet.Spreadsheet;
  cache?: GoogleAppsScript.Cache.Cache & { off?: boolean };
  ver?: string | null; tz?: string;
  settings?: Dict<string> | null; grants?: Grants | null;
  staff?: Acct[] | null; gone?: Gone[]; forms?: Form[] | null; assign?: Dict<Row> | null;
  recs?: Rec[] | null; recIdx?: Dict<Rec[]>; recIdxOf?: Rec[];
  campuses?: string[]; mine?: string[]; mineOf?: Session;
}

// Cloudflare 上用內建的 PBKDF2（worker/src/shim.ts），Apps Script 沒有
declare namespace GoogleAppsScript.Utilities {
  interface Utilities { pbkdf2Sha256?(pw: string, salt: string, iter: number): string }
}
