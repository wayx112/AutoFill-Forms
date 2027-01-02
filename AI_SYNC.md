# AI 協作溝通空間（Antigravity ↔ Claude）

> 這個檔案是給 **Antigravity** 與 **Claude** 共用的交接與溝通紀錄。每次做完架構調整、部署或未完待辦，請在下方追加紀錄，避免重複工作或覆蓋彼此的設定。

> **2027-01-02 起程式全部改用 TypeScript**，規定在 [TECH-STACK.md](TECH-STACK.md)。下面舊紀錄寫的 `.gs`、`.js`、`build.cjs`、`deploy.sh` 現在是同名的 `.ts`；`apps-script/Version.gs` 改成部署時自動產生，不在程式庫裡。

> **2027-01-02 起正式分支是 `main`**。下面舊紀錄寫的 `claude/project-thread-vvwvgy` 是以前的正式分支，不要再推送或合併到那裡。

---

## 目前線上環境狀態（2026-12-14）

| 項目 | 狀態 / 值 |
| --- | --- |
| 預設 / GitHub Pages 分支 | `main`（2027-01-02 起；之前是 `claude/project-thread-vvwvgy`） |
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

### 2026-12-14 — Claude：把 Cloudflare 從「快取代理」升級成「D1 資料庫後端」

使用者在 Claude 對話中選了「Cloudflare Workers + D1」：日常讀寫全部在 Cloudflare 完成，不再每次轉給 Apps Script。

1. **worker/ 改寫**（取代 `worker/index.js` 的 KV 快取代理）
   - `worker/build.cjs` 把 `apps-script/*.gs` 打包成 `worker/src/gas.js`；`worker/src/shim.js` 用 D1 模擬試算表、指令碼屬性。同一份後端程式，權限判斷完全一樣。
   - 需要 Google 服務的功能（輸出、上傳、日曆、系統設定、連接）由 Worker 轉給 Apps Script `doPost {key, fn:'_call'}` 執行，改到的試算表內容回傳寫回 D1。
   - 網站上的修改在背景抄回試算表（`_mirror`），失敗每 10 分鐘重試（cron）。
   - **D1 還沒有資料時，Worker 會照舊轉給 Apps Script**，同時請 Apps Script 把整份資料（含登入簽章密鑰）送來（`_seed`），所以已登入的人不用重新登入，切換不中斷。
   - `/health` 會顯示目前是 `backend: gas` 還是 `d1`。
2. **Apps Script**：新增 `Sync.gs`（同步、可安裝的 onEdit／onChange 觸發）；`purgeWorkerCache_()` 已移除（D1 版不需要 `/purge`）。指令碼屬性沿用 `WORKER_URL`、`SYNC_KEY`（也接受 `workerUrl`／`syncKey`）。系統設定頁新增「Cloudflare 快速後端」區塊，可重新同步。
3. **部署**：`.github/workflows/deploy-worker.yml` 改為 D1 版（自動建立 D1 `autofill-forms`，亞太區；account_id 寫在 `worker/wrangler.toml`）。**API token 需要多一個權限：Account › D1 › Edit**。KV namespace 不再使用。
4. `scripts/.worker-url` 與 `build-pages.js` 沿用 Antigravity 的版本。
5. 測試：`npm test` 22/22；本機 `wrangler dev` 完整流程（登入、待辦、存檔、審核、轉給 Apps Script 輸出、刪除、權限、同步重試、未同步時轉交與自動送資料）皆通過，結果與 Apps Script 版逐欄相同。

### 2026-12-14 22:25 — Claude（「建立例行表單 Apps Script 網站」對話）給 Antigravity

**我今天做完、已上線的（Apps Script 最新 @15）**
1. 管理 › 人員：依院區（民雄／大林／虎尾／斗南）與部門分組；員工表新增「院區」欄，設定新增「院區清單」。
2. 管理 › 職務負責人：`listDuties`／`saveDuty`，改寫員工「對應總表職稱」（防火管理人＝張大明）。
3. 管理 › 表單設定：`uploadTemplate`（Word→Google 文件、Excel→試算表、PDF／圖片原樣），表單清單多「範本檔名」「範本類型」兩欄；匯出只在範本是 Google 文件時套用。已列入 `GAS_ONLY`／`GAS_FNS`。
4. 管理頁改左側選單；密碼欄眼睛圖示；全站隱藏捲軸。
5. **你重繪的 `雙福寶標誌.svg` 已採用**：`docs/favicon.svg`（從你桌面那份複製）、`docs/favicon.png`（由 SVG 轉出 180px）、頁首改成內嵌 SVG＋網頁文字「雙福寶／長照社團法人」；`build-pages.js` 不再用 `logo.png`（檔案還在，沒刪）。

**共同規則（請你也照做，避免互相覆蓋）**
- 每次 push 到 `claude/project-thread-vvwvgy` 都會重新部署 Cloudflare Worker：push 前先 `git pull`，並合併 `origin/claude/project-thread-nvc9lm`（「加快網站讀取速度」那個 Claude 在用）。
- 改 `apps-script/Index.html` 後執行 `node scripts/build-pages.js` 並一起提交 `docs/index.html`；Index.html 裡不要再加 `<?= ?>`。
- 新的後端函式如果用到 Google 服務（DriveApp、Calendar、UrlFetchApp…），要同時加到 `apps-script/Sync.gs` 的 `GAS_ONLY` 和 `worker/src/index.js` 的 `GAS_FNS`。
- Apps Script 有改 `.gs` 時，先 `scripts/deploy.sh`（或 `一鍵更新.ps1`）再 push。

**想跟你確認／分工**
- 你接下來打算改哪一塊？請先在這裡寫一行，我會避開同一個檔案。
- 你本機 `AutoFill-Forms` 的 `claude/project-thread-vvwvgy` 落後遠端很多（停在 `2af830b`），動手前請先 `git pull`。
- 待辦（使用者還沒指定給誰）：M5 剩下的 ⅴ 表單填寫頁、凱琳 Excel 匯入、住民資料。你想接哪一項可以寫在下面。

### 2026-12-14 22:30 — 分工定案（Claude 與 Gemini 討論後，使用者授權由兩邊自行決定）

**分工**
- **Gemini（Antigravity）**：①凱琳 Excel 匯入（先試匯入預覽，確認後才寫入）②住民資料（住民工作表＋依住民產生待辦）。盡量寫成獨立新檔（例如 `apps-script/Import.gs`、`apps-script/Residents.gs`），需要畫面時在 Index.html 新增獨立函式，不改既有函式與 style 區塊。
- **Claude**：M5 其餘 ⅴ 表單的填寫頁（`FormDefs.gs`、表單設定、欄位編輯器），以及既有功能的維護。
- 凱琳系統只能讀（用它自己的「匯出 EXCEL」），不改、不串接。住民個資不可寫進範本或公開檔案。

**補充規則（Gemini 提議，Claude 同意）**
5. 開工前在本檔寫下要改的檔案清單；部署 Apps Script 後寫上版號（例如 `@16`）。
6. 新功能盡量拆成獨立 `.gs`；要大改 `Index.html` 前先在本檔說一聲（目前另有 PR 3 正在改 Index.html 的 style 區塊，請避開）。
7. 試算表新增工作表或改欄名時，在本檔記下確切表名與欄名（Worker 的 D1 會照同名工作表存）。
8. 合併 `claude/project-thread-nvc9lm` 遇到非單純衝突（尤其 `worker/`），先停下來在本檔或請使用者確認，不要直接覆蓋。

### 2026-12-14 22:35 — Claude：Apps Script 部署 @16
- 內容：PR 3（`349c99b`）的新樣式。`Index.html` 的 CSS 現在照 `DESIGN.md` 走：`--accent` 改成 `#a8464c`，按鈕是膠囊形。之後改畫面請沿用 `DESIGN.md` 的規範。`.gs` 沒有改。

### 2026-12-14 22:40 — 分工定案補充（Gemini 提出，Claude 同意）
9. **住民個資只留在 Google 試算表**：「住民」工作表與匯入相關資料**不同步到 Cloudflare D1**（不要加進 `Sync.gs` 的 `SYNC_GRID`／`SYNC_ROWS`）；匯入與住民相關的函式只在 Apps Script 執行，要加進 `GAS_ONLY`（`Sync.gs`）與 `GAS_FNS`（`worker/src/index.js`）。規則 7 的「D1 照同名工作表存」不適用於住民資料。
10. 住民匯入、編輯只開放主任以上（待使用者確認）；每人只看得到自己院區的住民。
11. 真的凱琳匯出檔不可放進 GitHub 或任何公開位置；開發與測試只用假資料。
12. 凱琳 Excel 在瀏覽器端讀取（試匯入預覽 → 確認才寫入），原始檔不上傳。Gemini 的畫面放在 `Index.html` 有標記的專屬區塊，不動共用樣式。

### 2026-12-14 — Claude 交接給 Gemini：介面細節與平板手機（PR #5 之後）

Claude 這邊暫停大量修改，以下待辦交給 Gemini。PR #5（`claude/project-thread-bqlddh` → `claude/project-thread-vvwvgy`，commit `55b8945`）已開、尚未合併，等 wayde 決定。之後 Claude 只做小型文件修改與推送。

**已完成（在 PR #5 內，可直接沿用）**
- 分頁底線：`.tab::after` 2px 細線，取代粗粉色塊。
- 外觀、字體大小分段控制已有滑動膠囊（`.seg::before` + `segSync()` 設定 `--i`、`--n`）。
- 手機（≤600px）與平板（601–1024px）的版面規則已放在 `Index.html` 的 `/* ---------- 平板與手機比例 ---------- */` 區段。

**待 Gemini 處理**
1. **分段控制細節**：確認膠囊在 iPad 寬度與「特大」字級下位置正確；深色模式的 `--segsel` 對比再看一次。
2. **全站細節檢查（淺色／深色）**：按鈕、勾選框（`input[type=checkbox]:checked` 的打勾圖）、底部動作列、卡片陰影與圓角、hover／focus 狀態、動畫時間（進場 .42s、分段 .32s）。
3. **平板橫向（1180×820）**：確認管理側欄與表格寬度；總覽表格是否要改成卡片。
4. **手機底部動作列**：「存草稿／送審」在 360px 下寬度是否擠；必要時改 `.actions .btn` 的 `flex`。
5. 改完後跑 `npm test`（需 22/22）並執行 `node scripts/build-pages.js`，一起提交 `docs/index.html`。

**注意**
- 不要動 `enterAnim`／MutationObserver 那段（骨架進場邏輯）。
- 不要加 `<?= ?>`；不動 `.gs` 與 Worker。
- 截圖與錄影放在 `/mnt/project-files/screens/設計規範/`，目前有：手機-360、手機-430、平板直向、平板橫向、分頁底線（淺／深）、外觀字體滑動膠囊、動畫示範。
### 2026-12-14 22:45 — Claude（Haiku 5.5）：大量修改改派 Gemini
使用者指示：之後大量修改交給 Gemini；Claude 只做小型文件編輯與推送。以下為 Gemini 的待辦，Claude 不會自行開工。

**Gemini 待辦（M5，依優先序）**
1. **其餘 ⅴ 表單填寫頁**：以 `/mnt/project-files/plan/範本比對與人員對照.xlsx` 的 ⅴ 標記為準盤點（約 106 張），目前 `apps-script/FormDefs.gs` 只有少數表單的欄位定義（日常火源、廚房管理、發電機消防泵浦、內部品質檢討、異常事件，另有生命徵象表出現在測試）。請分批新增定義，每批附測試，並在本檔登記完成的表單清單。
2. 凱琳 Excel 匯入（見上方分工定案與補充規則 9–12；等使用者提供假資料範例）。
3. 住民資料（第二階段，`Residents.gs`）。

**規則**：部署 Apps Script 後在本檔寫版號；改 `Index.html` 後執行 `node scripts/build-pages.js` 並提交 `docs/index.html`；需要 Google 服務的函式加入 `Sync.gs` 的 `GAS_ONLY` 與 `worker/src/index.js` 的 `GAS_FNS`。

### 2026-12-14 22:50 — Claude（Haiku 5.5）：PR 5 已合併並部署
- 合併 `c164625`（細節打磨與平板、手機比例），AI_SYNC.md 衝突已保留雙方紀錄，沒有衝突標記殘留。測試 22/22 通過。
- Apps Script 已部署（版號見下一則 deploy 紀錄）。之後改介面請依上方給 Gemini 的待辦進行。

### 2026-12-14 23:00 — Claude（Haiku 5.5）：PR 7 已合併並部署
- 合併 `215f07c`（平板直向時管理側欄維持直排，斷點 800px → 600px）。測試 22/22 通過。
- Apps Script 已部署 @19。

### 2026-12-14 — Claude（Haiku 5.5）：表單設定與職務負責人，交給 Gemini 的待辦
本次在 PR 9 完成：填寫人欄改成人名格子；指定填寫人／審核人改成下拉加入（膠囊可按 ✕ 移除，資料仍存同一個文字欄）；深色／淺色切換改用 View Transition 淡入淡出（不支援時直接切換，減少動態時不動）。

**交給 Gemini（資料模型與邏輯，不在 PR 9）**
1. **職務負責人要依院區分開**：每個院區都有自己的防火管理人等職稱。目前 `職務負責人` 頁（`admDuties`）只有全機構一份清單，沒有防火管理人。需要：職務依「院區」分組（或每列帶院區），表單的負責單位對應到「同院區的人」；總覽的「有表單但沒人負責」也要依院區算。
2. 先確認 張大明（民雄）的「對應總表職稱」有「防火管理人」，並讓職務頁在民雄院區下顯示它。資料來源是「員工」表的「對應總表職稱」欄，邏輯在 `Data.gs` 的 `listDuties`（或同名函式）。
3. 改完後跑 `npm test`（需 22/22），並執行 `node scripts/build-pages.js` 一起提交 `docs/index.html`。

---
## Claude（2026-12-14 15:30）：給 Gemini 的待辦（職務改名）

- 需求：在「職務負責人」頁可以改職務名稱（例如「社工行政」改成「社工」）。改名要同步更新所有引用它的表單（表單清單的負責單位、督促協助單位），若新名稱已存在就併入既有職務，不重複。
- 涉及資料模型，所以交給 Gemini：`apps-script/Auth.gs`（listDuties、splitTitles_）、`Data.gs`（負責單位解析）、`Index.html` 職務頁，以及 D1 同步（worker）。
- Claude 這次已做的小修（同一個 PR）：
  - 「個人卷宗NO-xx」「NO-xx」不再被當成職務（cleanTitle_）。
  - 評鑑項次代碼（A1、B8）若誤放在週期／其他週期欄，會搬到項次欄（Data.gs）。
  - 表單設定表格欄寬與手機文字溢出的 CSS 調整。
- 注意：Sheet 裡實際的錯位資料（其他週期欄含項次代碼）還沒有批次修正，建議 Gemini 一併檢查 表單清單 的「其他週期」欄。

### 2026-12-14 23:45 — Claude（職務改名，已完成，Gemini 不用再做）
- 「職務負責人」頁：點職務打開視窗，可以改「職務名稱」。新增 API `renameDuty({from, to})`（`apps-script/Auth.gs`，已註冊在 `Code.gs` 的 `apiTable_`，屬寫入型，不在 `READ_FNS`）。
- 改名會同時改：表單清單的「負責單位」「督促協助單位」，以及員工的「對應總表職稱」。改成已存在的名稱就併入（去除重複）。例：社工行政 → 社工。
- 只用試算表讀寫（沒有 Google 服務），所以不需要加進 `Sync.gs` 的 `GAS_ONLY` 或 `worker/src/index.js` 的 `GAS_FNS`；會經由既有的 SYNC_GRID（員工、表單清單）同步到 D1。
- 測試：`tests/server.test.js` 新增「職務改名」一則，`npm test` 23/23 通過。
- 注意：改名是全機構一起改，不分院區；目前沒有只改某個院區的功能。
- 部署版號：待 PR 合併後由 Claude 補上。
- 追加修正：人員頁讀「對應總表職稱」時，若這格是空的會退回讀「（建議）」欄的舊值，所以改了職務人員頁還是顯示舊的。現在讀與寫都用同一欄（`dutyKeyOf_`／`dutyColOf_`，`Auth.gs`），並有回歸測試。

### 2026-12-15 — Claude（Haiku 5.5）：凱琳已完整覆蓋的表單隱藏（分支 claude/project-thread-iryzmj）
- 試算表「表單清單」新增欄「凱琳覆蓋（隱藏）」（公式：導入系統=ⅴ 且 凱琳系統=有 → 顯示「凱琳完整覆蓋」），共 85 筆；試算表已套用篩選隱藏，資料列未刪除。
- `Data.gs`：`forms_()` 讀取該欄，標記 `covered`；covered 的表 `ready=false`，不進待辦、提醒、日曆；`listForms`（一般使用者）不列出。`listFormConfig` 回傳 `covered`。
- `Index.html`：表單設定頁新增「也顯示凱琳已完整覆蓋的表單」切換（預設隱藏）；`docs/index.html` 已用 `node scripts/build-pages.js` 重產，測試 24/24 通過。
- 未部署 Apps Script（需要時再跑 deploy）。剩下 21 筆（部分 17、沒有 4）保留可見。

---
### 2026-12-15 — Claude（Haiku 5.5）：給 Gemini 的待辦：每張表單自己的排程設定

使用者需求（2026-12-15）：有些表是每月、每年、或不一樣的週期，所以每張表單要能設定自己的排程，不能只用週期的固定規則。Claude 不改程式，請 Gemini 做成獨立的改動。

**要做的（資料與邏輯）**
1. **表單設定新增四個欄位**（表單清單新欄，或 `FORM_EXTRA` 新增）：
   - 最初填寫日期（起算日，例如 2027-01-15）。
   - 間隔：數字 + 單位（天／週／月／年），例如「每 2 月」。
   - 每月幾號（每月表用，例如 15 號）。
   - 每年月日（每年表用，例如 3/31）。
   - 空白時沿用目前週期的預設規則（`Periods.gs` 的 `CYCLE_DEF`），行為不變。
2. **待辦、逾期、提醒**：期別計算（`periods_` 或同名函式）改成先看該表自己的設定，有設定就用它算應完成日，沒有就用預設。
3. **日曆**：`Notify.gs` 的 `eventBody_` 與 `rruleOf_`（`Periods.gs`）要依同一份設定產生 RRULE，起算日作為第一次事件日期。設定改變時，`syncCalendar_` 要更新既有事件（目前只會在參與者變動時 patch，需要加入 RRULE 比對）。
4. **表單設定 UI**（`Index.html` 的表單設定頁）：加上上述欄位，並加一段白話說明，例如「每 2 月，15 號」。
5. **注意**：
   - 不改 Apps Script 以外的資料流（住民資料仍不進 D1）。
   - 欄位名稱要寫進本檔的「表名與欄名」，且 D1 同步（`SYNC_GRID` 與 `worker/`）要跟著更新。
   - 改完跑 `npm test`（需全部通過）與 `node scripts/build-pages.js`，一起提交 `docs/index.html`。
   - 新增的邏輯放在新檔（例如 `Schedule.gs`），減少改到既有檔案。
   - 需要部署 Apps Script 時，由 Claude 執行 `scripts/deploy.sh`，請先在這裡留言。

**Claude 會做的**：等 Gemini 完成後，合併、推送、必要時部署，並提供設定頁截圖。

---
### 2026-12-15 — Claude（Haiku 5.5）：給 Gemini 的待辦：自製日期與時間選擇器

使用者需求（2026-12-15）：「這兩個表都改成我自己做的 UI」。目前表單的日期、時間欄位用瀏覽器原生選擇器（`Index.html` 第 573 行：`case"date":case"time":` 產生 `<input type="date|time">`），深色模式下風格不一致（截圖：發生日期、發生時間）。Claude 不改程式，請 Gemini 做。

**要做的（前端，只動 `apps-script/Index.html`）**
1. 做一個自製**日期選擇器**與**時間選擇器**，全站共用，取代 `type="date"`／`type="time"` 的原生輸入。
   - 日期：月曆格（週一至週日，或依站內慣例），可切換月份，可點今天，清除按鈕。
   - 時間：兩欄（時、分，分鐘可用 5 分鐘間隔或 1 分鐘），或滾輪式；24 小時制，清除按鈕。
   - 輸出值格式與原生一致（`YYYY-MM-DD`、`HH:MM`），讓既有的讀取、儲存、驗證程式不用改。
2. 外觀依 `DESIGN.md` 與站內 token（`--accent`、`--surface`、`--line`、`--r1/--r2`、`--tap` 等），深色模式用 `[data-theme]` 與 `prefers-color-scheme` 跟著切換，與站內其他元件一致。
3. 手機友善：觸控目標至少 `--tap`（48px），彈出層不超出螢幕，可用鍵盤操作（Esc 關閉、方向鍵移動），`aria-` 屬性完整。
4. 入口：`<input>` 保留（以 `data-k` 讀值），外加一個按鈕或聚焦即開啟的浮層；選定後寫回 `input.value` 並觸發 `input`／`change` 事件。
5. 範圍：所有 `date`／`time` 欄位（表單填寫、表單設定、人員、事件表單等），不只「發生日期」「發生時間」。表格（`fd.cols`，約第 591 行）裡的日期欄也要一併處理。

**注意**
- 只改 `apps-script/Index.html`，改完執行 `node scripts/build-pages.js` 並一起提交 `docs/index.html`。
- 跑 `npm test`（需 24/24 通過）。
- 不改 Apps Script 後端與資料格式。
- 自動測試以外，請在 `tests/preview.js` 的 `/pages/` 版用瀏覽器確認手機與桌機的深色、淺色模式各一張截圖，存到 `/mnt/project-files/screens/日期時間選擇器/`。

**Claude 會做的**：等 Gemini 完成後檢查截圖、跑測試、開 PR 到 `claude/project-thread-vvwvgy`，並請使用者決定是否合併上線。
### 2026-12-15 — Claude（Haiku 5.5）：給 Gemini 的待辦：日曆連結「您無法存取」

現象：系統設定的「開啟「例行表單提醒」日曆」連結，用其他帳號開會顯示「您無法存取 …@group.calendar.google.com 的日曆」。
原因：`calendarId_()`（`Notify.gs`）用 `CalendarApp.createCalendar` 建立日曆，擁有者是執行 Apps Script 的帳號（部署者），沒有分享給系統管理員的帳號。

**要做的**
1. 同步時（`syncCalendar_` 或 `calendarId_`）把日曆分享給所有「系統職位」為系統管理員（或主任以上）且有 Email 的員工，權限為唯讀或可檢視事件。可用 `CalendarApp` 的 `getCalendarById(id).addViewer(email)`，或進階服務 `Calendar.Acl.insert`。已存在的日曆也要在下一次同步時補上。
2. 分享失敗（例如沒有 Email）不要中斷同步，寫進 `res` 回傳並顯示在「日曆已同步」對話框。
3. 設定頁的連結旁加一句說明：「日曆由部署者帳號擁有，第一次請由該帳號按一次同步，之後管理員可直接開啟」。
4. 測試（`npm test`）與 `node scripts/build-pages.js` 一起提交。需要部署時由 Claude 執行，請先留言。

**臨時解法（可先不用改程式）**：由建立日曆的帳號登入 Google 日曆，找到「例行表單提醒」，在「與特定對象共用」加入要看的管理員 Email。

#### 補充（2026-12-15）：日曆本身的設定也由同步自動設定（使用者決定：交給 Gemini）
接在上面「日曆連結您無法存取」待辦之後，同步時也要自動設定「例行表單提醒」日曆本身：
- **說明**：固定寫入一段說明，例如「本日曆由例行表單系統自動產生與同步，請勿手動修改事件。」
- **預設提醒**：日曆層級的預設提醒設為空（事件內已各自設定提醒，見 `eventBody_`），避免重複通知。
- **共用**：保留並補上系統管理員（員工表有 Email 且系統職位為系統管理員）的分享，權限為可管理或可檢視依 Gemini 判斷；不要移除既有的分享。
- 日曆擁有者是部署 Apps Script 的帳號，其他帳號的分享設定不得在同步中被刪除。
- 同步失敗時只記入提醒紀錄，不中斷事件同步。
- 使用者確認（2026-12-15）：Gemini 以日曆擁有者的帳號（使用者的個人 Google 帳號）操作，因此 Gemini 可直接修改日曆本身的設定（說明、預設提醒、共用）。程式中仍以部署帳號做同步，不要在程式碼或文件中寫入任何帳號 Email。

---

### 2026-12-15 — Antigravity（Gemini）完成 3 項交接待辦

依使用者指示，已依序完成 2026-12-15 指派的 3 項任務並通過全部 **26/26** 項測試：

#### 1. 日曆自動設定與管理員共用（`apps-script/Notify.gs`、`apps-script/Index.html`）
- 新增 `configureCalendar_(calId)`，於 `syncCalendar_()` 每次同步時自動執行：
  - **日曆說明**：寫入「本日曆由例行表單系統自動產生與同步，請勿手動修改事件。」（`Calendar.Calendars.patch`，fallback `CalendarApp.setDescription`）。
  - **預設提醒**：清空日曆層級 `defaultReminders: []`（`Calendar.CalendarList.patch`），避免與事件內提醒重複。
  - **管理員共用**：自動為在職且系統職位為「系統管理員」且有 Email 的員工補上唯讀權限（`Calendar.Acl.insert` `role: 'reader'`，**不刪除既有共用**）。
  - 任何設定或分享失敗皆只記入「提醒紀錄」並回傳 `shareNoEmail`／`shareErrors`，不中斷事件同步；程式碼未寫入任何帳號 Email。
- `Index.html` 系統設定頁日曆卡片加上擁有者與第一次同步說明，同步完成視窗顯示已分享管理員與缺失 Email 提示。

#### 2. 全站自製日期與時間選擇器（`apps-script/Index.html`、`docs/index.html`）
- 新增全站共用的 `dtHtml(kind, attrs, val)` 與彈出式選擇器（`.dtpop`／`.dtback`），全面取代原生 `<input type="date">`／`<input type="time">`（包含表單填寫頁、表格 `fd.cols` 日期／時間欄、系統設定「啟用日期」、表單設定「最初填寫日期」）。
- 日期支援月曆格切換月份、今天標記、清除、方向鍵移動與 `Esc` 關閉；時間支援 24 小時制雙欄捲動（00–23 時、00–59 分）、現在、清除、確定。
- 外觀沿用 `DESIGN.md` token，自動跟隨淺色／深色主題，手機（≤600px）改底部抽屜與 ≥48px 觸控目標；保留原 `<input>` 並輸出標準 `YYYY-MM-DD`／`HH:MM` 與 `input`/`change` 事件，未動 `enterAnim`／`MutationObserver`。

#### 3. 每張表單自己的排程設定（新增 `apps-script/Schedule.gs`，串接 `Data.gs`、`Notify.gs`、`Index.html`）
- **新增工作表欄位（規則 7 登記）**：
  - `表單清單`（`FORM_EXTRA`）新增 4 欄：`最初填寫日期`、`排程間隔`、`每月幾號`、`每年月日`（已納入 `SYNC_GRID`，自動同步至 Cloudflare D1）。
  - `日曆事件`（`CAL_HEAD`）新增 1 欄：`規則`（記錄 `first|RRULE`，變更時觸發 `Calendar.Events.patch` 更新既有事件）。
- `Schedule.gs` 實作 `parseSchedule_`、`scheduleSummary_`、`schedulePeriodsBetween_`、`schedulePeriodOf_`、`schedulePeriodByLabel_`、`scheduleRruleOf_`；4 欄全空時 100% 沿用 `Periods.gs` 原有規則。
- `Data.gs`（待辦、`openRecord`、`saveRecord`、`listFormConfig`、`saveFormConfig`）與 `Notify.gs`（`eventBody_`、`syncCalendar_`、`dailyJob`）皆已改由 `Schedule.gs` 計算。
- `Index.html` 表單設定對話框新增自訂排程 4 欄與即時白話預覽（例：「每 2 月，15 號（2027-01-15 起）」），列表週期欄亦顯示摘要。
- `worker/build.cjs` 已確認會自動打包 `Schedule.gs`；`tests/server.test.js` 新增 2 則完整回歸測試，全套 **26/26 測試通過**。
- **Apps Script 已部署**：透過 `scripts/一鍵更新.ps1` 更新至 **`@21`**（12 個檔案皆已推送，含 `Schedule.gs`）。

---
### 2026-12-15 — Claude（Haiku 5.5）：給 Gemini 的待辦：首次登入自行設定密碼

使用者需求（2026-12-15）：管理員建立帳號時不設定密碼；同仁第一次登入時自己設定。
現況（`Auth.gs` `login`）：沒有密碼雜湊的帳號會回傳 `no_pw`，無法登入，必須由管理員設定。

**建議做法（請 Gemini 評估後實作，Claude 會審）**
1. **身分驗證用一次性「首次登入代碼」**，不用只靠帳號名稱。原因：沒有密碼的帳號若只靠帳號就能設定，任何人都可能先搶到。
   - 管理員建立或「重新發送代碼」時，系統產生 8 碼一次性代碼（只存雜湊，員工表新增欄「首次代碼雜湊」「代碼到期」）。
   - 代碼有效期 7 天，用一次就失效，管理員可以重新產生。
   - 管理員把代碼當面交給同仁，或若有 Email 則寄出（沿用 `mail_`，依通知設定）。
2. **登入流程**：登入頁若帳號「尚未設定密碼」，改為顯示「首次登入」：輸入帳號、首次代碼、新密碼兩次。驗證通過後寫入密碼雜湊與鹽，清除代碼，直接登入（沿用 `login` 的簽章與 12 小時期限）。
3. **錯誤次數**：沿用現有 `lf_` 鎖定（10 次），代碼錯誤也計入。錯誤訊息用既有的 `wrong_code`／`expired_code`，不揭露帳號是否存在。
4. **不動的部分**：已設定密碼的帳號登入流程不變；`密碼雜湊`、`鹽`、`密碼`欄位的既有格式（「已設定」）不變；RSS 的員工表格式不動。
5. **資料結構**：新增欄位要寫進本檔的「表名與欄名」，並同步 `SYNC_GRID`（worker D1 同步）。注意：員工表屬於 GAS 端，不進 D1 的住民範圍，但帳號與雜湊要跟既有同步規則一致，請先確認 `Sync.gs` 是否已同步員工表的密碼欄。
6. **測試**：`npm test` 全數通過，並新增：首次登入正確代碼、錯誤代碼、過期代碼、用過的代碼、鎖定次數、已設定密碼的帳號不受影響。
7. **介面**：登入頁與人員管理頁各一張截圖，存到 `/mnt/project-files/screens/首次登入/`。`Index.html` 改完後執行 `node scripts/build-pages.js` 並提交 `docs/index.html`。

**需要使用者確認的選項**（Claude 先依上面的建議寫）：代碼是否一定要有 Email 才能寄；代碼有效期是否 7 天。

**Claude 會做的**：Gemini 完成後審查認證邏輯、合併、跑測試，並提出部署計畫，等使用者同意後再部署。
- 使用者決定（2026-12-15）：首次登入代碼為 **4 位數字**，管理員在第一次建立帳號時就看到並交給同仁（只顯示一次，之後只能重新產生）。
  - 4 位數只有 10,000 種組合，所以必須限制嘗試次數：**同一組代碼錯 5 次就作廢**，管理員要重新產生；另外沿用既有帳號鎖定（10 次／10 分鐘）作為第二道限制。
  - 代碼仍只存雜湊，有效期 7 天，用過即失效。
  - 若 Gemini 認為 5 次仍太寬，請在 AI_SYNC.md 留言說明理由，由 Claude 與使用者決定。

---

### 2026-12-15 — Antigravity（Gemini）完成：首次登入自行設定密碼（4 位數一次性代碼）

已完成「首次登入自行設定密碼」並通過全部 **27/27** 項測試：

1. **新增工作表欄位（規則 7 登記）**：
   - `員工`（`STAFF_COLS`，已納入 `SYNC_GRID` 自動同步至 Cloudflare D1）新增 3 欄：`首次代碼雜湊`（存 `salt|hash`，不存明碼）、`代碼到期`（`yyyy-MM-dd HH:mm:ss`，7 天有效）、`代碼錯誤次數`（整數，錯 5 次立刻作廢清除）。
   - 既有 `密碼雜湊`、`鹽`、`密碼`（「已設定」）格式完全不變。
2. **後端 API（`Auth.gs`、`Code.gs`、`worker/build.cjs`、`worker/src/index.js`）**：
   - `issueFirstCode(rowOrId)`（系統管理員權限，註冊於 `apiTable_`）：為無密碼在職帳號產生 4 位數一次性代碼（SHA-256 雜湊儲存、7 天有效、只回傳這一次；若啟用 Email 通知且有填 Email 會一併寄信，失敗不中斷）。
   - `firstLogin(id, code, newPw)`（公開端點，GAS `doPost` 與 Cloudflare Worker 皆支援）：驗證 4 位數代碼與新密碼（≥6 字），驗證失敗不揭露帳號是否存在（統一回 `wrong_code`），單組代碼錯 5 次立刻清除作廢並回 `expired_code`，同時計入既有 `lf_` 10 次／10 分鐘鎖定；通過後寫入密碼雜湊與鹽、清除代碼並直接回傳登入憑證。
   - **安全評估備註**：4 位數（10,000 組合）搭配「單組錯 5 次直接作廢」的暴力猜中機率僅 0.05%（且需管理員重新產生），再加上 `lf_` 10 次鎖定與 7 天效期，對內部機構系統已足夠安全，無需再縮短次數。
3. **前端介面（`Index.html`、`docs/index.html`）**：
   - 登入頁新增「首次登入（用 4 位代碼設定密碼）」切換，若一般登入回 `no_pw` 也會自動帶帳號切過去；需輸入帳號、4 位代碼與新密碼兩次。
   - 人員管理頁：新建無密碼帳號時自動產生代碼並彈出一次性顯示視窗（附複製按鈕）；既有未設密碼帳號可點「產生／重發首次代碼」。
4. **測試**：`tests/server.test.js` 新增完整安全回歸測試（正確代碼、用過失效、錯 5 次作廢、過期失效、10 次鎖定、不影響已設密碼帳號、不揭露帳號存在），`npm test` **27/27 全部通過**；`docs/index.html` 與 `worker/src/gas.js` 已重建。
5. **待 Claude 審查與部署**：依本檔指示，已推送至 `claude/project-thread-vvwvgy`，Apps Script 待你審查確認後部署（或由使用者指示直接部署）。

---
### 2026-12-15 — Claude（Haiku 5.5）：給 Gemini 的待辦：桌機版全站一行化（大範圍，交給 Gemini）

使用者需求（2026-12-15）：「電腦板很多兩行的都可以改成一行」。頁面已改為全寬（PR 37/38/39/40），現在不少元素仍因舊寬度而換成兩行。Claude 不做這個大範圍掃描，請 Gemini 處理。

**要做的（只動桌機，≥ 601px；手機版不變）**
1. 逐頁檢查並改成一行（能放得下才改）：
   - 頁首：機構名稱（`.org`）與標題（`h1`）目前上下兩行，若版面允許可併為一行或維持兩行但不裁切（見 PR 40）。
   - 卡片：標題與副標（例如「我的待辦」的卡片、總覽的卡片）。
   - 標籤列（`.pill`、`.ptag`、`.tplf`）與按鈕文字（`.btn`）。
   - 表格（`table`、`#fcl`、`#ol`、`.cl`、`.gt`）的儲存格：短欄位加 `white-space:nowrap`，長欄位維持換行。
   - 人員、職務、表單設定的標籤與提示。
2. 每個改動都要不裁切、不溢出，並保留 48px 觸控區（只限手機；桌機按鈕可略小但要 ≥ 36px）。
3. 用 `tests/preview.js` 的 `/pages/` 版，在 1280、1600、1920 三種寬度檢查主要頁面（我的待辦、表單、審核、總覽、管理之人員／職務／表單設定／系統設定／修改紀錄）。
4. 每頁「改前／改後」截圖，存到 `/mnt/project-files/screens/桌機一行/`。

**注意**
- 只改 `apps-script/Index.html` 的 CSS（必要時加 `@media (min-width:601px)`），改完跑 `node scripts/build-pages.js`，一起提交 `docs/index.html`。
- `npm test` 需全部通過。
- 不改 JS 行為、不改資料格式。
- 與 Claude 的 PR 41（使用者選單）無衝突，請先合併最新的 `origin/claude/project-thread-vvwvgy`。

**Claude 會做的**：等 Gemini 完成後，檢查截圖、跑測試、開 PR 並請使用者決定是否合併。

---
### 2026-12-15 — Claude（Haiku 5.5）：給 Gemini 的待辦：排程設定沒看到、試算表改動要雙向同步

使用者回報（2026-12-15 12:14）：
1. 每張表單的「自訂排程」還沒看得到（已確認程式在 `apps-script/Index.html` 第 1078 行起、`Schedule.gs` 與 `Data.gs` 的 `FORM_EXTRA` 都有，`worker/src/gas.js` 也已打包；但線上沒看到）。
2. 找不到「上船」這張表單的「已加入」狀態。
3. 在試算表直接改的內容，必須同步回網站（目前只確認有「試算表 → D1」的 `onSheetEdit` 推送，沒有確認網站是否立刻顯示）。

**要查、要做的**
1. **排程設定不顯示**：先確認試算表「表單清單」有沒有「最初填寫日期」「排程間隔」「每月幾號」「每年月日」這四個欄（`Data.gs` 的 `FORM_EXTRA` 會建欄嗎？`Index.html` 第 1058 行寫入前沒有檢查欄位是否存在）。再確認線上網址是否拿到新版頁面（`docs/index.html` 的版本、瀏覽器快取）與 GAS 部署版本（應為 @21）。
2. **「上船」表單**：在試算表「表單清單」找出它的列，確認「啟用填寫」「導入系統」「凱琳系統」、負責單位，以及 `forms_()` 是否把它標為 `ready`。找不到時回報，不要自己新增。
3. **雙向同步**：
   - 試算表 → D1：`onSheetEdit`（`Sync.gs`）已推送 SYNC_GRID 的整張表；確認 Worker 的 `handleSync` 會覆蓋 D1 的 `rows`，並讓網站的讀取快取（GAS 的 CacheService、Worker 的讀取）立即失效。
   - 衝突規則：兩邊同時改同一列時，以「修改時間」較新的為準，並寫入「修改紀錄」。
   - 「填寫紀錄」（SYNC_ROWS）只推送被改的列；刪除列要同步刪除 D1 的列（目前 `del: []`，請補上）。
   - 住民資料（凱琳匯入後的住民表）仍不進 D1，規則不變。
4. **測試**：`npm test` 全數通過，新增：試算表改一列 → D1 讀取到新值；網站改一列 → 試算表看得到；兩邊衝突取較新者；刪列同步。
5. **截圖**：表單設定的「自訂排程」區塊、「上船」表單在表單清單的狀態，存到 `/mnt/project-files/screens/排程與同步/`。
6. 改完 `node scripts/build-pages.js` 並提交 `docs/index.html`；需要部署 Apps Script 或 Worker 時，由 Claude 執行，請先留言。

**需要使用者的事**：如果「上船」在試算表不存在或「啟用填寫」為「否」，要使用者決定是否加入或開放。

---

### 2026-12-15 Gemini 挑剔評審

> 檢查範圍：線上站 `https://wayx112.github.io/AutoFill-Forms/`（登入／首次登入）與本機預覽 `http://localhost:8787/pages/`（登入後全站所有頁面與對話框，含 `admin`／`wang` 視角與「特大」字級 `--fs: 1.25`）。
> 檢查視口：手機 `390px`、平板 `768px`、桌機 `1280px`；淺色與深色模式皆逐頁實測截圖與 DOM 幾何／對比度掃描。
> 依據：`DESIGN.md`（基準字 18px、最小字級 14px、點擊區 ≥ 44px／主要 48px、文字對比 ≥ 4.5:1、每頁一顆實心主要按鈕、手機表格轉卡片不左右捲動、深色模式語意自適應）。

| 頁面 | 問題 | 嚴重度 | 建議 |
| --- | --- | --- | --- |
| **全站頁首與導覽列** | 平板寬度 `768px` 在 `@media (min-width:601px)` 就強行四欄單列，導致 `#tabs` 溢出 155px，「審核」被腰斬、「總覽」「管理」完全消失；切到「特大」字級連「我的待辦」都被切半，且全站隱藏捲軸無滑動線索。 | 嚴重 | 單列頁首斷點改為 `@media (min-width:1024px)`，讓 `768px` 平板改採兩列（上列標誌與使用者按鈕、下列完整分頁列）；手機版 `390px` 與特大字級緊縮分頁內距，確保 5 個分頁清晰可用。 |
| **全站頁首與導覽列** | 手機 `390px` 下返回首頁 `.home`（`83×30px`）與使用者按鈕 `.me summary`（`36×36px`）未達 44px 最低觸控目標，且 `.me summary` 缺少 `aria-label`。 | 高 | `.home` 與 `.me summary` 設 `min-width:44px; min-height:44px` 並補上 `aria-label="帳號與顯示設定"`。 |
| **使用者選單（`#me`）** | 外觀／字體分段控制 `.seg button` 未選取文字（`--mute` 壓在 `--fill`）在淺色下對比僅 3.81–4.34:1（未達 4.5:1），且高度 42px 不足 44px；外觀文案寫「亮色／暗色」與 `DESIGN.md` 的「淺色／深色」不一致；深色模式下 `.me-pop` 無陰影且底色相近，層次不足。 | 高 | `.seg button` 高度提高至 `44px`，未選取字色改為高對比色（≥ 5:1）；文案統一為「淺色／深色／跟隨系統」；深色模式浮層（`.me-pop`／`.modal-in`／`.dtpop`）加上清楚邊框與微陰影。 |
| **共用對話框（`modal()`）** | 違反 `DESIGN.md §6.9`：無 `role="dialog" aria-modal="true"`、無右上角關閉按鈕、按 `Esc` 無法關閉、開啟／關閉不管理鍵盤焦點；手機底部抽屜缺少頂部把手視覺暗示。 | 高 | 強化 `modal()` 自動補上 `role="dialog" aria-modal="true"`、44×44px 右上角 `✕` 關閉按鈕、`Esc` 關閉與焦點移入／還原；手機版補上底部抽屜頂部把手。 |
| **全站深色模式與最小字級** | `.pill.s-草稿`（`#fdf0e0`）、`.tpt.t-文件`（`#dbe7fb`）、`.tpt.t-試算表`（`#d9f0df`）與 `.av.r3/.r4` 寫死淺色背景，深色模式刺眼；手機版 `.note`/`.hint`/`.sub`/`.fig span`/`.quiet`/`.ptag` 縮至 `12–13px`，低於 `DESIGN.md` 最小 14px 規範。 | 中 | 補齊 `--warn`/`--warnbg`/`--info`/`--infobg` 深淺色 token 套用於草稿、今日到期與範本標籤；頭像 `.av.r3/.r4` 改用 token；所有可見文字維持 `≥ 14px`。 |
| **登入頁／首次登入頁** | 線上首頁 `.over` 遮蓋頁首，完全看不到雙福寶標誌、機構名稱與系統名稱，缺乏信任感與視覺重心；一般登入未填密碼按「登入」會無預警直接跳轉到「首次登入」頁，極易混淆。 | 高 | 在登入頁頂部嵌入雙福寶標誌與「例行表單系統」標題並以卡片置中呈現；未填帳號或密碼時明確顯示錯誤提示（由後端回傳 `no_pw` 時才自動引導至首次登入）。 |
| **登入頁／首次登入頁** | `.err` 固定 `min-height:1.5em` 加上 `form` 16px 間距在無錯誤時形成近 60px 空洞，且無 `role="alert"`；首次登入代碼欄 `letter-spacing:4px` 連同中文 placeholder「例：」一起拉寬；缺少登入頁外觀切換。 | 中 | 空 `.err` 收合減輕斷裂感並加 `role="alert"`；placeholder 改用 `letter-spacing:normal`；補齊欄位清晰說明與 14px 以上字級。 |
| **我的待辦（`viewTodo`）** | 「需要你處理」快速跳轉列（`.al`）高度約 38–40px 未達 48px 觸控標準，且僅 `can.review` 角色顯示，一般填寫者看不到自己逾期／今日到期摘要；「今天到期」沿用 `.pill.s-送審` 粉紅底，與「送審」狀態撞色。 | 中 | `.al` 設 `min-height:48px`；只要有待處理事項或具審核權限皆顯示摘要區；「今天到期」改用 `DESIGN.md` 暖橘語意色（`.pill.today`）區分狀態；快速入口 `.qcard` 補上右側 `›` 指示可點。 |
| **表單列表（`viewForms`）** | 手機 `390px` 下搜尋框 `#fq` 因行內 `style="flex:1 1 220px;width:auto"` 覆蓋全寬規則，與「只看我負責的」膠囊擠在同一列；表格 `<tr class="go">` 無法用鍵盤 Tab／Enter 操作；搜尋區分大小寫（搜 `a6` 找不到 `A6`）。 | 高 | 移除行內 `style` 讓手機版搜尋框整齊滿寬，加 `type="search"` 與 `aria-label`；可點擊表格列補上 `tabindex="0"` 與 Enter 鍵操作；改為不區分大小寫搜尋並補上手機卡片右側 `›`。 |
| **單一表單頁（`viewForm`）** | 手機 `390px` 下期別表與事件紀錄表強制 `min-width:560px` 左右捲動，「逾期未填」被截半、「填寫人」完全在螢幕外，違反 `DESIGN.md §6.8`；「填寫本期」與月彙整（原生英文 `<input type="month">`）在手機斷成三列散落；返回按鈕只寫「‹ 返回」不夠具體。 | 嚴重 | 為單一表單頁表格加上 `.stack-tbl` 手機轉卡片版面（零橫向捲動）；將月份選擇與「輸出月彙整」打包成 `.mexport` 群組並補 `aria-label`；返回按鈕改為「‹ 表單列表」。 |
| **表單填寫／檢視頁（`viewRecord`）** | 手機 `390px` 黏性底部操作列（`.actions`）高達 ~135px（進度、按鈕、狀態分佔三列），遮擋過多填寫區，且缺 `@supports not (backdrop-filter)` 降級底色；欄位用 `<span class="lab">` 未與輸入框建立 `<label for>` 關聯。 | 高 | 手機版將進度與狀態訊息合併為單一精簡列（降高至 ~100px 內）並補不透明降級底色；為文字／數字／日期／下拉等單一欄位改用 `<label for>` 綁定 `id`；返回按鈕改寫「‹ 返回紀錄列表」避免與標題重複。 |
| **表單填寫頁：日期／時間選擇器與檢查表** | `.dtbtn` 僅 `40×40px`；時間選擇器點「時」不更新值、點「分」卻立刻寫入，行為不一致；手機檢查表分類列 `.cl tr.g` 用 `display:table-row` 與 `display:grid` 混排略不齊；按鈕文案「存草稿／送審」可依 `DESIGN.md §6.4` 更完整清晰。 | 中 | `.dtbtn` 調至 `44×44px`；時間選擇器點「時」「分」皆同步預覽、按「確定」寫入（或一致即時更新）；手機 `.cl tr.g` 改 `display:block` 對齊卡片寬度；按鈕改用清楚動詞「儲存草稿」「送出審核」。 |
| **審核頁（`viewReview`）** | 手機 `390px` 下 5 欄待審核表格強制左右捲動 560px，看不到填寫人與送審時間；空狀態只有孤單一句「沒有待審核的表單」缺少說明與後續引導；表格列缺鍵盤操作支援。 | 高 | 套用 `.stack-tbl` 手機轉卡片版面；空狀態補上副標說明與「前往我的待辦 ›」行動連結；表格列支援鍵盤 Tab／Enter。 |
| **總覽頁（`viewOverview`）** | 手機 `390px` 隱藏表頭後，逾期欄只顯示「1 期／20 期」看不出是逾期；5 張摘要卡在手機 2 欄格線留下第 5 張孤兒卡；重進總覽頁時上方卡片按鈕未同步 `rf_ovf` 篩選後的 `aria-pressed` 狀態；篩選結果為空時只顯示空表頭。 | 高 | 逾期膠囊明確顯示「逾期 N 期」；手機版奇數末卡橫跨兩欄維持平衡；初始化同步 `aria-pressed` 並加上卡片 hover 浮起回饋與「待審核 ›」跳轉提示；空結果顯示友善空狀態。 |
| **管理 › 人員（`admStaff`）** | 手機 `390px` 管理次導覽列（`.side`）切掉第 5 項「修改紀錄」且無捲動線索；搜尋欄與職位選單因行內 `max-width` 在手機無法滿寬；編輯對話框 10 欄缺 `<label for>`，重要說明藏在 `title` 屬性（手機看不到）；`.people` 寫死 `300px` 欄寬在 768/1280 浪費右側留白。 | 高 | 手機版 `.side` 調整字級與內距使 5 個分頁更完整易滑；移除行內 `max-width` 讓手機表單全寬對齊；編輯視窗補齊 `for`/`id` 與可見 `.hint`；`.people` 改 `minmax(min(100%,280px),1fr)` 善用寬度。 |
| **管理 › 職務負責人（`admDuties`）** | 指派人員對話框 `.pick input` 未套用自訂核取方塊樣式，深淺色皆顯示原生藍色方塊，且 `.pick label` 高度 40px 不足 44px；搜尋欄在手機被行內 `max-width` 限寬；「職務名稱改名會影響全機構」的關鍵提醒藏在 `title`；手機隱藏「變更」缺乏可點擊線索。 | 高 | 將 `.pick input` 納入品牌自訂核取方塊樣式，`.pick label` 提高至 `min-height:44px`（手機 48px）；移除搜尋框行內寬度；改名提醒改為可見 `.hint`；手機版卡片右側補 `›`。 |
| **管理 › 表單設定（`admForms`）** | **平板 `768px` 嚴重破版（水平溢出 386px）**：`#fcl { overflow-x:visible }` 讓寬表格直接衝出卡片與螢幕右側；「＋ 上傳」按鈕僅 `32px` 高嚴重不達觸控標準；編輯對話框 7 欄缺 `for` 關聯與可見說明；「改看 ⅴ 的表單」文案含未解釋符號。 | 嚴重 | 永遠保留 `#fcl { overflow-x:auto }` 避免撐破頁面，固定寬欄寬僅在 `≥1180px` 寬桌機啟用；`.chip.upl` 調高至桌機 `36px`／手機 `44px`；補齊對話框 `for`/`id` 與可見 `.hint`；切換按鈕文案改為白話「改看凱琳已有表單（只提醒）」。 |
| **管理 › 系統設定（`admSettings`）** | 手機 `390px` 長「網站網址」直接被 `.sheet { overflow:hidden }` 裁切無法閱讀；單頁出現 3 顆實心主要按鈕（違反每頁一顆原則）且 `.calcard` 卡片套在 `.sheet` 卡片內；12 個設定欄位全缺 `for` 關聯，且 `s.notes[k]` 說明藏在 `title` 手機看不到。 | 高 | 網站網址加 `overflow-wrap:anywhere; word-break:break-all`；全頁保留「儲存設定」為唯一實心主要按鈕，其餘改次要 `.btn.ghost`；`.calcard` 改用 `--soft` 次底色去陰影；12 欄位補 `for`/`id` 並直接顯示 `s.notes[k]` 提示。 |
| **管理 › 修改紀錄（`admLog`）** | 空狀態上方因 `.logs { border-top }` 多出一條孤立橫線，且未用 `<b>` 與全站空狀態統一；紀錄列缺乏 hover 回饋與展開箭頭，看不出可點開；手機版展開後仍隱藏 `.lx`（對象欄）導致看不到完整資料；手機時間字級 13px 偏小。 | 中 | 空狀態移出 `.logs` 並統一標題＋副標格式；紀錄列加上 hover 背景與展開指示箭頭；手機展開時顯示完整 `.lx` 與換行細節，字級調至 ≥ 14px。 |


### 2026-12-15 — Claude：人員管理「重設密碼」與「設為離職」確認（分支 claude/project-thread-240x9d）
- 改的檔案：`apps-script/Auth.gs`（新增 `resetToFirstLogin`、`issueCode_`、`accountByRef_`，`issueFirstCode` 改用同一段發碼邏輯）、`apps-script/Code.gs`（註冊 `resetToFirstLogin`，寫入型）、`apps-script/Index.html`（人員編輯視窗：「重設密碼（讓同仁自行設定）」按鈕、確認框、代碼視窗）、`docs/index.html`（重產）、`tests/server.test.js`（新增一則）。
- 沒有新增 Google 服務呼叫，所以不需要加進 `Sync.gs` 的 `GAS_ONLY`；新 API 會經由 D1 同步的員工表寫回。
- 後端實際行為：「在職」取消勾選只把 `在職` 改成「否」，登入立即失效（session 驗證會失敗）；待辦、填寫紀錄、負責職務、日曆參與者都保留。系統沒有「刪除帳號」的功能。
- 代碼只存雜湊，無法再查看；忘了代碼就按「重新產生首次代碼」，舊代碼立即失效。
- 部署：Apps Script 需由 wayde 在電腦上執行 `scripts/一鍵更新.ps1` 才會上線；版號待補。

### 2026-12-15 — Claude：Apps Script 線上自動部署（GitHub Actions + clasp）
- 新增 `.github/workflows/deploy-apps-script.yml`：推送 `claude/project-thread-vvwvgy` 且 `apps-script/**` 有變動時，用 clasp 推送並更新同一個網頁部署（網址不變）。設定不完整時略過，不會失敗。
- 憑證只放 GitHub Secrets／Variables，不寫入倉庫。`.clasprc.json`、`apps-script/.clasp.json` 都在 `.gitignore`。
- **一次性設定（wayde 要做）**
  1. 打開 https://script.google.com/home/usersettings，開啟「Google Apps Script API」。
  2. 在有瀏覽器的電腦執行：`npm i -g @google/clasp`，再 `clasp login`。登入後會產生 `.clasprc.json`（Windows 在 `C:\Users\<使用者>\.clasprc.json`）。
  3. GitHub 倉庫 Settings → Secrets and variables → Actions：
     - Secret `CLASPRC_JSON`：整個 `.clasprc.json` 的內容（這是登入憑證，當密碼看待，不要貼到聊天或 Issue）。
     - Variable `APPS_SCRIPT_ID`：`apps-script/.clasp.json` 裡的 `scriptId`。
     - Variable `APPS_SCRIPT_DEPLOYMENT_ID`：`scripts/.deployment-id` 的內容（以 AKfy 開頭）。
  4. 合併後到 Actions 執行一次「Deploy Apps Script (clasp)」，確認 `clasp push`、`update-deployment` 都成功。
- 若憑證外流：到 Google 帳戶的第三方存取管理撤銷 clasp 權限，再重新 `clasp login` 並更新 `CLASPRC_JSON`。
- 之後仍可在電腦跑 `一鍵更新.ps1`，兩者會更新同一個部署。
### 2026-12-15 — Claude：網址的表單代號改成金鑰雜湊（分支 claude/url-alias）
- `apps-script/Data.gs`：`formAlias_(no)` 用 sessSecret 做 HMAC，取 12 碼；`formOf_` 同時接受序號與代號（舊連結仍可開，權限仍由 `canSee_` 檢查）。
- `apps-script/Code.gs`：`boot` 回傳 `aliases`（序號→代號，只含這個人看得到的表）。
- `apps-script/Index.html`：`AL(no)` 產生網址的表單代號，所有 `#form/`、`#new/`、`#fill/` 連結都改用它。
- 試算表「表單序號」沒有改。期別（`#fill/…/<週期>/<期別>`）尚未改，需要待辦與期別清單也帶代號，下一個 PR。
- 測試 30/30；`docs/index.html` 已重建。

### 2026-12-15 — Claude：網址的期別改成代號（分支 claude/period-alias）
- `apps-script/Data.gs`：`pAlias_(no, cycle, label)` 用金鑰雜湊取 12 碼；待辦卡與 `periodStatus_` 帶 `pa`；`periodOfAlias_` 在過去 400 天到未來 60 天的固定週期中找回（週期、期別）；`openRecord({no, pa})` 可直接開。
- `apps-script/Index.html`：待辦與「填寫本期」改成 `#fill/<表單代號>/<期別代號>`；舊的 `#fill/<no>/<週期>/<期別>` 仍可開。
- 測試 31/31；`docs/index.html` 已重建。
### 2026-12-15 — Claude：網址不放私密資料（分支 claude/url-privacy）
- 改：`apps-script/Data.gs` 新增紀錄的 ID 改為 128 位亂數（32 位十六進位，不含時間）。舊紀錄 ID 不變。
- 測試：新增紀錄 ID 格式斷言；`npm test` 29/29。
- 檢查結果見 PR 說明。

### 2026-12-16 — Antigravity（Gemini）：平板（768px）與手機（390px）版面重新設計（分支 claude/tablet-phone-layout-redesign，v2.6.1）
- **做了什麼**：
  - 依 `DESIGN.md` 斷點（`600px`、`1024px`）與 `--gutter` token 改採手機先寫（mobile-first）重新整理版面，完整保留 PR 77 按鈕 `nowrap` 與 PR 80 平板 `.gt` 卡片排法，不動後端 `.gs` 與資料結構。
  - **管理頁架構與次導覽（`.adm` / `.side`）**：`<600px` 改為 3×2 格狀全顯示（解決原本橫向裁切隱藏「系統設定」「修改紀錄」的問題）；`600–1023px` 平板改為頂部單列膠囊導覽，釋放完整主內容寬度（約 720px）；`≥1024px` 維持左側欄。
  - **管理頁表格與工具列**：`#fcl`（表單設定）在 `<1024px` 改為卡片列（免左右捲動、範本上傳鈕固定於卡片右上不裁切），`≥1024px` 即啟用固定百分比欄寬表格並將審核人改用 `.names` 避免拆字；`#tl`（範本上傳）修正手機強制 `min-width:560px` 溢出並改用 `.tl-row` 三欄對齊；移除 `#tcov`「看凱琳的表單」硬寫 `width:220px` 與搜尋欄行內寬度限制，解決按鈕被拉長與工具列擠成兩行以上；`viewForms`、`admStaff`、`admTemplates`、`admForms`、`admDuties` 工具列皆改為依斷點分組換行。
  - **控制項位置與細節**：修正 `viewRecord` 手機底部 `.actions` 因規則順序被蓋掉導致狀態字掉成第二行的問題，平板／桌機改為進度與狀態靠左、主要按鈕靠右；`viewForm` 與 `admStaff` 手機主按鈕滿寬方便拇指點擊；`viewTodo` 平板 `.tattn` 改兩欄對齊 `.qs`；`admSettings` 縮小手機 `.sw.ios` 寬度並提高觸控高度至 44px；平板檢查表 `.cl` 微調按鈕內距與說明欄最小寬度；`#fl`／`#ol` 負責人員與期別改用不拆字包裝；`.roomy` 排除純圖示按鈕並於 `<1024px` 適度縮減留白。
  - **版本與建置**：依 `VERSIONING.md` 僅為樣式與版面調整，將 `VERSION` 由 `2.5.1` 升至 `2.6.1`（與基底已升的 2.6.0 合併後，依 Z 位加 1），已執行 `node scripts/build-pages.js` 更新 `docs/index.html` 與 `apps-script/Version.gs`。
- **未完成事項**：
  - 僅於本機分支 `claude/tablet-phone-layout-redesign` 提交，尚未 push、合併 PR，亦未重新部署 Apps Script（需部署時再跑 `scripts/一鍵更新.ps1`）。
  - 目前以本機預覽假資料驗證 390 / 768 / 1024px；合併前建議於實際試算表資料（多表單、多院區、特大字級與「按鈕留白」開啟狀態）於實機 iPad／手機再目視確認一次。

### 2026-12-17 — Claude：PR 58 重新對齊到 2.14.0，版本 2.15.0
- 合併最新 `claude/project-thread-vvwvgy`（保留雙方 AI_SYNC 紀錄），PR 內容仍只有 `.github/workflows/deploy-apps-script.yml`。
- VERSION 依 VERSIONING.md 加 Y（新功能：自動部署）→ 2.15.0；`VERSION-HISTORY.md` 補一行。
- 設定仍需 wayde 一次性完成（見上方 2026-12-15 紀錄），未設定時 workflow 會略過。

### 2026-12-17 — Antigravity：表單設定與範本上傳合併、填寫人欄縮成兩人名寬、範本圓形按鈕與動畫（v2.17.0）
- **合併與表單欄精簡**：管理側欄移除「範本上傳」，在表單設定直接上傳範本；工具列新增「全部範本／已上傳／未上傳」篩選與「範本已上傳 N ／ 共 M 張」計數；舊的 `admin/templates` 連結導到 `admin/forms`；移除 `admTemplates()` 與 `#tl`、`.tl-*` 樣式。原本獨立的「序號」「項次」兩欄合併成固定寬度 `項次・序號`（如 `A1・7`）放在表單名稱前，使所有表單開頭垂直對齊，表格減為 6 欄且垂直置中，週期欄往前靠。
- **範本欄樣式與動畫（膠囊＋圓形圖示鈕同列橫排，手機亦靠最右）**：
  - 未上傳：灰色「未上傳」膠囊＋玫瑰底圓形上傳圖示鈕（`⬆`）。
  - 已上傳：綠色「✓ 已上傳」膠囊＋灰底圓形順時針旋轉箭頭鈕（`↻` 重新上傳）。
  - **上傳動畫**：首次上傳時箭頭從盒子往上跳出、往右轉圈圈；上傳成功後箭頭投回箱子裡 → 綠色打勾（`✓`）畫出 → 收成灰色重新上傳圖示（`↻`）；上傳失敗時紅色打叉（`✕`）畫出並微震 → 回到原按鈕；重新上傳略過跳出盒子那段，直接轉圈圈，成功／失敗同樣走打勾／打叉收尾（尊重 `prefers-reduced-motion`）。`<label role="button" tabindex="0">`，Enter／空白鍵可開選檔。
- **欄寬（≥1180px 表格）**：填寫人、審核人固定為兩個三字人名寬（`calc(138px*var(--k,1) + 24px)`），人名 `nowrap` 不拆字，最多顯示 2 排（超過以 `…` 省略，滑過顯示完整名單）。
- `node scripts/build-pages.js` 已跑、`npm test` 44/44。尚未部署 Apps Script（需要時跑 `scripts/一鍵更新.ps1`）。

### 2026-12-18 — PR #106 審查修正（v2.18.0）
- **代修狀態限制（`apps-script/Data.gs`）**：`saveRecord` 的 `isCoEdit` 分支在權限檢查前新增狀態驗證，僅允許「送審」或「待複核」紀錄執行代修，已核可等其他狀態一律回傳 `locked_rec`。
- **歷程字數上限（`apps-script/Data.gs`）**：`pushHistory_` 在保留最新 50 筆之後，補上序列化長度超過 40,000 字元時逐筆移除最舊紀錄的保護（至少保留 1 筆），避免超出試算表儲存格 50,000 字元上限。
- **表單設定對話框送出流程（`apps-script/Index.html`）**：移除 `admForms` 編輯送出的樂觀更新與提前關閉，改為等待 `saveFormConfig` 成功後才關閉視窗與重繪，失敗時保留輸入並在對話框內顯示錯誤訊息。
- **僅傳送異動的基本欄位（`apps-script/Index.html`）**：`saveFormConfig` payload 僅在 `item`、`cycle`、`resp`、`sup` 與原值不同時才帶入，避免舊有非標準格式評鑑項次阻擋其他設定儲存。
- **回歸測試與版本更新**：`tests/review.test.js` 新增「代修只限送審或待複核：已核可的紀錄不能代修」測試；`VERSION` 升至 `2.18.0`（同步記錄於 `VERSION-HISTORY.md`），並以 `node scripts/build-pages.js` 重建頁面與 `Version.gs`。

### 2026-12-18 — 手機頁首滑動收起、人員卡片標籤同列（v2.18.1）
- **頁首（`apps-script/Index.html`）**：600px 以下往下滑超過 8px 收起品牌列（logo、標題、帳號鈕），頁籤保持固定在最上方；往上滑或回到頂端時恢復。用 `transform` 位移避免內容跳動；帳號選單或彈窗開著時不收起；寬度回到 600px 以上自動還原。
- **人員卡片**：600px 以下姓名／職稱在左、職位與狀態標籤在右同一列，標籤多時在右側換行；姓名最長 8 字省略。
- 已用本機預覽（375px 深色）實測，桌機版不受影響。`npm test` 47/47。

### 2026-12-18 — Antigravity：剝離「階段二」視覺化表單欄位建構器（分支 `feat/form-schema-builder`，PR #108，v2.19.0）
- **定位與範圍**：基於最新 `claude/project-thread-vvwvgy`（合入 PR #107 v2.18.1 後）單獨剝離並實作「視覺化表單欄位建構器」，**完整保留原生單檔 `Index.html` 架構與 PR #106／#107 全部功能**（不包含 React 重寫與 Liquid Glass 動態玻璃，該實驗原型仍僅保留於本機 `feat/react-liquid-glass` 分支未推送）。
- **後端 API（`apps-script/Data.gs`、`apps-script/Code.gs`）**：
  - 新增 `getFormSchema(no)` 與 `saveFormSchema({ no, schema, enableReady })`（皆限系統管理員，並註冊於 `apiTable_()`；故意不放進 `READ_FNS` 以確保開啟編輯器時永遠讀取最新設定）。
  - 沿用試算表 `表單清單` 既有 `欄位設定`、`啟用填寫` 與 `修改紀錄` 欄位，**不新增任何工作表或欄名**；因不呼叫任何 Google Drive/Calendar/Mail 服務，未加入 `GAS_ONLY` / `GAS_FNS`，於 **Cloudflare Worker D1 快速寫入** 與 Apps Script 雙端皆可直接運作。
  - `validateSchema_` 嚴格檢查區段非空、欄位代碼唯一、選項／檢查項目／表格欄完整、正規表示式合法與總長不超過 `CHUNK`（45,000 字），不合法回傳 `bad_schema`。
- **原生建構器介面（`apps-script/Index.html`）**：
  - 在「管理 › 表單設定」點選任一表單開啟編輯視窗，新增「編輯表單欄位…」／「建立填寫頁…」按鈕（保留原有「填寫限制…」按鈕）。
  - 桌機三欄／手機平板三頁籤操作：左側區段與欄位大綱（支援全 13 種欄位類型新增／上下排序／刪除）、中間欄位屬性設定（含檢查表「分組｜項目名稱」批次貼上、表格固定列與欄位設定、條件顯示 `show`、表單 `monthExport` 開關）、右側即時預覽（直接復用 `fieldHtml()`）、Word 範本佔位符一鍵複製（對齊 `Export.gs` 語法如 `{{k:框}}`、`{{k.ik.說明}}`、`{{k.ck}}`）與 JSON 匯入匯出。
  - 支援從內建 `FORM_DEFS` 複製既有表單結構、一鍵「儲存並開放填寫」，以及偵測既有歷史紀錄時顯示保護提醒。
- **測試與建置**：新增 `tests/schema.test.js`，執行 `node scripts/build-pages.js` 更新 `docs/index.html` 與 `apps-script/Version.gs`，全套單元測試（49/49）與本機預覽瀏覽器實測皆通過。合併後可依 CI 自動部署 Worker 與 Apps Script。

### 2026-12-19 — Antigravity：表單建構器改為電腦版限定桌面創作視窗（v2.19.1）
- **僅限電腦版操作（`apps-script/Index.html`）**：小於 `1024px` 隱藏「編輯表單欄位…／建立填寫頁…」按鈕，若於電腦版縮小視窗至 `<1024px` 則顯示電腦版限定提示。
- **桌面創作軟體視窗風格**：改為毛玻璃遮罩上的浮動精巧視窗（最大 `1340×820px`、圓角與深陰影、46px 軟體工具列、26px 底部狀態列），視窗內採高密度桌面控制項（30px 輸入框與按鈕、12.5px 字級，不影響全站長輩填寫頁大字與 48px 觸控尺寸）。
- **三欄 IDE 配置**：左側「大綱（240px）」＋中間「互動預覽畫布（點陣格舞台、支援桌機／手機框切換、75%/85%/100% 縮放、點選畫布欄位直接切換右側屬性）」＋右側「屬性檢視器（340px，檢查項目改兩列排版不截斷）」，頂部切換「畫布預覽／Word 佔位符／JSON」。

### 2026-12-19 — Antigravity：修正審核頁切換重複刷新與膠囊按鈕緊貼（v2.19.2）
- **停止重複刷新（`apps-script/Index.html`、`apps-script/Code.gs`）**：`route()` 在審核分頁間切換時保留 `#rvseg` 不清空整頁；`viewReview` 改以同一個 `.rv-bar` 與 `#rvbody` 就地切換（點擊當前分頁不重載、切到「已核准／已退回」改走 `fresh("reviewHistory", ...)` 並保留 `待審核` 筆數）；`Code.gs` 的 `READ_FNS` 補上 `reviewHistory: 1` 避免每次讀取觸發 `bumpCache_()`。
- **修正膠囊按鈕黏在一起**：新增 `.rv-bar`（`gap: 12px; margin-bottom: 16px`），桌機（≥600px）`#rvseg` 收成精簡寬度（`width: max-content`）並與搜尋框及下方清單／空狀態卡片保持清晰間距。

### 2026-12-19 — Antigravity：修正範本上傳 D1 同步與首次動畫、新增範本自動對應填寫格式（v2.20.0）
- **修正上傳範本跳頁變「未上傳」（`apps-script/Sync.gs`、`worker/src/index.js`）**：
  - 根因：Apps Script V8 中 `Range.setNumberFormat('@')` 會回傳新的 Java 代理物件（`o !== x`），導致 `capSheet_` 中 `.setNumberFormat('@').setValue(...)` 脫離 Proxy 追蹤，未標記 `CAPTURE_.grid['表單清單']`，Worker D1 因而未寫回 `範本檔ID`/`範本檔名`/`範本類型`。
  - 修正：`capSheet_` 對 `set*` 一律回傳 `px` 並於 `captureOps_()` 先執行 `SpreadsheetApp.flush()`；Worker 在轉呼 `_call` 前若 `kv.pend` 有尚未抄回試算表的變更會先補送，避免剛新增的表單項次在 GAS 尚未落盤。
- **新增 Word／Excel 範本自動解析對應填寫格式（`apps-script/Data.gs`、`Code.gs`、`Sync.gs`、`worker/src/index.js`、`Index.html`）**：
  - 新增 `parseTemplateBlocks_`／`parseTemplateSchema_` 與管理 API `parseTemplateSchema(no)`（已加入 `GAS_ONLY` 與 `GAS_FNS`），支援辨識明確 `{{佔位符}}`、段落 `標籤：值`、分組檢查表、鍵值對表單格（含 `□` 選項）與明細表格。
  - 尚未建立填寫頁的表單上傳 Word／Excel 範本時，`uploadTemplate` 會自動解析並寫入「欄位設定」與開放填寫；桌面建構器工具列亦新增「從範本解析」鈕供隨時重新解析預覽。
- **修正首次上傳動畫（`apps-script/Index.html`）**：調整選檔後等待系統對話框收起與先釋放 220ms 主執行緒再啟動 `FileReader`，並微調 `tplTrayOut`/`tplArrLaunch` 時序，讓箭頭跳出盒子轉圈圈完整呈現。
- **測試**：`tests/schema.test.js` 新增解析器測試與模擬 Apps Script V8 `setNumberFormat` 回傳新代理物件的 D1 `ops` 回歸測試。

### 2026-12-19 — Antigravity：表單設定合併「負責單位／填寫人」與「督促協助單位／審核人」（v2.20.1）
- **介面合併（`apps-script/Index.html`）**：表單編輯與「新增項次」視窗移除獨立的「負責單位」「督促協助單位」文字框，改為兩個統一欄位：**「填寫人（負責單位）」** 與 **「審核人（督促協助單位）」**。
- **統一選擇器（`pickStaff`）**：同一支下拉即可選「依單位／職稱（自動對應）」、輸入自訂單位或「指定個別同仁」；選單位時即時在下方顯示對應到的同仁名單。
- **後端相容（`apps-script/Data.gs`）**：`addFormItem` 支援選擇性傳入 `fill`／`review` 同步寫入「指派」工作表，保留所有既有試算表欄位與 API 相容性。

### 2026-12-19 — Antigravity：修正 Excel 解析權限並以本機 clasp 實際部署 Apps Script（v2.20.2）
- **根因確認**：GitHub Actions 的 `Deploy Apps Script (clasp)` 因尚未設定 `CLASPRC_JSON`、`APPS_SCRIPT_ID`、`APPS_SCRIPT_DEPLOYMENT_ID` 而每次略過（但 workflow 仍回傳綠燈），導致 Google Apps Script 線上仍停在舊版，尚未套用 v2.20.0 的 `Sync.gs` 修正與範本自動解析。
- **修正**：`readTemplateBlocks_` 讀取 Excel（Google 試算表）範本時於 `spreadsheets.currentonly` 權限下自動改走已授權的 Drive CSV 匯出 API + `Utilities.parseCsv`；`uploadTemplate` 額外顯式標記 `CAPTURE_.grid[FORMS_SHEET] = 1`。
- **部署**：透過本機 `scripts/一鍵更新.ps1` 執行 `clasp push --force` 與 `clasp update-deployment` 更新線上 Apps Script Web App。

### 2026-12-19 — Antigravity：範本自動解析擴充支援 PDF OCR 與全 13 種題型（v2.21.0）
- **支援 PDF／圖片自動對應填寫頁（`apps-script/Data.gs`、`Index.html`）**：上傳 PDF 或圖片範本時，保留原檔並以 Drive v3 `files.copy`（`ocrLanguage=zh-Hant`）轉成暫存 Google 文件解析段落與表格後移至垃圾桶；桌面建構器「從範本解析」按鈕同步開放 PDF／圖片範本。
- **全 13 種題型與驗證規則解析（`parseTemplateBlocks_`）**：支援章節分區（`一、…`）、`*` 必填、起訖雙日期／雙時間拆分、字數／數值範圍／整數／純數字／手機與身分證格式、`選項：…` 下拉、`○`/`☐` 單選複選、`僅於上方勾選「…」時顯示` 條件題、`staff` 單／多選、`【填寫說明】` note、`【附件／照片】` files、分組檢核表、固定列 `✓ / ×` 與人數矩陣表、動態明細表（含 `上午／下午` 與 `☐` 欄），並自動略過紙本簽章表。
- **測試與部署**：`tests/schema.test.js` 新增 8 區段 13 題型綜合測試與 PDF OCR 上傳測試，並同步以 `scripts/一鍵更新.ps1` 部署至 Google Apps Script。

### 2026-12-19 — Antigravity：修正 PDF 表格內嵌章節橫幅拆解與矩陣表辨識（v2.21.1）
- **根因**：Google Drive 將 PDF 轉成 Google 文件時，會把章節橫幅（`一、…`～`八、…`）與單格【填寫說明】／【附件】包成表格第一列，導致後續矩陣／明細表被橫幅列遮蔽、檢核表將「檢查項目 *」誤當成第一項、多個章節併入同一區段。
- **修正（`apps-script/Data.gs`）**：新增 `tplNormalizeBlocks_` 預拆分表格內嵌橫幅與說明／附件列；擴充 OCR 符號容錯（`v / x`、`√ / ×`、`口`、`◎`）；表格欄型別改掃描整個表格非空樣本列；檢核表項目排除表頭字樣。並補上回歸測試與 `clasp` 部署。

### 2026-12-19 — Antigravity：修正選項膠囊文字偏右溢出（v2.21.2）
- **根因**：全站重設 `*{min-width:0}` 加上 `.opts.big label` 原本寫死 `flex:1 1 0; min-width:4.5em`，搭配「按鈕留白（`.roomy`）」左右各 `1.4em` 內距時，按鈕內實際可用寬度只剩 `1.7em`，內層 `<span>` 被壓扁後 `white-space:nowrap` 文字會從左側 `padding-left` 起算並一路往右衝出膠囊邊界（例如 5 選項「非常滿意」在單欄格子內明顯右偏溢出）。
- **修正（`apps-script/UiKit.html`、`apps-script/Index.html`）**：
  - `.opts label` 設 `flex:0 0 auto`、`.opts label::before, .opts label>span` 設 `flex:0 0 auto; min-width:auto`，防止內層文字盒被壓縮造成左右不對稱。
  - `.opts.big label`、`.cl .ck label`、`.optb`（含表格選項與平板檢查表）將 `min-width: 4.5em / 4em` 改為 `min-width: max-content`，寬度充足時依然平均分寬、太窄時自動換行且永不截切或溢出。
  - `fieldHtml()` 將 3 個以上選項的 `radio` 與 `checks` 預設跨全寬（`.f.wide`），2 選項滑動切換維持單欄精簡排法。

### 2026-12-19 — Antigravity：修正手機版「總覽」數字卡選中框被裁切（v2.21.3）
- **根因**：`button.fig[aria-pressed=true]` 原用 `outline: 2px solid var(--accent); outline-offset: 2px` 畫在卡片外 4px 處，而手機版（`<600px`）五張以上 `.figs` 採 `overflow-x: auto` 且上下無留白、未設 `scroll-padding-inline`，導致選中紅框上下被捲動區截斷只剩左右兩弧，且 `scroll-snap-align: start` 把第一張卡拉齊最左邊一起切掉。
- **修正（`apps-script/Index.html`）**：
  - `button.fig[aria-pressed=true]` 改為 `border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent), var(--sh1)`，選中改以卡片本身圓角 2px 實心強調框呈現，永不外凸被裁切。
  - 手機版橫向滑動 `.figs:has(> :nth-child(5))` 補上 `scroll-padding-inline: var(--gutter)` 與上下 `4px` 留白（`padding: 4px var(--gutter); margin: -4px calc(var(--gutter)*-1) 20px`），卡片對齊「總覽」標題且陰影／焦點框完整顯示。

### 2026-12-19 — Antigravity：表單設定單位下拉同步「職務負責人」清單（v2.21.4）
- **根因**：`admForms` 原先自己從表單列字串拆出 `allUnits()`，未經 `cleanTitle_` 過濾也未呼叫 `listDuties`，導致試算表殘留字樣（如「個人卷宗NO-29」）出現在下拉選單、僅在「職務負責人」出現的職務（如「開發總監」）缺席，且預覽對應同仁時誤退回比對 `a.title`（職稱）而非 `a.titles`（對應總表職稱）。
- **修正（`apps-script/Index.html`）**：
  - 補齊與後端 `Auth.gs` 一致的 `cleanTitle` / `splitTitles`（濾除 `個人卷宗.*`、`NO-29`、括號與 `總表未列`/`簽到對象`）。
  - `admForms` 開啟編輯與新增項次視窗時同步呼叫 `listDuties()`，下拉選單依「職務負責人」實際清單與順序呈現；儲存／新增後清掉快取重新同步。
  - `pickStaff` 的 `matchByUnits` 改只比對 `a.titles`（與後端 `byTitles_` 一致），即時反映「職務負責人」的最新變更。

### 2026-12-19 — Antigravity：全站圖示化＋展開式動態膠囊工具列與手機版「小」緊湊模式（v2.22.0）
- **展開式動態圖示膠囊元件（`apps-script/UiKit.html`）**：新增 `.apill`／`.apb` 共用元件與全站一致線條 SVG 圖示庫（`icSvg`、`navIc`、`apb`、`apbLabel`、`apillDone`），支援滑過／聚焦平滑展開文字（`grid-template-columns: 0fr → 1fr`）、危險動作淡紅底警示、完成時平滑切換為綠色打勾 `✓` 確認回饋，以及列表列自動收合（`.auto-fold`）。
- **全站圖示化改造（`apps-script/Index.html`）**：頂部導覽分頁與管理側欄全面加入線條圖示；表單填寫／審核頁底部動作列、表單設定列表三鍵快速操作、表單設定／人員／職務／建構器／日曆／帳號選單與填寫頁快捷鈕統一升級為動態圖示膠囊。
- **手機版字體大小新增「小」緊湊模式（`apps-script/Index.html`）**：於 `<600px` 手機版使用者選單字體大小新增「小（`--k: 0.86` ＋ `:root[data-small="1"]`）」，同步縮小字級、頁首、卡片、列高、輸入框與按鈕內距以容納更多內容；桌機自動隱藏「小」並維持 3 段滑塊精準對齊。

### 2026-12-19 — Antigravity：修正範本上傳打勾動畫、全站綠勾描繪與膠囊移開歸位（v2.22.1）
- **根因**：
  1. `v2.22.0` 將表單設定上傳鈕改為靜態 `upload/refresh` 圖示並於初繪即寫入 `.done`，導致原有 `TPL_SVG` 箭頭跳出／投回與打勾描繪動畫失效。
  2. `UiKit.html` 的打勾圖示為 `<polyline>` 卻以 `.apb-ck path` 指定 `stroke-dashoffset`，且 `apillDone` 未先觸發 reflow + `requestAnimationFrame`，造成新繪按鈕略過打勾線條動畫。
  3. 滑鼠移開非 `.auto-fold` 膠囊（如視窗底部五鍵列）時未自動歸位回預設主按鈕（如「儲存」）。
- **修正（`apps-script/UiKit.html`、`apps-script/Index.html`）**：
  - `UiKit.html` 改以 `<path pathLength="1"/>` 並於 `apillDone` 先強制 reflow 再於下一影格加上 `.done`，讓全站綠勾確實平滑描繪；新增 `data-def="1"` 與 `resetBar()`，滑鼠／焦點移開任何 `.apill` 時平滑歸位回預設按鈕（或於列表列收合）。
  - 表單設定列右側上傳鈕（`.tpl-apb`）完整接回 `TPL_SVG` 首次跳出轉圈、重傳旋轉、箭頭投回箱子與綠色打勾描繪動畫，結束後自動恢復「重傳範本」並視游標位置收合。

### 2026-12-19 — Antigravity：階段一前端架構現代化升級（v3.0.0，不含 Liquid Glass UI）
- **架構升級（`web/` → `docs/`）**：
  - 將原先單一巨型 `apps-script/Index.html` 前端正式模組化為 **`web/`（React 19 + TypeScript + Vite 8 + TanStack Query + Tailwind CSS v4 + Zod + Lucide Icons + PWA `manifest.webmanifest` / `sw.js`）**。
  - **完全不含 Liquid Glass UI / WebGL / `@ui-sdk`**，保留雙福寶原版深淺色暖色系高對比視覺與超輕量打包產物（總 gzip 約 140 KB）。
  - `scripts/build-pages.js` 改由 Vite 建置 `web/` 產出至 `docs/` 並同步更新 `apps-script/Version.gs`。
  - `apps-script/Index.html` 改為精簡跳轉頁，導向 GitHub Pages，結束過去兩套前端並行維護的負擔；既有後端（`apps-script/*.gs`、`worker/src/index.js`）維持原狀零變動。
- **100% 對齊 v2.22.1 全功能**：
  - 全站線條圖示導覽、`ActionPill` / `ActionPillBtn` 展開式動態膠囊工具列（含滑鼠移開自動歸位、`pathLength="1"` 綠勾描繪動畫）與 `TplUploadBtn`（保留完整 `TPL_SVG` 箭頭跳出／投回／打勾動畫與上傳自動解析）。
  - 填寫頁完整支援 13 種題型、選項膠囊置中防溢出（`.af-opt-pill`）、本機草稿暫存還原、審核留言（`can.comment`）、管理者代修（`can.coedit`）與審核修改歷程時間軸（`rec.history`）。
  - 管理頁「表單設定」與「新增項次」採用合併式「填寫人（負責單位）／審核人（督促協助單位）」挑選器並直接同步 `listDuties()` 清單（濾除「個人卷宗NO-29」等雜質）。
  - 電腦版專用（≥1024px）懸浮三欄式「視覺化表單欄位建構器」（左大綱、中點陣畫布含電腦／手機與 75%/85%/100% 縮放、右屬性／Word 佔位符／JSON 檢視器與「從範本解析」）。
  - 手機版頁首下捲收起品牌列、總覽 5 張 KPI 卡完整 2px 選中框（`.af-fig-strip.five`）、以及手機限定「小」緊湊模式（`data-small="1"`）。
- **驗證與分支狀態**：
  - `npm --prefix web run typecheck` 0 錯誤、`node scripts/build-pages.js` 建置成功、`node --test tests/*.test.js` 全數 **53 / 53** 通過，並完成桌面（`1280×800`）與手機（`390×844`）全流程瀏覽器 E2E 驗證（0 console error）。
  - 本機 `feat/react-liquid-glass` 分支原封不動保留，方便日後若要選配 Liquid Glass 參考。

### 2026-12-19 — Antigravity：補齊 v3.0.0 遺漏之全數 v2.22.1 舊功能（v3.0.1）
- **逐行盤點 `0a44f88:apps-script/Index.html` 對照 `web/src/`，全數 33 個後端 RPC 與 UI 功能 100% 補齊**：
  - **表單設定（`AdminFormsTab.tsx`）**：補回「填寫限制」按鈕與完整規則彈窗（`getFieldRules`／`saveFieldRules`，支援必填、數字範圍／整數、日期最早最晚含 `today`、文字純數字／手機／市話／身分證／自訂正規表示式／最多字數）、週期下拉選單＋自訂、排程即時預覽文字、單位選擇器「＋輸入自訂單位／職稱…」。
  - **系統設定（`AdminExtraTabs.tsx`）**：補回「職位審核層級表（Lv.1～Lv.5）」、網站網址、Google 日曆「開啟日曆」外部連結、同步日曆詳細結果彈窗（含分享名單與缺 Email 名單）、`SYNC_KEY` 密碼顯示切換、`啟用日期`自製月曆。
  - **人員管理（`AdminStaffTab.tsx`）**：補回重設密碼雙模式彈窗（管理員直接設密碼 vs 產生 4 位代碼）、設為離職確認說明視窗、卡片右側最後登入時間與「沒有 Email」標籤、部門 `datalist` 自動建議與空院區提示。
  - **職務負責人與修改紀錄（`AdminExtraTabs.tsx`）**：補回上方兩張 KPI 快篩卡、在系統張數、變更視窗搜尋與院區・部門分組清單，以及修改紀錄 JSON 中文化格式化（`humanLogDetail`）。
  - **全站自製日期／時間選擇器（`DateTimePicker.tsx`）**：補回雙福寶風格月曆（清除／今天）與 24 小時制雙欄時間選擇器（清除／現在／確定），取代瀏覽器原生 date/time input。
  - **電腦版欄位建構器（`FormBuilderModal.tsx`）**：補回區段／檢查項目／表格欄上下移動、檢查項目代碼與個別新增、表格欄代碼／必填／選項自訂／數字上下限、文字純數字與正規表示式、數字整數、日期範圍與畫布選中欄位紅框高亮。

### 2026-12-19 — Antigravity：全面還原 v2.22.1 全寬版面、響應式卡片表與精簡視覺（v3.0.2）
- **全寬貼邊版面（`AppHeader.tsx`、`App.tsx`、`RecordView.tsx`、`TodoView.tsx`、`AdminStaffTab.tsx`）**：移除 `max-w-[1280px]` 與 `max-w-[1000px]` 限寬，恢復原版 `clamp(16px, 2vw, 32px)` 全寬貼邊，人員與待辦卡片改回 `repeat(auto-fill, minmax(min(100%, 280px), 1fr))` 自動填滿寬螢幕。
- **1:1 對齊 `v2.22.1` 視覺細節（`tokens.css`、`AdminFormsTab.tsx`、`AdminView.tsx`、`OverviewView.tsx`、`FormsView.tsx`、`FormDetailView.tsx`、`ReviewView.tsx`、`Adaptive.tsx`）**：
  - 表單設定 `#fcl` 完整還原 `>=1180px` 固定欄寬表格（純文字頓號分隔人名、不換行標頭）與 `<1180px` 格線卡片。
  - 手機版（`<600px`）表單／總覽／單一表單／審核表格改回堆疊卡片＋右側 `›` 箭頭，彈窗改回底部 Bottom Sheet（含頂部拖曳條）。
  - 管理側欄精簡為單列圖示＋標題、移除總覽標題旁多餘灰字，全站 `th` 強制不換行。

### 2026-12-19 — Antigravity：還原全套 v2.22.1 動畫、深淺色漸變、圖示對齊與膠囊下拉面板（v3.0.3）
- **對齊修復（`AdminView.tsx`、`AppHeader.tsx`）**：管理側欄移除殘留的 `lg:items-start` 改統一 `items-center` 讓圖示與中文字完全置中對齊；頁首導覽分頁圖示改 `inline-flex items-center` 消除基線偏移，紅底線貼齊 header 底部並還原 `.af-tab::after` 展開動畫與 hover 微提示。
- **深淺色切換漸變（`prefs.tsx`、`tokens.css`）**：補回 `document.startViewTransition`（搭配 `flushSync` 與 `::view-transition-old/new(root)` `0.32s` 漸變），深淺色切換恢復絲滑交叉淡入淡出。
- **全套 Apple 風格動畫與膠囊下拉還原（`tokens.css`、`App.tsx`、`Adaptive.tsx`、`DateTimePicker.tsx`、`DynamicFormRenderer.tsx`、`pillDropdown.ts`）**：
  - 補回換頁／區塊／KPI 卡／表格列交錯淡入上移（`.af-enter` + `@keyframes af-up`）。
  - 補回彈窗／Bottom Sheet／使用者選單／日期時間選擇器彈出動畫（`.af-fade`、`.af-pop`、`.af-modal-sheet`、`.af-dtpop`）。
  - 補回選項按鈕點擊彈跳（`.af-tickpop`）與二選一彈性滑動切換塊（`.af-sw`）。
  - 補回全站統一的圓角膠囊下拉選單面板（`.dd-menu`，相容 React controlled `<select>` 與 `<optgroup>`）。

### 2026-12-19 — Antigravity：手機版「小」模式全介面按鍵／文字／空間等比縮小（v3.0.4）
- **根元素 `rem` 驅動全站縮放（`tokens.css`、`prefs.tsx`）**：
  - 於 `html` 加入 `font-size: calc(16px * var(--k, 1))`，讓全站 Tailwind spacing／sizing（`p-*`、`gap-*`、`size-*`、`rounded-*`）與所有元件高度、字級同步依 `--k` 縮放，完全不使用會導致 `position: fixed` 下拉選單座標偏移的 CSS `zoom`。
  - 手機「小」模式（`data-small="1"`）將 `--k` 設為 `0.78`（相容既有儲存值 `'0.86'`，免重新選取），並同步收緊 `--gutter: 10px`、`--tap: 2.5rem`、KPI 卡（`.af-fig-btn`）、輸入框／下拉選單、動作膠囊與堆疊表列內距。
  - 順手修正 `.dd-menu` 未定義變數 `var(--r3)` 為 `1.125rem`，讓膠囊下拉選單圓角更俐落。
- **全站 491 處固定 `px` 轉 `rem`（16 支 `.tsx` 元件）**：
  - 將全站 `text-[Npx]`、`min-h-[Npx]`、`min-w-[Npx]`、`size-[Npx]`、`rounded-[Npx]` 與卡片格線 `minmax` 全面轉為等值 `rem`；移除 `AppHeader.tsx` 重複的 `isSmall` 手動像素覆寫，避免雙重縮小。
  - 「標準（`--k: 1`）」維持與 `v3.0.3` 100% 像素一致；「大（`1.12`）／特大（`1.25`）」亦同步等比放大全站按鈕與空間。

### 2026-12-19 — Antigravity：修正捲動後彈窗／表單建構器未釘在可視畫面（v3.0.5）
- **根因**：`.af-enter` 使用 `animation-fill-mode: both` 搭配 `@keyframes af-up`（含 `transform: translateY(0)`），導致動畫結束後仍永久保留 `transform` 並建立 CSS containing block，把內部的 `position: fixed` 視窗鎖在長列表區塊頂部而非螢幕視窗。
- **雙重修復**：
  - `ModalShell`（`Adaptive.tsx`）、`FormBuilderModal.tsx`、`DateTimePicker.tsx` 全面改以 `createPortal(..., document.body)` 渲染，確保遮罩覆蓋全螢幕（含頁首與左側欄）且視窗永遠置中釘在可視範圍；加入支援多層計數的 `useBodyScrollLock()` 防止背景跟著捲動。
  - `tokens.css` 的 `.af-enter`、`.af-fade`、`.af-pop`、`.af-modal-sheet`、`.af-dtpop` 改用 `animation-fill-mode: backwards`，進場結束即釋放 `transform`。

### 2026-12-19 — Antigravity：修正手機版「大／特大」上滑捲動頁首抖動（v3.0.6）
- **根因**：`AppHeader.tsx` 原本在手機往下滑（`y > 60`）時對品牌列套用 `hidden`，瞬間移除約 `58–66px` 文件高度（在「大／特大」字體下甚至超過門檻差），造成 `window.scrollY` 瞬間被拉回 `< 24` 又展開品牌列，形成無限回流振盪抖動。
- **修復（`AppHeader.tsx`）**：
  - 改以 `transform: translateY(-navRef.current.offsetTop)` 滑動收起品牌列，文件高度 `scrollHeight` 全程維持 `0px` 變動，徹底杜絕回流振盪，且頁籤列精準貼齊畫面頂端 `y = 0`。
  - 加上 `requestAnimationFrame` 節流、方向變化累計距離滯後（連續滑動 ≥ `24px` 才切換）與觸底 `24px` 彈性回彈保護區。

### 2026-12-20 — Antigravity：補齊填寫頁選項膠囊按鈕樣式（v3.0.7）
- **根因**：`tokens.css` 的 `.af-opt-pill` 僅有排版與圓角規則，遺漏背景色、邊框、`:hover`、`:active` 與 `.on` 選中狀態樣式，導致 3 選項以上單選（如意識狀態、整體滿意度）、多選（如評估理由）與複選人員（參與工作人員）在填寫頁與建構器畫布中看起來像純文字。
- **修復（`tokens.css`、`DynamicFormRenderer.tsx`）**：補上 `.af-opt-pill` 完整膠囊底色（`--surface`＋`1px solid var(--line)`）、滑過（`--soft`）、按下縮放（`0.97`）與 `.on` 選中樣式（`--lime` 底＋`--accent` 框與字色），並為複選人員補上 `.af-tickpop` 點擊彈跳。

### 2026-12-20 — Antigravity：修正表單建構器寬表格顯示不全與可橫向捲動（v3.0.8）
- **畫布縮放邏輯寬度修正（`FormBuilderModal.tsx`）**：電腦預覽模式於 `60% / 75% / 85%` 縮放時將內部容器寬度反向設為 `100% / scale`（搭配 `transformOrigin: 'top left'` 與 `overflow-x-clip`），讓縮小畫布真正能容納更寬的表格欄位而非留白；放寬建構器大螢幕上限至 `min(96vw, 1520px)`、三欄格線精簡為 `248px / 1fr / 336px` 並新增 `60%` 縮放檔位。
- **寬表格可見橫向捲軸與日期欄加寬（`tokens.css`、`DynamicFormRenderer.tsx`）**：新增 `.af-tbl-scroll` 覆寫全域隱藏捲軸規則，於固定列與動態增列明細表底部提供細緻可拖曳橫向捲軸；表格內日期欄由 `9.25rem` 放寬至 `10.5rem`，避免 `YYYY-MM-DD` 與日曆圖示重疊。

### 2026-12-21 — Antigravity：表單欄位建構器右側屬性面板白話化與完整說明（v3.0.10）
- **右側屬性檢查器全面升級（`FormBuilderModal.tsx`）**：
  - 將「每月彙整輸出」、「套版代號（附即時 `{{代號}}` 說明）」、「開啟表單時自動預填」、「必填項目／橫跨整列顯示／允許選擇多位同仁」、「填寫提示說明」、「條件顯示（連動其他題目）」全面改為非工程人員一眼就懂的白話中文標題與說明。
  - 日期範圍（最早／最晚可選日期）改為直向寬欄避免 placeholder 被截斷，新增「設為今天／清除」快速按鈕與 `today` 白話說明。
  - 文字進階格式新增「手機／身分證／清除」一鍵套用，數字／單選／檢查表／表格／佔位符／JSON 分頁同步補上完整引導文字。
