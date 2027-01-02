<img src="docs/favicon.svg" alt="" width="72">

# 例行表單系統

雙福寶佛門老人長期照顧機構的例行性表單網站：同仁用自己的帳號登入，只看到自己負責的表單，在網頁上填寫、存草稿、送審，主管核可或退回，最後依格式輸出 PDF／Word 到雲端硬碟。每張表依週期排成 Google 日曆的重複事件提醒負責人，每天早上另做逾期檢查。

畫面放在 GitHub Pages，日常讀寫由 Cloudflare Worker + D1 處理；綁定在「例行表單系統」Google 試算表上的 Apps Script 負責輸出、上傳、日曆和寄信。試算表、範本與輸出檔都在機構自己的 Google 帳號裡。

**[開啟網站](https://wayx112.github.io/AutoFill-Forms/)**（要有機構發的帳號）｜[資安與風險](#資安與風險)｜[回報問題](https://github.com/wayx112/AutoFill-Forms/issues/new/choose)｜[API](API.md)｜[技術與程式語言規定](TECH-STACK.md)｜[介面設計規範](DESIGN.md)｜[版本對照表](VERSION-HISTORY.md)

## 畫面

以下都是示範版的假資料，人名也是假的。

![首頁：被退回、逾期、今天到期的表單排在最前面](.github/images/home.webp)

![審核：左邊是等你審核的表單，右邊看內容和修改過程](.github/images/review.webp)

| 手機首頁 | 手機填寫 | 手機審核 |
| --- | --- | --- |
| ![手機首頁](.github/images/phone-home.webp) | ![手機填寫表單](.github/images/phone-fill.webp) | ![手機審核](.github/images/phone-review.webp) |

## 功能

| 誰 | 可以做什麼 |
| --- | --- |
| 填寫的人 | 首頁先列出被退回、逾期和今天到期的表單；填到一半可以存草稿，送審前會檢查漏填；被退回時直接標出要改的地方 |
| 審核的人 | 核可、退回並指出是哪一格、代為修改；沒有異常的可以一鍵審核；總覽看全部表單這一期的進度 |
| 管理的人 | 人員、職務和權限；每張表的欄位、範本和排程；操作紀錄 180 天內可以還原 |
| 系統自動做 | 依週期排進 Google 日曆、每天檢查逾期、核可後把 PDF／Word 存到表單的雲端資料夾 |

## 架構

```mermaid
flowchart LR
  U["同仁的手機、電腦"] -->|開啟網站| P["GitHub Pages<br/>畫面（React）"]
  U -->|"HTTPS，帶登入憑證"| W["Cloudflare Worker<br/>登入、權限、讀寫"]
  W <--> D[("Cloudflare D1<br/>主要資料庫")]
  W <-->|同步金鑰| G["Google Apps Script<br/>輸出、上傳、日曆、寄信"]
  G <--> S[("Google 試算表<br/>可直接編輯的副本")]
  G --> V["Google 雲端硬碟<br/>範本、附件、輸出檔"]
  G --> C["Google 日曆"]
```

這個程式庫只放程式和空白範本。填寫的內容和人員資料存在 Cloudflare D1 和機構自己的 Google 帳號。

## 資安與風險

系統裡有住民和同仁的個人資料。下面是主要的風險、系統已經做的，和使用的人要配合的。發現漏洞請看 [SECURITY.md](SECURITY.md)，不要寫在公開的 issue。

| 風險 | 系統怎麼擋 | 要配合的 |
| --- | --- | --- |
| 帳號被別人猜到或盜用 | 連續輸入錯誤會先鎖住；首次登入代碼只能用一次，7 天到期；登入 12 小時後失效；密碼不存原文，只存反覆計算過的結果 | 密碼長一點，不要和別的網站一樣；不共用帳號 |
| 看到不該看的資料 | 每次呼叫都在伺服器端重新檢查登入、職位和表單，畫面上藏起來的按鍵不算防護 | 定期看一次「管理 › 職位權限」，只給需要的 |
| 離職的人還進得來 | 改成不在職、刪除或重設密碼後，舊的登入馬上失效 | 離職當天就在「管理 › 人員」處理 |
| 共用電腦留下資料 | 按登出會清掉這台裝置上的登入和草稿，這次的登入在伺服器端也作廢。別台裝置不受影響 | 用完一定要登出 |
| 檔案連結外流 | 「以前的紀錄」的連結要登入、有權限才拿得到，10 分鐘後失效 | 雲端資料夾只分享給指定的人，不要開「知道連結的人都能看」 |
| 資料被改錯或刪掉 | 兩個人同時改會提醒；操作紀錄記下誰改了什麼，180 天內可以還原 | 發現不對就到「管理 › 操作紀錄」還原 |
| 附件夾帶有問題的檔案或連結 | 附件只收照片和 PDF，會檢查內容是不是真的；附件連結只能是 Google 雲端硬碟 | 看起來奇怪的附件不要開，先問上傳的人 |
| 個資或金鑰放進公開的程式庫 | 金鑰只放在 GitHub Secrets、Cloudflare 和 Apps Script 的指令碼屬性；GitHub 會擋下常見格式的金鑰 | 提交前檢查截圖、測試資料和說明，人名一律用假的 |

## 檔案

| 檔案 | 內容 |
| --- | --- |
| `TECH-STACK.md` | 用哪些技術、程式只用 TypeScript 的規定 |
| `AGENTS.md` | 給 AI 的規則（`CLAUDE.md` 也是讀這一份） |
| `API.md` | 前後端契約：參數、權限、版本衝突、錯誤碼 |
| `apps-script/Api.ts` | API 入口與登記表、錯誤碼、開站資料 |
| `apps-script/Perms.ts` | 職位權限、版本檢查 |
| `apps-script/Code.ts` | 試算表讀寫、快取、設定、修改紀錄 |
| `apps-script/Auth.ts` | 帳號登入（密碼雜湊）、職位等級、人員管理 |
| `apps-script/Data.ts` | 表單清單、指派、填寫紀錄、待辦、審核、總覽、表單設定 |
| `apps-script/Campus.ts` | 院區：誰看得到哪個院區、每個院區自己的設定 |
| `apps-script/Periods.ts` | 期別計算（每日到每三年）、日曆重複規則 |
| `apps-script/FormDefs.ts` | 表單欄位設定（第一批 5 張範例表單） |
| `apps-script/Export.ts` | 輸出 PDF／Word、範本佔位符、每日表月彙整、附件上傳 |
| `apps-script/Filed.ts` | 核可後自動存檔到表單的雲端資料夾 |
| `apps-script/Notify.ts` | Google 日曆同步、Email 提醒、每日排程 |
| `apps-script/Undo.ts` | 從操作紀錄還原 |
| `apps-script/Schedule.ts` | 每張表單自己的排程 |
| `apps-script/Old.ts` | 以前的紀錄：雲端硬碟的檔案 |
| `apps-script/Sync.ts` | 和 Cloudflare 互相同步 |
| `apps-script/types.d.ts` | 後端共用的型別 |
| `apps-script/Index.html` | 舊網址的跳轉頁 |
| `web/` | 網站畫面的原始碼（React + TypeScript + Vite） |
| `docs/` | `web/` 建置出來的網站，GitHub Pages 直接用，不要手改 |
| `worker/` | Cloudflare Worker（見最後一段） |
| `tests/` | 本機測試（模擬 Google 服務）與預覽伺服器 |
| `scripts/` | 建置和部署的小工具 |

## 試算表工作表

| 工作表 | 用途 |
| --- | --- |
| 表單清單 | 263 張表的主檔。系統自動在右邊補「啟用填寫、欄位設定、範本檔ID、輸出格式、標籤」等欄；標籤是「凱琳、填寫、上傳」其中一個，空白＝自動判斷 |
| 員工 | 同仁與帳號。「院區」寫「總部」的人看得到每個院區。系統自動補「帳號、密碼、系統職位、Email、密碼雜湊、鹽、最後登入」 |
| 指派 | 選填：某張表指定由誰填、誰審，優先於自動對應 |
| 填寫紀錄 | 每個院區每一期／每一筆的填寫內容（JSON） |
| 設定 | 通知方式、提醒天數、輸出資料夾等 |
| 修改紀錄、提醒紀錄、日曆事件 | 稽核軌跡與提醒紀錄 |

## 權限

以下是預設值。系統管理員可以逐項調整每個職位的權限（存在「設定」的「職位權限」，完整清單見 `API.md`）；一個人可以有多個職位，用「、」分隔，權限取聯集。

| 系統職位 | 看得到 | 可以做 |
| --- | --- | --- |
| 系統管理員 | 全部 | 人員、表單設定、系統設定、修改紀錄 |
| 管理員 | 全部表單與進度 | 審核、輸出；可核可自己填的表 |
| 主任 | 全部表單與進度、總覽 | 審核、代填 |
| 副主任 | 自己負責或督促的表單 | 填寫、審核所督促的表 |
| 填寫者 | 自己負責的表單 | 填寫、存草稿、送審、輸出 |

「員工」的「系統職位」空白時用「建議系統職位」。誰負責哪張表，看「員工」的「對應總表職稱」是否出現在表單清單的「負責單位」（例如「副主任、防火管理人」）；審核人看「督促協助單位」。要改成指定人員，到網站「管理 › 表單設定」填，或直接編「指派」工作表。

院區分開：每個人只看得到、填得到、審得到自己院區的紀錄。院區是「總部」的人看得到每個院區，填表時先選是哪個院區的。每個院區的啟用日期在「管理 › 系統設定」的「院區」，還沒啟用的不列待辦、不提醒。

## 第一次設定

1. 在「員工」工作表為自己填「帳號」與「密碼」（密碼會在第一次登入時自動加密，格子改成「已設定」），「系統職位」填「系統管理員」。
2. 部署（見下方）後，用試算表擁有者的 Google 帳號開一次網址，依畫面授權。
3. 登入後到「管理 › 系統設定」：按「安裝每日排程」、「同步日曆」。
4. 到「管理 › 人員」為每位同仁設定帳號、密碼與 Email（日曆邀請會寄到 Email）。
5. 「日常火源自行檢查表」「發電機消防泵浦發動測試紀錄」的負責單位是「防火管理人」，請把這個職稱加到負責人的「對應總表職稱」，或在表單設定指定填寫人。

## 部署

需要 Node.js 22.18 以上與 [clasp](https://github.com/google/clasp)（`npm i -g @google/clasp`），並在 [Apps Script 設定](https://script.google.com/home/usersettings) 開啟「Google Apps Script API」。

```bash
clasp login
node scripts/deploy.ts init <試算表ID>   # 只做一次：建立綁定在試算表上的專案
node scripts/deploy.ts                   # 推送並更新網頁部署（網址不變）
```

Windows 可執行 `scripts/一鍵更新.ps1`。

正式分支是 `main`：合併到 `main` 之後，GitHub Pages 和 Cloudflare Worker 會自動更新；Apps Script 要另外執行一鍵更新，執行前先在電腦上切到 `main` 並 `git pull`。

網站入口是 GitHub Pages（`docs/`）：畫面的原始碼在 `web/`（React + TypeScript），由 `node scripts/build-pages.ts`（或 `npm run pages`）建置成 `docs/`，改畫面後要重新建置並一起 commit（一鍵更新會自動建置，`npm test` 會檢查版本號）。資料用 `fetch` 呼叫 Cloudflare Worker（網址在 `scripts/.worker-url`）。Apps Script 的網頁部署設定為「以我的身分執行、任何人皆可存取」，但是接上 Cloudflare 之後，/exec 網址只剩跳轉頁和 Cloudflare 帶金鑰的內部呼叫，不能登入或讀寫（回 `moved`）；要改回直接用 Apps Script，先刪掉指令碼屬性 `workerUrl`／`WORKER_URL`。舊的 iframe 外框保留在 `docs/iframe.html`。

## 本機測試

```bash
npm ci && npm --prefix web ci && npm --prefix worker ci   # 第一次，或 package-lock.json 有變時：照鎖定的版本裝套件
npm test          # 期別計算、後端流程、前端函式測試，也會檢查有沒有用到 TypeScript 以外的語言（要 Node 22.18 以上）
npm run typecheck # 全部程式的型別檢查，也會抓出沒用到的變數和 import
npm run preview   # http://localhost:8787 預覽網頁（測試帳號 admin／wang／chen／lee，密碼 pass1234）
npm --prefix web run demo   # 新版畫面的示範版：假資料、不連後端，產生 web/demo-dist/index.html，直接打開就能點
```

開 PR 或改 PR 時，GitHub 會自動跑型別檢查、測試，並確認 `docs/` 是用現在的 `web/` 建置的、Worker 打包得起來（`.github/workflows/test.yml`）。

## 新增表單

在 `apps-script/FormDefs.ts` 加一段欄位設定（以表單清單的名稱對應），或把同格式的 JSON 貼到「表單清單」的「欄位設定」欄。欄位類型與輸出範本的佔位符寫法見各檔案開頭的說明。

## Cloudflare 快速後端（worker/）

日常讀寫改由 Cloudflare Worker + D1 處理（每次約 0.1–0.3 秒），Apps Script 只負責需要 Google 服務的功能（輸出 PDF／Word、上傳到雲端硬碟、日曆、寄信）。

- 同一份後端程式：`worker/build.ts` 把 `apps-script/*.ts` 打包成 `worker/src/gas.js`，`worker/src/shim.ts` 用 D1 模擬試算表、屬性等服務。
- 試算表仍是可直接編輯的副本：網站上的修改在背景抄回試算表（失敗會每 10 分鐘重試）；在試算表上改「員工、表單清單、指派、設定、系統職位」會由可安裝的 onEdit／onChange 送到 Cloudflare。
- 部署：GitHub Actions（`.github/workflows/deploy-worker.yml`），需要 secrets `CLOUDFLARE_API_TOKEN`、`SYNC_KEY`。第一次會建立 D1（亞太區）。
- 連接：用 Apps Script 版網站登入，到「管理 › 系統設定 › Cloudflare 快速後端」貼上 Worker 網址與同步金鑰，按「連接並同步」。GitHub Pages 用的 API 網址在 `scripts/.worker-url`。
- 本機測試：`cd worker && npm install && npx wrangler d1 execute autofill-forms --local --file schema.sql && npx wrangler dev`（`.dev.vars` 放 `SYNC_KEY`、`GAS_URL`、`ALLOW_ORIGINS="*"`）。
