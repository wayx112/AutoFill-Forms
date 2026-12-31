# 後端 API 契約

前端照這份文件呼叫。登記表在 `apps-script/Api.gs`，權限在 `apps-script/Perms.gs`。Cloudflare Worker 和 Apps Script 的行為相同。

## 呼叫方式

單一 POST 入口，body 是 JSON 字串，`Content-Type: text/plain;charset=utf-8`。

```json
{ "fn": "saveRecord", "tok": "<登入憑證>", "params": { "id": "…", "rev": "…", "action": "draft", "data": {} } }
```

- 成功：`{ "res": … }`
- 失敗：`{ "err": "missing:日期、時間", "code": "missing", "msg": "還有必填欄位沒填：日期、時間", "detail": null }`
  - 用 `code` 判斷，直接顯示 `msg`。`err` 是舊格式，給舊版前端用。
  - 除了 body 不是 JSON，HTTP 狀態都是 200。
- 舊的 `args: [位置參數]` 還能用，新前端上線後再移除。

## 版本衝突（rev）

讀取時會拿到 `rev`，存檔時原樣送回。資料已被別人改過就回 `code: "conflict"`，不會寫入。

| 讀取 | rev 在哪裡 | 送回給 |
| --- | --- | --- |
| `openRecord`、`newRecord` | `rec.rev`（還沒有紀錄時是 `""`，也要送） | `saveRecord`、`reviewRecord`、`deleteRecord` |
| `listAccounts`、`listStaffPage` | 每個人的 `rev` | `saveAccount` |
| `listFormConfig`、`getFormSchema`、`getFieldRules` | 每張表的 `rev`（三者共用） | `saveFormConfig`、`saveReviewers`、`saveFormSchema`、`saveFieldRules` |
| `getSettings` | `rev` | `saveSettings` |
| `getPerms` | `rev` | `savePerms`（必填） |

- 除了 `savePerms`，沒送 `rev` 就不檢查，所以新前端一定要送。
- 紀錄衝突時 `detail` 是 `{ by, at, status }`，可以顯示「王小明在 10:32 改過」。請保留使用者剛填的內容，讓他重新載入後再決定。
- 存檔成功會回傳新的 `rev`，下一次存檔用新的。留言和輸出不會改變 `rev`。

## 登入與首頁

| fn | params | 說明 |
| --- | --- | --- |
| `login` | `id, pw` | 不用 `tok`。回傳 `{ token, id, name, role, exp }` |
| `firstLogin` | `id, code, pw` | 不用 `tok`。首次登入設定密碼 |
| `googleLogin` | `credential, nonce, code, id` | 不用 `tok`。用 Google 帳號登入，回傳和 `login` 相同，見下面。`code`、`id` 只有第一次用才需要 |
| `boot` | `withTodo` | 身分、`perms`、選單、設定；`withTodo: true` 順便帶首頁待辦 |
| `myTodo` | 無 | 首頁待辦 |
| `changePassword` | `oldPw, newPw` | 回傳新的 `token` |
| `logout` | 無 | 這張登入憑證馬上失效；同一個人在別台裝置上的登入不受影響 |

用 Google 帳號登入（只在 Cloudflare 上有，Apps Script 沒有這個功能）：

1. 用戶端 ID 寫在 `worker/wrangler.toml` 的 `GOOGLE_CLIENT_ID`，後端和前端打包都讀這一份。空白表示關閉，前端不顯示按鍵。
2. 前端每次登入都產生一個新的亂數 `nonce`（32–128 個英數、`_`、`-`），把它的 SHA-256（小寫十六進位）當成 `nonce` 送給 Google，並要求每次都先選帳號。
3. 用整頁跳轉（`web/src/lib/google.ts`），不用彈出視窗：iPhone 和加到主畫面的網站常常打不開彈出視窗。拿到 Google 的權杖（ID token）後，送 `{ fn: 'googleLogin', params: { credential: 權杖, nonce: 亂數原文 } }`。

後端會驗證簽章、發給誰、有沒有過期、`nonce`、Email 是不是 Google 確認過的，再到「員工」找填這個 Email 的在職人員。剛好一位才放行；有兩位以上、沒有帳號或職位，都回同一個 `google_denied`，原因寫在操作紀錄。只收 Gmail 和機構的 Google Workspace 信箱：別家信箱註冊的 Google 帳號，Google 不保證信箱現在還是本人的。Email 被改掉、密碼被重設或改成不在職，登入就失效。

還沒有在職的人填這個 Email 時（第一次用）：

1. 後端回 `google_new`。前端留著同一組權杖和亂數，請本人輸入管理員用 `issueFirstCode` 產生的 4 位數代碼，再送一次 `{ credential, nonce, code }`。
2. 代碼對了，後端就把這個 Google Email 填到那個人的 `email`，代碼作廢並登入。之後只要按 Google。已經有密碼的人也可以用，密碼不變。
3. 代碼不對回 `wrong_code`。只有代碼、沒有帳號時，猜一次等於每一組代碼都猜了一次，所以還有效的每一組都記一次（和誰猜的、從哪裡猜的無關）；登入成功的那一次不算。
4. 某一組記滿 5 次後，那一組就要連帳號一起填：回 `code_id`，前端多一格帳號，送 `{ credential, nonce, code, id }`。這時的次數、作廢規則和 `firstLogin` 相同。重新產生代碼就會重新算。

同時有效的代碼不會重複。代碼在員工表裡只存用後端金鑰簽過的結果。

`boot` 回傳：

```json
{
  "who": { "id": "lee", "name": "…", "role": "主任", "roles": ["主任", "填寫者"], "level": 3, "titles": ["護理師"], "campus": "民雄" },
  "campuses": null, "hq": false,
  "perms": { "forms.fill": true, "overview.view": true, "staff.view": false },
  "can": { "review": true, "overview": true, "admin": false },
  "org": "…", "opts": {}, "today": "2026-12-22", "aliases": { "211": "網址代號" },
  "features": { "flow": true, "perms": true, "myRecords": true, "undo": true, "old": false }
}
```

`perms` 會列出全部權限的 true／false。`can` 只管主選單要不要出現；管理頁裡的分頁和按鈕請看 `perms`。單筆紀錄的按鈕看 `openRecord` 回傳的 `can`（`edit, review, coedit, comment, del, export`）。

`campuses`、`hq` 見「院區」。

## 表單中心、填寫、審核、總覽

| fn | params | 需要的權限 |
| --- | --- | --- |
| `listForms` | 無 | 只回看得到的表。`tag`＝標籤，這張表怎麼做：`凱琳`、`填寫`、`上傳`；`openForm` 的 `form` 也有。只用來標示和篩選，不改做法 |
| `openForm`、`listRecords` | `no`（序號或網址代號）、`campus`（見「院區」） | 看得到這張表 |
| `saveTagColors` | `colors`：`{ 標籤: 顏色 }`，只給要改的也可以。顏色是 `灰` `紅` `橘` `黃` `綠` `藍` `紫` `粉`，其他回 `bad_setting`。回 `{ colors }`；目前的值在 `boot` 的 `opts.tagColors` | `forms.manage` |
| `saveFormTag` | `no, tag`（`凱琳`、`填寫`、`上傳`，其他回 `bad_tag`）。回 `{ no, tag }`。沒選過的自己判斷：在凱琳做的是 `凱琳`，其他是 `填寫` | `forms.manage` |
| `myRecords` | 無 | 登入即可。自己填過的紀錄（含草稿），最近更新的在前，最多 200 筆；欄位和 `listRecords` 相同 |
| `openRecord` | `{ id }`、`{ no, pa }` 或 `{ no, cycle, label, campus }` | 看得到這張表 |
| `newRecord` | `no, campus` | 看得到這張表 |
| `saveRecord` | `id, rev, no, campus, cycle, label, data, action, editNote`；`action`＝`draft`／`submit`／`coedit` | 能填這張表；`coedit` 要 `review.coedit` 或 `records.editAny` |
| `deleteRecord` | `id, rev` | 自己的未核可紀錄，或 `records.deleteAny` |
| `uploadFile` | `no, campus, name, type, b64` | 能填這張表 |
| `exportRecord` | `id, fmt`（`PDF`／`Word`／`兩者`） | `records.export` |
| `exportMonth` | `no, ym, fmt, campus` | `records.export` |
| `reviewQueue`、`reviewHistory` | 無 | 沒有 `review.do` 時回空陣列；沒有 `review.campuses` 時只有自己院區的。`reviewQueue` 每筆多 `rev` 和 `bad`（內容裡的異常，文字陣列） |
| `reviewRecord` | `id, ok, comment, marks, rev`；`ok`＝`true` 核可／`false` 退回／`"comment"` 留言 | 這張表的審核人，沒有 `review.campuses` 時限自己院區；留言另外開放給填寫人 |
| `approveMany` | `{ items: [{ id, rev }] }`，一次最多 20 份，`rev` 必填。回 `{ done: [{ id, status }], skip: [{ id, code, msg }] }`，不能核可的跳過，不影響其他份 | `review.bulk`，每一份再照 `reviewRecord` 的規則檢查 |
| `recordChanges` | `id` | 看得到這張表。這一份每次改了什麼，見「還原」 |
| `overview` | `campus`（見「院區」） | `overview.view` |
| `oldForms` | 無 | `records.old`。有以前的紀錄、而且看得到的表：`{ no, alias, name, item, n, from, to }` |
| `oldFiles` | `no`（序號或網址代號） | `records.old`，而且看得到這張表。`{ no, name, folder, files: [{ name, dir, year, date, size, at, url }] }` |

### 院區

程式在 `apps-script/Campus.gs`。看得到哪些院區看這裡，看得到哪些表單、能做什麼看職位權限，兩邊都要有。

- 一個人的院區寫在員工表的「院區」，空白算第一個院區。寫「總部」的人看得到每個院區，沒有自己的院區；負責的職務，每個院區都算他一份。有 `review.campuses` 的人（預設管理員以上）也看得到每個院區，但有自己的院區。
- 一份紀錄的院區寫在「填寫紀錄」的「院區」，開新的一份時決定，之後不變。固定週期的表，每個院區每一期各一份。`openForm` 的 `periods[].pa`（期別代號）已經包含院區。
- `boot`：`who.campus` 是自己的院區或「總部」；`campuses` 是看得到的院區，只看得到一個的人是 null（畫面上就不用寫院區）；`hq` 是總部的人。
- 參數 `campus` 沒給時是自己的院區。總部的人沒給：`openForm` 回 `places: [{ campus, start, cur, late, count }]`，`periods`、`records` 是空的，畫面要先請他選；`openRecord`、`newRecord`、`saveRecord` 開新的一份時回 `need_campus`。看不到的院區回 `forbidden`。
- `overview` 多 `campus`（這是哪個院區的），看得到不只一個院區的人另外有 `places: [{ campus, start, tot }]`。總部的人沒給 `campus` 時是第一個院區。
- `myTodo` 的卡片、`reviewQueue`、`reviewHistory`、`myRecords`、`listRecords` 的每一筆、`openRecord` 的 `rec` 都有 `campus`。
- `getCampuses` 回 `{ rev, org, hq, list: [{ name, org, start, people }] }`，`saveCampus({ campus, org, start, rev })` 存一個院區的機構名稱和啟用日期，都要 `settings.manage`。沒有啟用日期（`start` 空白）＝還沒啟用：可以先填，但不列待辦、不算逾期、不提醒。
- 以前的紀錄（網站啟用前的檔案）和表單的雲端資料夾是第一個院區的，看不到第一個院區的人不會出現。

### 在凱琳系統做的表單

「導入系統」標 ⅴ、有「凱琳連結」（`http` 或 `https` 開頭）、沒有自己的「欄位設定」的表單。內容在凱琳，這裡只記誰在什麼時候按了「確認完成」。

- `listForms` 每一列、`openForm` 和 `openRecord` 的 `form` 多 `kai`：`{ url, fn }`（連結、凱琳對應功能），其他表單是 null。`myTodo` 的卡片和 `overview` 的列是 `kai: true`。
- 系統設定「表單頁顯示凱琳表單」＝是才會列出來、才能確認；「凱琳表單也提醒」＝否時不列待辦。
- 按確認就是 `saveRecord`，`action` 只收 `submit`，`data` 固定是 `{ done: ["已完成"] }`。狀態直接變成「確認」：不用審核、不進審核清單、不輸出檔案。
- 取消確認就是 `deleteRecord`，自己按的可以自己取消。
- 應完成日早於 `KAI_FROM`（`Data.gs`）的不列待辦、不算逾期。

### 以前的紀錄

網站啟用前就填好的檔案（Word、Excel、PDF、照片）。清單在 D1 的 `old_files`，內容在 Google 雲端硬碟的「以前的紀錄」資料夾；檔名和內容有個資，不能放進 repo 或 `docs/`。沒有任何檔案、或這個人沒有 `records.old` 時，`boot` 的 `features.old` 是 false，前端不顯示。

- `url` 是 `GET /old` 的簽章連結，10 分鐘後失效；內容由 Apps Script 讀出來再轉送，不會公開雲端硬碟的連結。PDF 和圖片直接顯示，其他格式下載。
- `at` 是從檔名看出來的期別 `{ label, end }`（`label` 格式和 `openForm` 的相同），表單頁用它把檔案排進期別清單；不清楚的是 `null`，只出現在「以前的紀錄」。每次開清單時才算，不存起來，規則在 `Old.gs` 的 `oldPeriod_`。
- 放檔案進來：`POST /old`，內容是 base64，`X-Meta` 是 `encodeURIComponent(JSON)` 的 `{ id, no, name, dir, year, date, size, type }`（`id`＝內容的 SHA-256，最大 25 MB）。用臨時鑰匙（`Authorization: Bearer`；`kv` 的 `oldkey` 存它的 SHA-256 和到期時間），平常沒有鑰匙，就不能放。同一個檔案再送一次不會重複。
- 資料夾和表單的對應：`以前的紀錄/<項次>_<表單名稱>`（沒有項次就只有名稱；項次和名稱都一樣的表單共用一個），代號存在 D1 的 `old_folders (no, folder)`。Worker 每 10 分鐘呼叫 Apps Script 的 `_oldScan`：還沒有資料夾的表單先建好，直接放進資料夾的檔案列進清單，搬到別張表單的、丟到垃圾桶的跟著改。只看資料夾的第一層；Google 文件、超過 25 MB 的、內容和清單裡一樣的不列。最後一次掃描的時間和結果記在 D1 的 `kv`（`oldScan`）。

### 表單的雲端資料夾

`openForm` 和 `oldFiles` 回傳的 `folder` 是這張表單在 Google 雲端硬碟的資料夾網址。沒有 `records.folder`、或資料夾還沒建好時是空字串，前端不顯示按鍵。這只是連結：對方的 Google 帳號有沒有被分享，要在雲端硬碟設定。

### 核可後自動存檔

紀錄變成「核可」（含複核通過、關閉審核時的送審）後，自動用表單的範本和輸出格式做成檔案，放進 `以前的紀錄/<項次>_<表單名稱>/<年> 核可紀錄/`。前端不用做任何事。

- 哪幾筆要做：`worker/src/shim.js` 的 `commit` 逐列看狀態，和存檔在同一筆交易寫進 D1 的 `filed`，不管是哪個功能改的。
- 什麼時候做：Worker 每 10 分鐘的排程，一輪最多 10 筆（`worker/src/filed.js`），呼叫 Apps Script 的 `_file`（`apps-script/Filed.gs`）。失敗會隔 9 分鐘、18 分鐘…再試，最久隔一小時；第三次還失敗，操作紀錄會有「核可存檔失敗」和原因。
- 核可後又改過內容，會做一份新的換掉舊的；還原成不是核可，檔案移到垃圾桶。只動說明欄寫著這筆紀錄代號的檔案。
- 打勾頁（`noExport`）不做檔案。附件（照片、掃描檔）留在「例行表單附件」，檔案裡只列檔名。

## 退回處理過程

退回：`reviewRecord({ id, ok: false, comment, marks, rev })`。舊的位置寫法是 `args: [id, false, comment, marks, rev]`。`comment` 和 `marks` 至少要有一個，否則回 `need_comment`。

`marks` 是陣列，最多 50 筆：

| 標在哪裡 | 格式 |
| --- | --- |
| 一般欄位（或整個檢查表、整張表格） | `{ k, text }` |
| 檢查表的一項 | `{ k, item, text }` |
| 固定列表格的一列 | `{ k, row, text }`，`row` 是從 0 開始的數字 |
| 可增減列表格的一列 | `{ k, row, text }`，`row` 是那一列的 `_id` |

- `text` 必填，最多 300 字。`col` 目前不使用，收到就照存。位置不存在回 `bad_request`。
- 存在 `rec.history[i].marks`（`act` 是「退回」或「複核退回」），每筆多一個後端組好的 `label`。
- 可增減列表格的 `_id`：前端在填寫或代修送出前，替沒有 `_id` 的列補上（英文字母開頭，只用英數、`_`、`-`，最多 40 字，同一張表格內不重複），畫面上的資料也要一起補，之後原樣送回。沒給、重複或格式不對時由後端補。存檔回應還沒回來又送出沒有 `_id` 的列，後端會給新的代號，代修的歷程就會寫成刪掉又新增。改版前的舊紀錄沒有 `_id`，這時 `row` 送列序，後端會補上 `_id` 並換成它。
- 沒寫整體意見時，`rec.comment` 會是「第一處的名稱：內容（共 N 處）」，歷程的 `msg` 維持空字串。

退回之後：

- `openRecord` 回傳 `base`＝最近一次退回當下的內容，格式同 `data`。重新送審後還在，到核可才變成 `null`；再退回一次就換成新的。
- 在退回的紀錄存草稿，狀態維持「退回」。
- 重新送審的那筆歷程有 `diffs`（文字陣列），和 `base` 比對，表格寫到列和欄：`橘子房，備註：「（空）」→「已交護理站保管」`。刪掉的列是 `改善追蹤第 1 筆：「有這一筆」→「刪掉了」`。檢查表的項目名稱和畫面相同（有分組時帶組名）。每邊最多 60 字，太長時從不同的地方開始取，前後加「…」；附件寫檔名。最多 40 項，超過時最後一項是「另外還有 N 處」。
- 留言只在送審、待複核、退回時可以，看 `can.comment`。留言不通知任何人。
- `myTodo.back` 每筆多了 `reviewer`、`comment`（整體意見，可能是空字串）、`markCount`、`firstMark: { label, text }`（沒有標記時是 `null`）。
- 被退回的只列給原本填的人，退回通知信和每日提醒信也一樣。他停用了、或已經不能填這張表時，改給這張表的負責人；沒有負責人就給退回的人（他要能填這張表）。表單停用時不列。
- 別人在退回的紀錄存檔，填寫人就換成他，和草稿的規則相同；之後只列給他。

## 管理

| 分頁 | fn（params） | 權限 |
| --- | --- | --- |
| 人員 | `listStaffPage`、`listAccounts`。`listStaffPage` 的 `campuses` 是可以選的院區，最後一個是「總部」 | `staff.view` |
| | `saveAccount(row, rev, id, name, title, dept, campus, titles, roles[], email, on, pw)` | `staff.edit`；改 `titles` 另外要 `duties.manage` |
| | `deleteAccount(row, rev)`，見下面的規則 | `staff.edit`；已經在用的帳號另外要 `staff.password`，有職務的另外要 `duties.manage` |
| | `issueFirstCode(ref)`，`ref`＝列號（數字）或帳號（文字） | `staff.edit` |
| | `resetToFirstLogin(ref)`，或 `saveAccount` 帶 `pw`、`id` 或 `email` 改別人已經在用的帳號 | `staff.password` |
| 職務負責人 | `listDuties` | `duties.manage` 或 `forms.manage` |
| | `saveDuty(title, rows[], perm)`、`renameDuty(from, to)` | `duties.manage`；`perm` 另外要 `perms.manage` |
| | `addDuty(title, rows[], perm)`：`rows` 可以不給，沒有人、沒有表單也會留著（存在設定的「職務清單」）。已經有的回 `dup_title` | `duties.manage` |
| | `deleteDuty(title)`：人員的職務和它的權限一起拿掉；還有表單的負責單位或督促單位是它就回 `duty_used` | `duties.manage` |
| 表單 | `listFormConfig`、`saveFormConfig(no, rev, …)`（標籤送 `tag`，規則和 `saveFormTag` 一樣；標籤不算在 `rev` 裡）、`addFormItem(…)`、`getFormSchema(no)`、`saveFormSchema(no, rev, schema, enableReady)`、`getFieldRules(no)`、`saveFieldRules(no, rev, rules)`、`uploadTemplate(no, name, type, b64)`、`parseTemplateSchema(no)` | `forms.manage` |
| | `saveReviewers(forms[{ no, rev }], duties[] 或 rows[])`：一次改一張或很多張的審核人，見下面的規則 | `forms.manage` |
| | `deleteFormItem(no)` | `forms.delete` |
| 操作紀錄 | `getLog(n)` | `logs.view` |
| | `undoInfo(id)`、`undoChange(id, rev)`，見「還原」 | 和原本做那件事一樣 |
| 系統設定 | `getSettings`、`saveSettings(rev, …)`、`syncCalendar`、`installTriggers` | `settings.manage` |
| | `getCampuses`、`saveCampus({ campus, org, start, rev })`，見「院區」 | `settings.manage` |
| | `saveLoginLook(look)`，`look`＝`滿版蓮花` 或 `簡潔`，回傳 `{ look }`。目前的值在 `boot` 的 `opts.login`；還沒登入時用 `GET /` 的 `login`（空白＝還沒選過，用滿版蓮花） | `settings.manage` |
| 職位權限 | `getPerms`、`savePerms(rev, grant)` | `perms.manage`（只有系統管理員） |
| 資料庫連線 | `connectWorker({ url, key })` | `perms.manage` |

人員頁的規則：

- 系統管理員可以改任何人。其他有 `staff.edit` 的人只能改自己，和職位比自己低、權限也不超過自己的人，否則回 `forbidden`；新給的職位也要比自己低，否則回 `role_too_high`。
- 改別人已經在用的帳號（`id`）或 `email`，和重設密碼一樣要 `staff.password`，因為填了誰的 Email，誰就能用 Google 登入這個帳號。「已經在用」是設過密碼或登入過；已經在用的人，`issueFirstCode` 也要 `staff.password`；已經有密碼的人，這組代碼只能拿來接上 Google（`googleLogin`），不能拿去 `firstLogin` 換密碼。有 `staff.password` 的人等於能登入比自己低的帳號，也就能看到那個人職務負責的表。
- `roles` 送空陣列不是「沒有職位」，而是照員工表的「建議系統職位」欄。要停用帳號請用 `on: false`。
- `deleteAccount` 從名單上拿掉、馬上不能登入，職務和「指派」裡的名字一起拿掉，填過的紀錄都留著。員工表那一列不抽掉，只清空並在「在職」寫 `已刪除`（網站用列號認人，抽掉會讓後面的人往前移）；填過或審過紀錄的多留姓名、帳號、院區，院區的審核範圍才不會變。不能刪自己（`self_delete`）；已刪除、有紀錄的人用過的帳號，別人不能再用（`gone_id`），同名的可以。
- 沒有 `duties.manage` 的人，`titles` 請原樣送回或不要送。
- 職務帶有自己沒有的權限時（見「職務的權限」），系統管理員以外的人不能換它的人、改名、移除，也不能在人員頁加上或拿掉它，回 `duty_perm`。

表單頁需要人員名單時用 `listDuties` 的 `staff`：`row, name, title, dept, campus, titles`（職務，用「、」隔開）、`canReview`（有沒有審核權，預覽審核人時用）。只含在職、可以指派的人。`listStaffPage` 要有 `staff.view`，只管表單的人叫不到；它的 `duties` 是全部職務的名稱，由高到低，和 `listDuties` 同一份。

`saveReviewers` 的規則：

- `duties`（職務名稱）和 `rows`（員工列號，用 `listDuties` 的 `staff`）給一個。`duties` 寫進「督促協助單位」，並清掉「指派」裡的審核人；`rows` 寫進「指派」的「審核人」（用「、」隔開的帳號，沒有帳號的用姓名），督促協助單位不動。兩種都是整個換掉，不是加上去。
- `forms` 每一筆都要帶 `listFormConfig` 的 `rev`。有一張被別人改過就全部不存，回 `conflict`。
- 選的人要有審核權（`review.do`），否則回 `no_reviewer`；職務只要有一位負責的人有就可以。
- 回傳新的 `listFormConfig`。整批只有一筆操作紀錄（動作是「審核人」），可以一次還原。由 Cloudflare 執行，不經過 Google。

## 還原

程式在 `apps-script/Undo.gs`。`boot.features.undo` 固定是 `true`，給還沒重新整理的舊畫面看（`flow`、`perms`、`myRecords` 也一樣），現在的前端只看 `old`。

`getLog` 每一列是 `[時間, 帳號, 姓名, 動作, 對象, 說明, 還原編號, 已還原]`：還原編號是空字串就不能還原，已還原是 `'1'` 或空字串。`recordChanges(id)` 回傳 `[{ id, at, by, act, what, done, can }]`，新的在前，最多 50 筆。

1. `undoInfo(id)` 先看會改回什麼：`{ id, at, by, act, target, lines: [{ text, later }], more, notes, why, rev }`。`text` 是「項目：「現在」→「改回」」；`later` 是 `true` 表示那一格之後又被改過，還原會蓋掉。`why` 有字就不能還原，直接顯示。
2. `undoChange({ id, rev })` 真的改。看過之後又有人改就回 `conflict`，重新叫 `undoInfo` 給使用者再看一次。回傳 `retime: true` 時，要再叫一次 `installTriggers`。

- 只改回那一次改到的格子，別的地方之後的修改會留著。還原也會留下紀錄，可以再還原。
- 送審、核可、退回造成的狀態改變要 `records.editAny` 才能改回；救回刪掉的紀錄要 `records.deleteAny`。
- 密碼、寄出的信、輸出的檔案不會還原。新增的人員只會改成不在職，不會刪掉。刪除的人員可以加回來（同一列、原本的職務和指派），密碼要重新設定。
- 修改前的內容只存在 Cloudflare 的 `還原資料`，保留 180 天，不會寫到 Google 試算表。這個功能上線前的修改沒有留下來，不能還原。
- 系統設定和範本由 Google 端執行。Google 端還是舊版程式（沒按一鍵更新）時，由 Worker 比對前後內容補上還原資料（`fillUndo_`）。
- 填寫頁的「上一步」和「重做」只在畫面上，不叫後端（`web/src/lib/steps.ts`）。

## 職位權限頁

`getPerms` 回傳畫矩陣需要的全部資料：

```json
{
  "rev": "…",
  "roles": [{ "name": "管理員", "level": 4, "people": 2, "locked": false }],
  "items": [{ "key": "staff.edit", "group": "管理", "label": "新增、修改人員", "needs": "staff.view", "locked": false }],
  "grant": { "管理員": ["forms.fill", "…"] },
  "defaults": { "管理員": ["forms.fill", "…"] }
}
```

- `savePerms({ rev, grant: { "管理員": [完整清單] } })`，只送有改的職位。回傳新的 `getPerms`。
- `locked` 的職位（系統管理員）和項目（`perms.manage`）不能改。
- `needs` 是上層權限：打開子項目時請一起打開上層，關掉上層時請一起關掉子項目，否則回 `perm_needs`。
- 「還原預設」就是把 `defaults` 送回來。
- 存檔後，對方的下一次呼叫就生效；選單要等對方重新載入 `boot` 才會變。

### 職務的權限

職務也可以有權限，存在同一份設定裡，代號是「職務：名稱」，不會和同名的系統職位混在一起。

- 要先把職務加進來：`addDuty` 或 `saveDuty` 帶 `perm: true`。帶 `perm: false` 是拿掉，勾好的權限一起沒了；不帶就不變。
- 加進來之後，`getPerms` 的 `roles` 會多一筆 `{ "name": "職務：護理長", "duty": "護理長", "level": 0, "people": 2, "locked": false }`，`savePerms` 用同一個 `name` 存。沒加進來的回 `bad_role`。
- 職務預設什麼都沒有。負責的人在自己職位的權限之外，再加上職務勾的；`needs` 要在同一個職務裡先開。`perms.manage` 不能給。
- 改名時權限跟著走；併入已經有的職務時，權限照那個職務原本的；移除職務就一起刪掉。都可以從操作紀錄還原。
- 有 `perms.manage` 的人，`listDuties` 會多 `perms: true`，加進來的職務有 `perm: ["查看總覽", …]`（勾了哪些）。
- 能不能動別人的帳號還是看系統職位高低：職務給了「新增、修改人員」，也只能改職位比自己低的人。

### 預設值

預設值和改版前的行為相同。「✓」表示這個職位有；系統管理員固定全部都有。

| 權限 | 說明 | 填寫者 | 副主任 | 主任 | 管理員 |
| --- | --- | :-: | :-: | :-: | :-: |
| `forms.fill` | 填寫自己負責的表單 | ✓ | ✓ | ✓ | ✓ |
| `records.export` | 輸出 PDF／Word | ✓ | ✓ | ✓ | ✓ |
| `forms.viewAll` | 查看全部表單與紀錄 | | | ✓ | ✓ |
| `forms.fillAll` | 填寫全部表單（代填） | | | ✓ | ✓ |
| `records.editAny` | 修改待複核、已核可的紀錄 | | | | |
| `records.deleteAny` | 刪除別人未核可的紀錄 | | | | |
| `records.old` | 查看以前的紀錄 | | | ✓ | ✓ |
| `records.folder` | 打開表單的雲端資料夾 | | ✓ | ✓ | ✓ |
| `review.do` | 審核自己督促的表單 | | ✓ | ✓ | ✓ |
| `review.coedit` | 審核時代為修改 | | ✓ | ✓ | ✓ |
| `review.all` | 審核全部表單 | | | ✓ | ✓ |
| `review.historyAll` | 查看全部審核紀錄 | | | ✓ | ✓ |
| `review.campuses` | 看和審核其他院區的資料 | | | | ✓ |
| `review.self` | 審核自己填寫的紀錄 | | | | ✓ |
| `review.check` | 複核 | | | | ✓ |
| `review.bulk` | 一鍵審核（一次核可多份） | | ✓ | ✓ | ✓ |
| `overview.view` | 查看總覽 | | | ✓ | ✓ |
| `staff.*`、`duties.manage`、`forms.manage`、`forms.delete`、`logs.view`、`settings.manage` | 管理頁 | | | | |

一個人有多個職位時，權限取聯集。沒有個人例外。

**一鍵審核**：在清單上直接核可的，歷程那一筆多 `bulk: 1`，操作紀錄的說明是「一鍵審核」。哪些算異常，後端 `badItems_`（`Data.gs`）和前端 `badItems`（`formSchema.ts`）要一起改，`tests/web.test.js` 會比對兩邊。

**審核的院區**：沒有 `review.campuses` 的人（預設是主任、副主任），審核、退回、審核留言、代修、複核、待審核清單和審核紀錄都只限自己院區。自己填過、審過的紀錄一定看得到。`openForm`、`openRecord` 的 `form.reviewers` 和送審通知信也只列那個院區的審核人；那個院區沒有審核人時，是同時有 `review.all` 和 `review.campuses` 的人。

## 錯誤碼

完整清單和文字在 `Api.gs` 的 `ERRORS_`。前端需要特別處理的：

| code | 前端要做的事 |
| --- | --- |
| `need_login` | 開登入視窗，登入後重送 |
| `conflict` | 保留使用者的內容，提示重新載入 |
| `busy` | 可以直接再按一次 |
| `need_campus` | 總部的人還沒選院區，先請他選 |
| `forbidden` | 顯示 `msg`，重新載入 `boot` 更新選單 |
| `missing`、`rule` | 標出要補的欄位 |
| `locked_rec` | 重新載入，變成唯讀 |
| `perm_needs`、`role_too_high`、`last_admin` | 顯示 `msg` |
| 其他 | 顯示 `msg` |
