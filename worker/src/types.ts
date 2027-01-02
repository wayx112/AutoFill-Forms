// Worker 共用的型別。只有型別，沒有會執行的程式。

/** wrangler.toml 的 [vars]、D1 和密鑰。 */
export type Env = {
  DB: D1Database;
  SYNC_KEY?: string;
  GAS_URL?: string;
  APP_URL?: string;
  ALLOW_ORIGINS?: string;
  GOOGLE_CLIENT_ID?: string;
};
/** 一格的值。試算表的格子可以放文字、數字、是非、日期，內容由程式自己判斷。 */
export type Cell = any;
export type Grid = Cell[][];
/** 從 D1 讀出來的一列：欄位看 SQL 寫什麼。 */
export type DbRow = Record<string, any>;
/** 和 Google 試算表交換的修改，格式見 apps-script/Sync.ts。 */
export type Op = { t: string; sheet?: string; [k: string]: any };
/** 一次存檔改了哪些：給 mirrorOps 抄回試算表。 */
export type Change = { grid: Set<string>; recKeys: Set<string>; recDel: string[]; append: Record<string, Grid>; pend?: string | null };
/** 還沒抄到試算表的（kv 的 pend:…）。 */
export type Pend = { at: number; grid: string[]; rec: string[]; del: string[] };
/** 網頁送來的呼叫，還沒檢查過。 */
export type Query = { fn?: string; tok?: string; params?: any; args?: any[]; [k: string]: any };
/** Google 登入權杖驗證後的結果。 */
export type GoogleUser = { email: string; own: boolean; exp: number; nonceHash: string };
/** 請 Google 端做事，回傳它的答案。 */
export type CallGas = (env: Env, body: Record<string, any>) => Promise<any>;
