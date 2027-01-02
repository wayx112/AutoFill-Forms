// 核可後自動存檔：哪幾筆要做記在 D1 的 filed（shim.ts 的 commit 和存檔寫在同一筆交易），排程在這裡一筆一筆請 Google 端做（apps-script/Filed.ts）。
// 不在核可當下做：做一份檔案常要十幾秒，回應送出後最多只能再跑 30 秒；排程一次可以跑 15 分鐘。
import { applyOps } from './shim.ts';
import type { CallGas, Env } from './types.ts';

const PER_RUN = 10;                 // 免費方案一次執行最多 50 個對外連線，一筆最多用 4 個
const RUN_MS = 8 * 60000;           // 下一次排程開始前要停
const WAIT = 9 * 60000;             // 失敗後隔多久再試，每次加倍，最多一小時
const TRIES = 30;                   // 一直失敗就停；那份紀錄再有修改或核可時會重新算

/** ready(id)：Google 端動工前，先確定那一筆已經抄到試算表；沒抄好就丟錯。 */
export async function fileApproved(env: Env, callGas: CallGas, ready: (rec: string) => Promise<void>): Promise<void> {
  const db = env.DB, end = Date.now() + RUN_MS;
  for (let i = 0; i < PER_RUN && Date.now() < end; i++) {
    // 先把下一次的時間往後推再動工：中途斷掉也會自己再試
    const x = await db.prepare(`UPDATE filed SET tries = tries + 1, at = ?1 + MIN(3600000, ${WAIT} * (1 << MIN(tries, 4)))
      WHERE rec = (SELECT rec FROM filed WHERE want IS NOT NULL AND at <= ?1 AND tries < ${TRIES} ORDER BY at LIMIT 1) RETURNING rec, want, files, tries`).bind(Date.now()).first<{ rec: string; want: string; files: string; tries: number }>();
    if (!x) return;
    try {
      await ready(x.rec);
      const { res, ops } = await callGas(env, { fn: '_file', id: x.rec, old: JSON.parse(x.files), tries: x.tries });
      await applyOps(db, ops);
      if (res.fail) throw new Error(res.fail);
      // 做的這段時間又有人改過（want 換了）：檔案代號照記，下一次再做一份新的把它換掉
      await db.batch([
        db.prepare('UPDATE filed SET files = ? WHERE rec = ?').bind(JSON.stringify(res.files), x.rec),
        db.prepare('UPDATE filed SET want = NULL WHERE rec = ? AND want = ?').bind(x.rec, x.want),
        db.prepare("DELETE FROM filed WHERE rec = ? AND want IS NULL AND files = '[]'").bind(x.rec)
      ]);
    } catch (e) { console.log('file failed', String((e && e.message) || e).slice(0, 120)); }
  }
}
