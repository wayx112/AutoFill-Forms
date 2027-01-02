# 技術選擇與程式語言規定

**規定：自己寫的程式一律用 TypeScript。** 不分畫面、後端、測試還是部署小工具，都是 `.ts`（有畫面的是 `.tsx`）。用了別的語言，`npm test` 和 GitHub 的 `test` 檢查不會過，不能合併。

從 2027-01-02 起適用。

## 用哪些技術

| 部分 | 技術 | 程式放在哪 |
| --- | --- | --- |
| 畫面 | TypeScript、React 19、Vite、Tailwind CSS、TanStack Query、Zod | `web/` |
| 日常讀寫的後端 | TypeScript、Cloudflare Workers、D1 資料庫 | `worker/` |
| 要用到 Google 的後端 | TypeScript、Google Apps Script（輸出、上傳、日曆、寄信） | `apps-script/` |
| 測試 | TypeScript、Node.js 內建的 `node:test` | `tests/` |
| 建置和部署的小工具 | TypeScript，用 Node.js 直接執行 | `scripts/` |

Node.js 要 22.18 以上（GitHub 上用 26），才能直接執行 `.ts`。

## 每種檔案該用什麼

| 要寫的東西 | 用 | 不要用 |
| --- | --- | --- |
| 畫面、元件 | `.tsx` | `.jsx`、Vue、jQuery |
| 一般程式、後端、測試、小工具 | `.ts` | `.js`、`.mjs`、`.cjs`、Python、shell 腳本 |
| 推到 Google 的程式 | `apps-script/*.ts` | 直接寫 `.gs`，或在 Google 的編輯器裡改 |
| 樣式 | Tailwind CSS 和 `.css` | Sass、Less |
| 資料表 | `.sql` | |
| 設定和資料 | `.json`、`.toml`、`.yml` | |
| 說明文件 | `.md` | |

這些不算違規：

- `scripts/一鍵更新.ps1`：Windows 上點兩下用的入口，只負責叫 `scripts/deploy.ts`，不要在裡面加別的功能。
- `docs/`、`worker/src/gas.js`、`apps-script/dist/`：電腦產生的，不要手改。
- `.claude/skills/`：別人寫的 AI 工具，不是網站的程式。
- `.github/workflows/` 裡的幾行指令，和 `.html` 裡幾行的 `<script>`。超過幾行就搬到 `scripts/` 寫成 `.ts`。

## 寫法

- 只用「拿掉型別就能執行」的 TypeScript，不用 `enum`、`namespace`、建構子參數的 `public`／`private`。Node.js 和 `apps-script/` 都靠這一點，型別檢查會擋。
- 引用別的檔要寫副檔名：`import { x } from './shim.ts'`。`web/` 裡由 Vite 處理，照原本的寫法。
- `apps-script/` 不能用 `import`、`export`：Google 把所有檔案當成同一個程式，每個檔的函式互相看得到。共用的型別在 `apps-script/types.d.ts`。
- 新的程式不要用 `any` 帶過。`apps-script/` 裡的 `any` 是從 JavaScript 改過來時留下的，改到那一段時順手補上真正的型別。
- 註解和給人看的字用繁體中文。

## 怎麼變成線上的程式

- `web/` 由 Vite 建置成 `docs/`，GitHub Pages 直接用。改了要重新建置並一起提交：`npm run pages`。
- `apps-script/*.ts` 由 `scripts/gas.ts` 拿掉型別，變成 `apps-script/dist/*.gs`，一鍵更新時推到 Google。clasp 3 已經不會自己轉 TypeScript，所以自己轉。
- `worker/build.ts` 把同一份後端程式包進 Worker，合併後由 GitHub Actions 部署。

提交前執行 `npm run typecheck` 和 `npm test`。

## 沒有選的

- **拿掉 Google Apps Script，全部搬到 Cloudflare**：技術會再少一種，但是輸出 PDF／Word、日曆、寄信、試算表同步都要重寫，還要另外申請 Google 的存取金鑰，改錯會影響每天在用的功能。現在兩邊用同一種語言、同一份程式，先不搬。
- **整站重寫成 Next.js 之類的框架**：畫面已經是 React 和 TypeScript，重寫看不到好處，還要換掉現在免費的 GitHub Pages。

要加新的語言、框架或服務，先問網站負責人，同意了再改這份文件。
