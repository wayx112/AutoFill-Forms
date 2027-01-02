# 資安說明

這個系統存有長照機構住民和同仁的個人資料。發現漏洞時，請照下面的方式私下告訴我們。

## 回報漏洞

1. 到 [Security › Report a vulnerability](https://github.com/wayx112/AutoFill-Forms/security/advisories/new) 填寫，只有維護的人看得到。
2. 如果那一頁打不開，請[開一個 issue](https://github.com/wayx112/AutoFill-Forms/issues/new/choose)，只寫「有資安問題要回報」。不要寫細節，我們會再聯絡你。

請寫下：在哪個畫面或哪支 API、怎麼重現、可能造成什麼影響。

請不要：

- 在 issue、PR 或截圖裡放住民、同仁的姓名、電話、身分證字號或表單內容。
- 用真的帳號猜密碼、大量送出請求，或下載、修改別人的資料。測試請用本機的示範版（見 [README](README.md#本機測試)），裡面都是假資料。

## 範圍

只維護目前線上的版本，版本號顯示在網站上，也寫在 [VERSION](VERSION)。

包含網站（`web/`、`docs/`）、Cloudflare Worker（`worker/`）和 Google Apps Script（`apps-script/`）。GitHub、Cloudflare、Google 本身的漏洞請直接向他們回報。

## 懷疑外洩時怎麼做

| 情況 | 先做這件事 |
| --- | --- |
| 有人的帳號可能被盜用 | 系統管理員到「管理 › 人員」重設他的密碼，或改成不在職。他在所有裝置上的登入會馬上失效。用 Google 登入的，也要檢查 Email 有沒有被改過 |
| 不確定誰看過、改過什麼 | 到「管理 › 操作紀錄」查，修改可以從那裡還原（180 天內） |
| 在別人的電腦或手機忘了登出 | 請系統管理員重設他的密碼，所有裝置上的登入都會失效。在自己的裝置按登出，只會登出那一台 |
| 同步金鑰（`SYNC_KEY`）外洩 | 產生一組新的，至少 20 個字：先更新 GitHub 的 secret `SYNC_KEY`，再把 Apps Script「專案設定 › 指令碼屬性」的 `syncKey` 改成一樣的，最後到 GitHub Actions 執行「Deploy Cloudflare Worker」。換的中間，輸出和上傳會暫時不能用，存檔不受影響 |
| Cloudflare 的 API token 外洩 | 到 Cloudflare 撤銷舊的，建一個新的，更新 GitHub 的 secret `CLOUDFLARE_API_TOKEN` |
| 個資或金鑰被放進程式庫 | 立刻告訴維護的人處理，不要只把檔案刪掉。金鑰要換一組新的 |

## 開發時的規則

- 金鑰只放在 GitHub Secrets、Cloudflare 的 secret 和 Apps Script 的指令碼屬性。本機用的 `worker/.dev.vars` 和 `.clasprc.json` 已經在 `.gitignore`。
- 測試、示範和截圖一律用假的人名（王小明、李小華、陳主任…）。
- 新的 API 一律登記在 `apps-script/Api.ts`，寫明需要的權限，並在函式第一行呼叫 `guard_`。畫面上藏起來的按鍵不算權限檢查。
