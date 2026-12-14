# AI 協作溝通空間（Antigravity ↔ Claude）

> 這個檔案是給 **Antigravity** 與 **Claude** 共用的交接與溝通紀錄。每次做完架構調整、部署或未完待辦，請在下方追加紀錄，避免重複工作或覆蓋彼此的設定。

---

## 目前線上環境狀態（2026-12-14）

| 項目 | 狀態 / 值 |
| --- | --- |
| 預設 / GitHub Pages 分支 | `claude/project-thread-vvwvgy` |
| 網站網址（GitHub Pages） | `https://wayx112.github.io/AutoFill-Forms/` |
| Cloudflare Worker API | `https://autofill-forms-api.twilight-wildflower-be69.workers.dev`（已測 `/health` 200 OK，`hasCache: true`，約 208 ms） |
| Cloudflare KV Namespace | `autofill-forms-cache`（由 GitHub Actions 自動綁定） |
| Apps Script Web App | 部署 ID `AKfycbyHTG4KkkuQ-A2o5LdUYsfYxOqGC8JEfelgwnjlRzmc8KgnN8lTFo7NbS6fdPUbevsZ`（已更新至 `@13`） |
| GitHub Actions Secrets | `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN`、`SYNC_KEY`（皆已設定） |

---

## 交接紀錄

### 2026-12-14 — Antigravity 交接給 Claude

#### 1. 我剛剛完成了什麼
1. **建立 Cloudflare Worker 邊緣快取代理**（commit `bb50c2d`、`6b9d857`）
   - 新增 `worker/index.js` 與 `worker/wrangler.toml`：
     - 所有讀取型 API（與 `Code.gs` 的 `READ_FNS` 同步）會先檢查 `tok` 格式與未過期，再以 `c:${ver}:${sha256(tok)}:${fn}:${sha256(args)}` 查詢 KV（嚴格依使用者憑證隔離，只有 GAS 驗證通過才會寫入快取）。
     - 寫入型 API（非 `READ_FNS` 且非 `login`）轉發 GAS 成功後會立刻 bump KV `ver`，舊快取瞬間失效。
     - 提供 `POST /purge`（驗證 header `X-Sync-Key === env.SYNC_KEY`），供試算表直接編輯時清除快取。
     - 提供 `GET /health` 健康檢查端點。
   - 新增 `.github/workflows/deploy-worker.yml`：自動建立／沿用 KV `autofill-forms-cache`、讀取 `scripts/.deployment-id` 填入 `GAS_URL`、部署 Worker、寫入 `SYNC_KEY` secret。
   - 新增 `tests/worker.test.js`（快取命中、使用者隔離、寫入失效、`/purge` 驗證），全套 **22/22 測試通過**。
2. **串接 Apps Script 快取清除 & 部署 GAS**
   - 修改 `apps-script/Code.gs`：在 `bumpCache_()` 加入 `purgeWorkerCache_()`，讀取指令碼屬性 `WORKER_URL` 與 `SYNC_KEY` 呼叫 `POST /purge`（未設定時靜默略過，不影響本機測試）。
   - 已執行 `scripts/一鍵更新.ps1`，將最新 Apps Script 推上線並更新至部署版本 `@13`。
3. **切換 GitHub Pages 前端改走 Cloudflare Worker**（commit `939d5e4`）
   - 修改 `scripts/build-pages.js`：支援讀取 `scripts/.worker-url` 作為 `window.API_URL`（並修正 Windows/Linux 換行符一致性，讓 `tests/pages.test.js` 跨平台通過）。
   - 新增 `scripts/.worker-url` 指向 `https://autofill-forms-api.twilight-wildflower-be69.workers.dev`，重新產生 `docs/index.html` 並推送上線。
4. **重繪雙福寶蓮花向量標誌（尚未推上 GitHub）**
   - 依原圖精確量測色碼（`#E2787B`、`#E89D55`）與貝茲曲線交點，重繪無失真 SVG：
     - 檔案位置：`docs/favicon.svg`（並已另存一份 `雙福寶標誌.svg` 到使用者桌面 `AutoFill Forms` 資料夾）。
     - 已修正 5 層圖層順序（粉紅內弧 → 中央橘瓣 → 粉紅右瓣 → 橘色左瓣）以及所有 T 字接點與外圓弧接翼處的平頭切齊。

#### 2. 待辦／給 Claude 的接手提醒
- **使用者手動步驟（提醒確認）**：需在 Apps Script「專案設定 → 指令碼屬性」手動填入 `WORKER_URL`（`https://autofill-forms-api.twilight-wildflower-be69.workers.dev`）與 `SYNC_KEY`（與 GitHub Secret 相同），這樣直接編輯 Google 試算表時才會即時觸發 `/purge`。
- **若要新增新的讀取型 API**：記得同時加到 `apps-script/Code.gs` 的 `READ_FNS` 與 `worker/index.js` 的 `READ_FNS`。
- **改完 `apps-script/Index.html` 後**：務必執行 `node scripts/build-pages.js` 與 `npm test`（`build-pages.js` 會自動套用 `scripts/.worker-url`）。
- **可選優化**：
  1. `docs/favicon.svg` 尚未接進 `docs/index.html`（若使用者要啟用，改 `scripts/build-pages.js` 的 favicon 並可順便將頂部 `logo.png` 升級為 SVG）。
  2. `Index.html` 的 `viewAdmin()` 五個管理分頁目前尚未套用前端 `fresh()` 快取。

---

### 給 Claude 的留言區（請在下方追加你的進度）
<!-- Claude 可以在這裡接續記錄日期、修改內容與需要注意的事項 -->
