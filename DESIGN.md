# 介面設計規範（參考 Apple 網站與人機介面指南）

> 版本 1.1 · 2026-12-24（顏色改為網站 3.1.0 版起的深暖灰）
> 適用：雙福寶例行性表單網站（AutoFill-Forms），也可整份貼到其他網站專案使用。
> 這份文件整理的是 **設計原則** 與 **我們自己的設計代號（tokens）**。不使用 Apple 的標誌、產品圖片、商標或專屬字型（SF Pro 等），字型一律用系統字型堆疊。

---

## 0. 怎麼用這份文件

1. **新畫面或改畫面前**：先看「1. 設計原則」與「4. 版面」，決定這頁只做一件事、主要按鈕是哪一顆。
2. **寫 CSS 時**：只用「11. CSS Tokens」裡的變數（`--c-*`、`--fs-*`、`--sp-*`、`--r-*`…），不要在元件裡寫死色碼或字級。
3. **貼到別的網站**：整份複製，只要改「11.1 品牌色」那幾行色碼，其他保持不變。
4. **交給 AI 協作時**：在提示裡寫「依照 DESIGN.md 的規範」即可。

---

## 1. 設計原則（從 Apple 學到的六件事）

| 原則 | Apple 的做法 | 我們怎麼做 |
| --- | --- | --- |
| **內容優先（Deference）** | 介面退到背景，讓產品與文字當主角；大量留白、少邊框、少裝飾。 | 畫面以表單內容為主；外框、陰影、顏色只用來區分層次，不拿來裝飾。 |
| **清晰（Clarity）** | 文字在任何尺寸都清楚；圖示意思精準；一個區塊只講一件事。 | 字大、行距寬、標籤寫完整中文（「送出審核」而非「送審」以外的縮寫）。 |
| **層次（Depth / Hierarchy）** | 用字級大小、粗細、背景深淺與半透明材質表現前後關係。 | 用「字級 + 背景層級 + 間距」三者表現層次，不靠框線堆疊。 |
| **一致（Consistency）** | 同一種操作在每個地方長得一樣、位置一樣。 | 主要按鈕永遠在右下（手機在底部全寬）；返回永遠在左上。 |
| **一次一件事（Focus）** | 官網每一屏只有一個標題、一句副標、一到兩個行動連結。 | 每頁只有 **一顆** 實心主要按鈕；其他動作用次要或文字按鈕。 |
| **人人可用（Accessibility）** | 支援放大字、深色模式、減少動態、高對比、鍵盤操作。 | 使用者多為年長同仁：基準字 18px、點擊區 ≥ 48px、對比 ≥ 4.5:1、可調字級。 |

### 1.1 Apple 官網的版面語言（可借用的模式）

- **超大標題 + 一句副標 + 兩個動作**：標題短（一行內）、粗、置中；副標小一級、灰色；下方一個實心膠囊按鈕 + 一個「了解更多 ›」文字連結。
- **區塊交替底色**：白色區塊與淺灰區塊輪流出現，用底色而不是線條來分段。
- **大圓角卡片格（Tiles）**：圓角 18–28px 的卡片排成 2–3 欄，每張卡片一個主題。
- **黏性子導覽列**：捲動後頂部留一條半透明、毛玻璃效果的細列，左邊是頁名，右邊是唯一主要按鈕。
- **極簡頁尾**：小字灰色、分欄連結、註腳編號。
- **動畫克制**：淡入、輕微位移，跟著捲動或手勢；從不搶走注意力。

> 表單系統不是行銷網站：我們借用的是「留白、層次、一次一件事、膠囊按鈕、毛玻璃導覽列、分組清單」，而 **不** 借用滿版大圖與誇張捲動動畫。

---

## 2. 字體（Typography）

### 2.1 字型堆疊

```css
--font-sans: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC",
  "Noto Sans CJK TC", "Microsoft JhengHei", "微軟正黑體", system-ui, "Segoe UI",
  Roboto, "Helvetica Neue", Arial, sans-serif;
--font-mono: ui-monospace, "SF Mono", Menlo, Consolas, "Noto Sans Mono", monospace;
--font-num: var(--font-sans); /* 數字搭配 font-variant-numeric: tabular-nums */
```

- 蘋果裝置會用系統字（含蘋方）；Windows 用微軟正黑體；Android/Chromebook 用 Noto Sans TC。
- **不要** 嵌入 SF Pro 等 Apple 專屬字型（授權只限 Apple 平台 App）。
- 只用 **三種字重**：400（內文）、600（小標、按鈕）、700（標題）。避免 100–300 細體，年長者閱讀困難。

### 2.2 字級階層

Apple iOS 預設內文 17pt、最小 11pt。我們的使用者多為年長同仁，所以 **基準提高到 18px、最小 14px**，並保留 `--fs` 讓使用者自行放大（A- / A / A+）。

| 代號 | 用途 | 字級 | 行高 | 字重 | 字距 |
| --- | --- | --- | --- | --- | --- |
| `display` | 登入頁、首頁大標 | clamp(32px, 5vw, 48px) | 1.15 | 700 | -0.01em |
| `title-1` | 頁面標題 | 30px | 1.25 | 700 | -0.005em |
| `title-2` | 區塊標題 | 24px | 1.3 | 700 | 0 |
| `title-3` | 卡片標題、對話框標題 | 21px | 1.35 | 600 | 0 |
| `headline` | 欄位標籤、表頭強調 | 18px | 1.5 | 600 | 0 |
| `body` | 內文、輸入框文字 | 18px | 1.6 | 400 | 0 |
| `callout` | 按鈕、說明段落 | 17px | 1.5 | 400 / 600 | 0 |
| `subhead` | 次要資訊、表格內文 | 16px | 1.5 | 400 | 0 |
| `footnote` | 提示、時間戳記 | 15px | 1.45 | 400 | 0 |
| `caption` | 徽章、圖說（最小） | 14px | 1.4 | 600 | 0.01em |

規則：
- 中文 **不要** 用負字距（Apple 英文大標的緊字距不適用中文）；大標最多 -0.01em。
- 中文段落行高至少 1.6；段落寬度 ≤ 36 個中文字（約 `max-width: 40em`）。
- 數字欄位（體溫、血壓、金額、日期）加 `font-variant-numeric: tabular-nums`，對齊才好比較。
- 標題用「字級 + 字重」表達層次，不要用底線、全大寫或彩色底。
- 一頁最多用 4 個字級。

---

## 3. 顏色

### 3.1 用色原則

- **中性色是主體，品牌色是點綴**：畫面 90% 是白與淺暖灰；主色深暖灰只用在主要按鈕、選取狀態、連結與重點標記。
- **整頁同一個底色**：頁面、頁首、選單用同一個底色，只有內容方塊（`--c-card`）有顏色。
- **不用大面積紅色**：紅色只出現在文字、圖示、外框與淡底。
- **語意色固定意思**：綠 = 完成／符合、紅 = 錯誤／不符合／刪除、褐黃 = 待處理／提醒、藍灰 = 資訊。
- **不只靠顏色傳達**：狀態一定同時有文字或圖示（✓ 符合、✕ 不符合、！ 逾期）。
- **對比**：一般文字 ≥ 4.5:1；18px 粗體以上或 24px 以上 ≥ 3:1；圖示與輸入框邊框 ≥ 3:1。

### 3.2 主色（雙福寶）

主色是深暖灰 `#5b524d`（2026-12-22 選定）。標誌的玫瑰 `#E2787B` 與暖橘 `#E89D55` 只留在標誌圖檔裡，不拿來當介面顏色。

| 代號 | 淺色模式 | 深色模式 | 用途 | 對比（計算值，淺色 / 深色） |
| --- | --- | --- | --- | --- |
| `--c-brand` | `#5b524d` | `#dcd1c9` | 目前分頁底線、裝飾 | 於頁面底色 7.61:1 / 11.77:1 |
| `--c-brand-strong` | `#5b524d` | `#dcd1c9` | 主要按鈕底、選中的選項、連結 | 按鈕字（`#ffffff` / `#211d1b`）於其上 7.61:1 / 11.15:1 |
| `--c-brand-soft` | `#e9e5e1` | `#3d3632` | 選取列、標記底色 | `--c-brand-strong` 字於其上 6.07:1 / 7.90:1 |
| `--c-sun` | `#918780` | `#91867f` | 進度、輔助圖形（不用在小字） | 於頁面底色 3.51:1 / 4.98:1 |

### 3.3 中性色與背景層級

用 **底色深淺** 而不是框線分層：頁面一個底色，內容方塊浮出來，方塊裡的輸入框再回到頁面的亮度：

| 代號 | 淺色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--c-bg` | `#ffffff` | `#1b1817` | 頁面、頁首、選單的共同底色 |
| `--c-card` | `#f5f4f2` | `#292523` | 內容方塊：卡片、清單、表格 |
| `--c-surface` | `#ffffff` | `#1f1b1a` | 方塊裡的輸入框和小格 |
| `--c-surface-2` | `#ece8e4` | `#37312d` | 表頭、滑過與選中的列 |
| `--c-pop` | `#ffffff` | `#292523` | 對話框、下拉選單 |
| `--c-seg` | `#ffffff` | `#554c46` | 分段控制的選中項 |
| `--c-fill` | `rgba(91,82,77,.11)` | `rgba(241,236,232,.11)` | 次要按鈕、未選的選項、分段控制底 |
| `--c-text` | `#2f2a27` | `#f1ece8` | 主要文字（內容方塊上 12.90:1 / 12.94:1） |
| `--c-text-2` | `#675e58` | `#b8aea7` | 次要文字（內容方塊上 5.76:1 / 6.98:1） |
| `--c-separator` | `#e3dfda` | `#3b3531` | 分隔線（純裝飾，不承載資訊） |
| `--c-border` | `#918780` | `#91867f` | 輸入框邊框（內容方塊上 3.19:1 / 4.28:1） |

> 淺色的 `--c-border` 在 `--c-surface-2` 和 `--c-brand-soft` 上不到 3:1（2.88、2.80），輸入框不要放在這兩種底色上。

### 3.4 語意色

| 代號 | 淺色字 / 底 | 深色字 / 底 | 意思 |
| --- | --- | --- | --- |
| `--c-ok` / `--c-ok-bg` | `#3d6a4b` / `#eaf0eb` | `#a0cdab` / `#26322a` | 完成、符合、已核可 |
| `--c-danger` / `--c-danger-bg` | `#a23a2e` / `#f4ece9` | `#f0a193` / `#38292a` | 錯誤、不符合、刪除 |
| `--c-warn` / `--c-warn-bg` | `#80560f` / `#f4efe4` | `#e6c080` / `#362e20` | 待處理、即將到期 |
| `--c-info` / `--c-info-bg` | `#4b5a63` / `#ebeeef` | `#b4c6d0` / `#272d31` | 說明、提示 |

四組的字在自己的淡底上，淺色至少 5.4:1，深色至少 6.7:1。

### 3.5 深色模式

- 跟隨系統（`prefers-color-scheme`），並允許使用者手動切換（`data-theme="light|dark"`）。
- 深色模式 **內容方塊比頁面亮**：頁面 `#1b1817` → 內容方塊與浮層 `#292523` → 選中的列 `#37312d`；方塊裡的輸入框用較暗的 `#1f1b1a`。不要用陰影表現高度。
- 主色在深色模式改用淺暖灰 `#dcd1c9`，按鈕上的字改用深色 `#211d1b`。
- 圖片、Logo 在深色模式下不要反相；必要時準備深色版。
- 兩種模式都要各自檢查對比。

---

## 4. 版面、間距與格線

### 4.1 間距尺度（4px 基準，常用 8 的倍數）

| 代號 | 值 | 典型用途 |
| --- | --- | --- |
| `--sp-1` | 4px | 圖示與文字間 |
| `--sp-2` | 8px | 同組元素間（標籤與輸入框） |
| `--sp-3` | 12px | 有外框元件之間的最小間距（Apple 建議 ~12pt） |
| `--sp-4` | 16px | 卡片內距（手機）、欄位之間 |
| `--sp-5` | 24px | 卡片內距（桌機）、無外框元件之間（Apple 建議 ~24pt） |
| `--sp-6` | 32px | 區塊之間 |
| `--sp-7` | 48px | 大區塊之間 |
| `--sp-8` | 64px | 頁首與內容 |
| `--sp-9` | 96px | 首頁／登入頁區段上下留白（Apple 官網常用 80–120px） |

原則：**同組靠近、異組拉開**。元素之間的距離比框線更能表達「誰跟誰是一組」。

### 4.2 容器與格線

| 代號 | 值 | 用途 |
| --- | --- | --- |
| `--w-text` | 680px | 純文字、單欄表單（閱讀最舒適寬度） |
| `--w-content` | 980px | 一般內容頁（Apple 官網經典內容寬度） |
| `--w-wide` | 1200px | 儀表板、表格 |
| 左右邊距 | 手機 16px、平板 24px、桌機 32px 以上 | |

- 斷點：`600px`（手機／平板）、`1024px`（平板／桌機）。內容先寫手機版，再往上加欄。
- 卡片格：手機 1 欄、平板 2 欄、桌機 3 欄，欄距 `--sp-4`～`--sp-5`。
- 表單一律 **單欄**；只有「單位＋數值」「起訖日期」這類天生成對的欄位才並排。

### 4.3 圓角

| 代號 | 值 | 用途 |
| --- | --- | --- |
| `--r-xs` | 6px | 徽章、小標籤、核取方塊 |
| `--r-sm` | 10px | 輸入框、次要按鈕、表格外框 |
| `--r-md` | 14px | 卡片、清單群組 |
| `--r-lg` | 20px | 對話框、底部抽屜、大卡片 |
| `--r-xl` | 28px | 首頁特色卡片（Tile） |
| `--r-pill` | 999px | 主要按鈕、分段控制、篩選膠囊 |

巢狀圓角：內層圓角 = 外層圓角 − 內距（例如卡片 20px、內距 8px，內層用 12px）。

### 4.4 陰影與材質

- 淺色模式只用兩級陰影；深色模式不用陰影、改用較亮底色。
- **毛玻璃材質**（導覽列、底部操作列、浮動工具列）：半透明底 + 背景模糊。內容捲到下方時仍隱約可見，產生層次感。
- 毛玻璃上的文字要確保對比；不支援 `backdrop-filter` 的瀏覽器退回不透明底色。

---

## 5. 動態（Motion）

| 代號 | 值 | 用途 |
| --- | --- | --- |
| `--dur-1` | 120ms | 按下、hover、切換顏色 |
| `--dur-2` | 220ms | 展開／收合、分段切換、Toast 出現 |
| `--dur-3` | 360ms | 對話框、抽屜、頁面轉場 |
| `--ease-standard` | `cubic-bezier(.25,.1,.25,1)` | 一般 |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | 元素進場（快進慢停） |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | 元素退場 |

規則：
- 動畫是為了 **說明發生了什麼**（從哪來、到哪去），不是裝飾。
- 只動 `opacity` 與 `transform`，不要動寬高、不要動模糊。
- 按下按鈕時輕微縮小（`scale(.98)`）給回饋。
- **尊重「減少動態」**：`prefers-reduced-motion: reduce` 時改成單純淡入淡出或直接切換。
- 不做自動輪播、閃爍、無限循環動畫。
- 不用會自己消失的重要訊息；Toast 只放「已儲存」這類可以錯過的訊息，錯誤訊息要留在畫面上直到使用者處理。

---

## 6. 元件

### 6.1 頂部導覽列（Global Nav）

- 高度 56px（Apple 官網 44–48px，我們為年長者放大）；黏在頂部，毛玻璃底。
- 左：Logo + 系統名稱（點了回首頁）。中／右：3–5 個主要分頁。最右：使用者名稱與選單。
- 目前所在分頁：文字用 `--c-text` 粗體 + 下方 3px 主色底線；其他分頁 `--c-text-2`。
- 手機：分頁改成 **底部分頁列（Tab Bar）**，最多 5 個，圖示 + 文字（文字不可省略）。

### 6.2 頁面子導覽（Local Nav）

- 捲動超過頁面標題後出現，高度 52px、毛玻璃底。
- 左：頁名（`title-3`）；右：這頁唯一的主要按鈕（膠囊形）。
- 填寫頁可在這裡放「必填 x / y」進度。

### 6.3 分頁與分段控制（Tabs / Segmented Control）

- 同一頁切換 2–5 個「視圖」用 **分段控制**：膠囊外框、`--c-fill` 底、選中項用 `--c-seg` 底浮起小片。
- 切換「篩選條件」用 **篩選膠囊（Chips）**，可多選，選中為 `--c-brand-soft` 底 + `--c-brand-strong` 字 + ✓。
- 分頁超過 5 個時改用下拉選單或側邊清單，不要橫向捲動藏起來。

### 6.4 按鈕

| 類型 | 外觀 | 用在哪 |
| --- | --- | --- |
| **主要（Filled）** | `--c-brand-strong` 底、`--c-on-brand` 字、膠囊形 | 每頁只有一顆：送出、儲存、登入 |
| **次要（Tinted）** | `--c-brand-soft` 底、`--c-brand-strong` 字 | 暫存、匯出、新增 |
| **一般（Gray）** | `--c-fill` 底、`--c-text` 字 | 取消、篩選、返回 |
| **文字（Plain）** | 無底、`--c-brand-strong` 字，可加「›」 | 「了解更多 ›」「查看全部 ›」 |
| **危險（Destructive）** | `--c-danger` 字（一般）或 `--c-danger-bg` 底 `--c-danger` 字（確認框內） | 刪除、退回 |

尺寸：
- 標準高 48px、左右內距 22px、字 17px 600。
- 大按鈕（手機底部主要動作）高 56px、全寬。
- 小按鈕（表格列內）高 40px，但點擊區用 padding 撐到 44px 以上。
- 按鈕文字用 **動詞**：「送出審核」「儲存草稿」，不用「確定」「OK」。
- 危險動作要 **確認兩次**：對話框標題寫清楚後果（「刪除這筆紀錄？刪除後無法復原」），確認按鈕寫「刪除」不是「確定」。
- 停用狀態透明度 .4，並在旁邊說明為什麼不能按（例如「還有 3 個必填欄位」）。

### 6.5 卡片（Cards / Tiles）

- `--c-card` 底、`--r-md` 圓角、內距 `--sp-4`（手機）／`--sp-5`（桌機），不加陰影。
- 結構：標題（`title-3`）→ 一行說明（`footnote`、次要色）→ 狀態徽章 → 動作。
- 整張卡片可點時，整張都是點擊區，hover 時輕微浮起（`--shadow-2`），不要只有標題能點。
- 卡片內不再放卡片；需要分組就用分隔線或 `--c-surface-2` 小區塊。

### 6.6 分組清單（Grouped List，學 iOS「設定」）

最適合「待辦表單」「人員清單」「設定」：

- 直接放在頁面底色上；每組一個 `--c-card` 圓角塊（`--r-md`）。
- 每列高 ≥ 56px：左圖示（可選）→ 主文字 + 次文字 → 右側值或徽章 → `›`。
- 列與列之間是從文字起點開始的細分隔線（不貫穿整列）。
- 組標題在圓角塊上方，`footnote` 字、次要色；組說明在圓角塊下方。

### 6.7 表單

- **標籤在上、輸入框在下**，不要把標籤放進 placeholder（輸入後就看不到了）。
- 輸入框高 48px、字 18px、**圓膠囊**（`--r-pill`，2026-12-16 使用者指定，同 Claude 對話輸入列）、1px 框 `--c-border`、`--c-surface` 底；多行文字用 `--r-lg` 大圓角。
- 按鈕與選項一律用全站膠囊按鈕（同「重新載入」）：無框，未選 `--c-fill` 灰底，選中用主色實心底；檢查表的「正常」選中也用主色，「異常」選中用 `--c-surface` 底加紅字與紅框。
- 聚焦：邊框改 `--c-brand-strong` + 外圈 3px 半透明主色光暈。
- 必填：標籤後加紅色「*」與文字「必填」給螢幕閱讀器；選填欄位標「（選填）」比標必填更清楚時就標選填。
- 提示文字放在輸入框 **下方**，`footnote` 次要色。
- 錯誤：邊框與訊息變 `--c-danger`，訊息以「！」開頭並說明怎麼修正（「請填寫 35–42 之間的體溫」）。在使用者離開欄位後才驗證，不要邊打邊罵。
- 送出前若有問題，在頂部列出所有問題清單，點了跳到對應欄位。
- 選項 ≤ 5 個用 **大按鈕／單選卡片**，> 5 個才用下拉選單。
- 檢查表結果（符合／不符合／不適用）用三顆並排大按鈕，選中時依上面的按鈕樣式變色 + 圖示。
- 日期、時間用原生 `<input type="date|time">`，手機會跳出系統選擇器。
- 數字欄位用 `inputmode="decimal"`，並在右側標單位（℃、mmHg、次）。
- 長表單分段，每段一個標題；頂部或底部黏著進度（「必填 12 / 18」）。
- 自動暫存，並在畫面上顯示「已自動暫存 14:32」。

### 6.8 表格

- 桌機：表頭 `--c-surface-2` 底、`footnote` 600 字；列高 ≥ 52px；只用水平分隔線，不畫直線。
- 數字靠右、文字靠左、狀態置中；數字用等寬數字。
- 表頭黏在頂部；第一欄（名稱）可黏在左側。
- 可點的列整列 hover 變 `--c-surface-2`。
- 手機（< 600px）：表格轉成 **分組清單或卡片**，每列一張，不要讓使用者左右捲動看表格。
- 空狀態：一句說明 + 一個行動（「這個月還沒有紀錄。 新增第一筆 ›」）。

### 6.9 對話框與底部抽屜（Sheet）

- 桌機：置中對話框，最寬 560px、`--r-lg`、背後 40% 黑色遮罩。
- 手機：從底部滑出的抽屜，頂部有拖曳把手，也一定要有「關閉」按鈕（不能只靠手勢）。
- 按鈕順序：右邊是主要動作，左邊是取消；手機上主要動作在上、全寬。
- 打開時焦點移到對話框內，關閉後焦點回到原按鈕；`Esc` 可關閉。

### 6.10 徽章、狀態標籤

- 膠囊形、`caption` 字、600 字重，語意底色 + 語意字色 + 圖示或文字：`✓ 已完成`、`！ 逾期 2 天`、`待審核`。
- 數量徽章（紅點數字）只用在「需要我處理」的地方，最多顯示 99+。

### 6.11 通知訊息

| 類型 | 用法 |
| --- | --- |
| **橫幅（Banner）** | 頁面頂部，語意底色，可關閉；用於「有 3 張表單逾期」這類重要提醒。 |
| **Toast** | 底部中央，2–4 秒消失，只放可錯過的回饋（「已儲存」）。 |
| **行內訊息** | 欄位或區塊旁，用於錯誤與驗證。 |

### 6.12 空狀態、載入

- 空狀態：一個簡單線條圖示 + 一句話說明 + 一個主要動作。
- 載入：超過 300ms 才顯示；用骨架畫面（灰色圓角塊）比轉圈圈好；超過 3 秒要顯示文字（「正在讀取表單…」）。

---

## 7. 圖示與圖片

- 圖示用 **開源線條圖示集**（建議 [Lucide](https://lucide.dev)、[Phosphor](https://phosphoricons.com) 或 [Tabler](https://tabler.io/icons)），線寬一致 1.75–2px、圓角端點，風格接近 Apple 的符號系統但不是 SF Symbols。
- 圖示尺寸 20px（行內）／24px（按鈕、清單）／32px（分頁列），顏色跟隨文字色（`currentColor`）。
- 圖示一定配文字；只有通用到不會誤解的（✕ 關閉、‹ 返回、🔍 搜尋）才可單獨使用，且要有 `aria-label`。
- 不使用 emoji 當介面圖示（各平台長得不一樣）。
- 照片：真實、明亮、自然光，以機構環境與長輩生活為主，不用網路圖庫的擺拍感照片；需取得肖像同意。
- 圖片圓角與所在卡片一致；用 `aspect-ratio` 固定比例避免載入時跳動。
- 不使用 Apple 的產品照、Logo、商標或介面截圖。

---

## 8. 文字與語氣

- 繁體中文、台灣用語（「儲存」不是「保存」、「設定」不是「設置」、「帳號」不是「賬戶」）。
- 中英、中數之間不強制加空格，但同一個畫面要一致；建議中文與數字間不加空格（「每週3次」→ 依原表單用語）。
- 全形標點：，。、：；「」（）。
- 按鈕用動詞，標題用名詞，說明用一句完整的話。
- 直接說結果：「已送出，等待主任審核」，不要「操作成功」。
- 錯誤訊息說明 **怎麼辦**，不責備使用者。
- 日期格式：`2026/12/14（一）`；時間 24 小時制 `14:30`。

---

## 9. 無障礙與年長使用者

| 項目 | 規範 |
| --- | --- |
| 字級 | 基準 18px、最小 14px；提供 A- / A / A+（`--fs` = 0.9 / 1 / 1.2），可放大到 200% 不破版。 |
| 點擊區 | 最小 44×44px（Apple 標準），本專案主要操作 48px 以上；元件間至少 12px。 |
| 對比 | 文字 4.5:1、大字 3:1、輸入框邊框與圖示 3:1；淺色與深色都要檢查。 |
| 焦點 | 所有可操作元素都有清楚的 `:focus-visible` 外框（3px 品牌色），不可 `outline:none`。 |
| 鍵盤 | Tab 順序符合閱讀順序；`Enter` 送出、`Esc` 關閉對話框。 |
| 色盲 | 狀態一定附文字或圖示，不只靠紅綠。 |
| 動態 | 支援 `prefers-reduced-motion`；不自動播放、不閃爍。 |
| 時間 | 不用自動消失的重要訊息；登入逾時前要提醒並可延長。 |
| 語意 | 用正確 HTML（`button`、`label for`、`fieldset/legend`、`table th`）；圖示按鈕加 `aria-label`。 |
| 認知 | 一頁一件事；多步驟流程顯示「第 2 步，共 3 步」；不可逆操作確認兩次。 |

---

## 10. 檢查清單（每次改畫面前後看一次）

- [ ] 這頁只有一顆實心主要按鈕？
- [ ] 所有顏色、字級、間距都用 tokens，沒有寫死？
- [ ] 手機寬度 375px 下沒有左右捲動？
- [ ] 字級放大到 A+ 不破版？
- [ ] 深色模式看過一遍，對比足夠？
- [ ] 狀態除了顏色還有文字或圖示？
- [ ] 所有可點元素 ≥ 44px，且有 hover 與 focus 樣式？
- [ ] 錯誤訊息有說明怎麼修正？
- [ ] 刪除、退回等不可逆操作有確認？
- [ ] 開啟「減少動態」後沒有大幅移動的動畫？

---

## 11. CSS Tokens（可直接貼上）

### 11.1 品牌色（換專案只改這裡）

```css
:root {
  /* 品牌色：換到其他網站時，只要改這 8 行 */
  --brand:           #5b524d; /* 品牌主色（裝飾、目前分頁底線） */
  --brand-strong:    #5b524d; /* 主要按鈕底、選中的選項、連結；白字對比需 ≥ 4.5:1 */
  --brand-soft:      #e9e5e1; /* 選取底色 */
  --brand-2:         #918780; /* 輔助圖形、進度 */
  --brand-strong-dk: #dcd1c9; /* 深色模式下的 brand-strong */
  --brand-soft-dk:   #3d3632; /* 深色模式下的 brand-soft */
  --brand-2-dk:      #91867f;
  --on-brand-strong-dk: #211d1b; /* 深色模式主要按鈕上的字色 */
}
```

### 11.2 完整 Tokens

```css
:root {
  color-scheme: light dark;

  /* 字型 */
  --font-sans: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC",
    "Noto Sans CJK TC", "Microsoft JhengHei", "微軟正黑體", system-ui, "Segoe UI",
    Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, "Noto Sans Mono", monospace;

  /* 使用者字級倍率：A- 0.9 / A 1 / A+ 1.2 */
  --fs: 1;

  /* 字級 */
  --fs-display:  clamp(calc(32px * var(--fs)), 5vw, calc(48px * var(--fs)));
  --fs-title-1:  calc(30px * var(--fs));
  --fs-title-2:  calc(24px * var(--fs));
  --fs-title-3:  calc(21px * var(--fs));
  --fs-headline: calc(18px * var(--fs));
  --fs-body:     calc(18px * var(--fs));
  --fs-callout:  calc(17px * var(--fs));
  --fs-subhead:  calc(16px * var(--fs));
  --fs-footnote: calc(15px * var(--fs));
  --fs-caption:  calc(14px * var(--fs));

  --lh-tight: 1.2;
  --lh-snug:  1.35;
  --lh-body:  1.6;

  --fw-regular: 400;
  --fw-semibold: 600;
  --fw-bold: 700;

  /* 顏色：淺色 */
  --c-brand:          var(--brand);
  --c-brand-strong:   var(--brand-strong);
  --c-brand-soft:     var(--brand-soft);
  --c-on-brand:       #ffffff;
  --c-sun:            var(--brand-2);

  --c-bg:        #ffffff;
  --c-card:      #f5f4f2;
  --c-surface:   #ffffff;
  --c-surface-2: #ece8e4;
  --c-pop:       #ffffff;
  --c-seg:       #ffffff;
  --c-fill:      rgba(91, 82, 77, .11);
  --c-fill-2:    rgba(91, 82, 77, .18);
  --c-text:      #2f2a27;
  --c-text-2:    #675e58;
  --c-separator: #e3dfda;
  --c-border:    #918780;
  --c-overlay:   rgba(0, 0, 0, .4);
  --c-material:  rgba(255, 255, 255, .72);

  --c-ok:        #3d6a4b;  --c-ok-bg:     #eaf0eb;
  --c-danger:    #a23a2e;  --c-danger-bg: #f4ece9;
  --c-warn:      #80560f;  --c-warn-bg:   #f4efe4;
  --c-info:      #4b5a63;  --c-info-bg:   #ebeeef;

  --c-focus: color-mix(in srgb, var(--c-brand-strong) 45%, transparent);

  /* 間距 */
  --sp-1: 4px;  --sp-2: 8px;  --sp-3: 12px; --sp-4: 16px; --sp-5: 24px;
  --sp-6: 32px; --sp-7: 48px; --sp-8: 64px; --sp-9: 96px;

  /* 容器 */
  --w-text: 680px;
  --w-content: 980px;
  --w-wide: 1200px;
  --gutter: 16px;

  /* 尺寸 */
  --tap: 48px;        /* 主要點擊高度（Apple 最小 44） */
  --tap-min: 44px;
  --nav-h: 56px;
  --subnav-h: 52px;
  --input-h: 48px;

  /* 圓角 */
  --r-xs: 6px; --r-sm: 10px; --r-md: 14px; --r-lg: 20px; --r-xl: 28px; --r-pill: 999px;

  /* 陰影 */
  --shadow-1: 0 1px 2px rgba(51, 40, 35, .06), 0 2px 8px rgba(51, 40, 35, .06);
  --shadow-2: 0 4px 12px rgba(51, 40, 35, .08), 0 12px 32px rgba(51, 40, 35, .10);

  /* 材質 */
  --blur: saturate(180%) blur(20px);

  /* 動態 */
  --dur-1: 120ms; --dur-2: 220ms; --dur-3: 360ms;
  --ease-standard: cubic-bezier(.25, .1, .25, 1);
  --ease-out: cubic-bezier(.2, .8, .2, 1);
  --ease-in: cubic-bezier(.4, 0, 1, 1);
}

@media (min-width: 600px)  { :root { --gutter: 24px; } }
@media (min-width: 1024px) { :root { --gutter: 32px; } }

/* 深色模式：跟隨系統，可用 data-theme 手動覆寫 */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --c-brand:        var(--brand-strong-dk);
    --c-brand-strong: var(--brand-strong-dk);
    --c-brand-soft:   var(--brand-soft-dk);
    --c-on-brand:     var(--on-brand-strong-dk);
    --c-sun:          var(--brand-2-dk);
    --c-bg: #1b1817; --c-card: #292523; --c-surface: #1f1b1a; --c-surface-2: #37312d;
    --c-pop: #292523; --c-seg: #554c46;
    --c-fill: rgba(241, 236, 232, .11); --c-fill-2: rgba(241, 236, 232, .19);
    --c-text: #f1ece8; --c-text-2: #b8aea7;
    --c-separator: #3b3531; --c-border: #91867f;
    --c-overlay: rgba(0, 0, 0, .6); --c-material: rgba(27, 24, 23, .72);
    --c-ok: #a0cdab;     --c-ok-bg: #26322a;
    --c-danger: #f0a193; --c-danger-bg: #38292a;
    --c-warn: #e6c080;   --c-warn-bg: #362e20;
    --c-info: #b4c6d0;   --c-info-bg: #272d31;
    --shadow-1: none; --shadow-2: none;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --c-brand:        var(--brand-strong-dk);
  --c-brand-strong: var(--brand-strong-dk);
  --c-brand-soft:   var(--brand-soft-dk);
  --c-on-brand:     var(--on-brand-strong-dk);
  --c-sun:          var(--brand-2-dk);
  --c-bg: #1b1817; --c-card: #292523; --c-surface: #1f1b1a; --c-surface-2: #37312d;
  --c-pop: #292523; --c-seg: #554c46;
  --c-fill: rgba(241, 236, 232, .11); --c-fill-2: rgba(241, 236, 232, .19);
  --c-text: #f1ece8; --c-text-2: #b8aea7;
  --c-separator: #3b3531; --c-border: #91867f;
  --c-overlay: rgba(0, 0, 0, .6); --c-material: rgba(27, 24, 23, .72);
  --c-ok: #a0cdab;     --c-ok-bg: #26322a;
  --c-danger: #f0a193; --c-danger-bg: #38292a;
  --c-warn: #e6c080;   --c-warn-bg: #362e20;
  --c-info: #b4c6d0;   --c-info-bg: #272d31;
  --shadow-1: none; --shadow-2: none;
}
:root[data-theme="light"] { color-scheme: light; }

/* 減少動態 */
@media (prefers-reduced-motion: reduce) {
  :root { --dur-1: 0ms; --dur-2: 0ms; --dur-3: 0ms; }
  *, *::before, *::after { scroll-behavior: auto !important; }
}
```

### 11.3 基礎樣式

```css
*, *::before, *::after { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--c-bg);
  color: var(--c-text);
  font: var(--fw-regular) var(--fs-body) / var(--lh-body) var(--font-sans);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

h1, .t-title-1 { font-size: var(--fs-title-1); line-height: 1.25; font-weight: var(--fw-bold); margin: 0 0 var(--sp-4); }
h2, .t-title-2 { font-size: var(--fs-title-2); line-height: 1.3;  font-weight: var(--fw-bold); margin: var(--sp-6) 0 var(--sp-3); }
h3, .t-title-3 { font-size: var(--fs-title-3); line-height: var(--lh-snug); font-weight: var(--fw-semibold); margin: 0 0 var(--sp-2); }
.t-display  { font-size: var(--fs-display); line-height: 1.15; font-weight: var(--fw-bold); letter-spacing: -.01em; }
.t-headline { font-size: var(--fs-headline); font-weight: var(--fw-semibold); }
.t-subhead  { font-size: var(--fs-subhead); }
.t-footnote { font-size: var(--fs-footnote); color: var(--c-text-2); }
.t-caption  { font-size: var(--fs-caption); color: var(--c-text-2); }
.t-num      { font-variant-numeric: tabular-nums; }

a { color: var(--c-brand-strong); text-decoration: none; }
a:hover { text-decoration: underline; text-underline-offset: .2em; }

:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: 2px;
  border-radius: var(--r-xs);
}

.container { width: 100%; max-width: calc(var(--w-content) + var(--gutter) * 2); margin-inline: auto; padding-inline: var(--gutter); }
.container--text { max-width: calc(var(--w-text) + var(--gutter) * 2); }
.container--wide { max-width: calc(var(--w-wide) + var(--gutter) * 2); }

.section     { padding-block: var(--sp-7); }
.section--alt { background: var(--c-surface-2); }  /* 區塊交替底色 */
@media (min-width: 1024px) { .hero { padding-block: var(--sp-9); text-align: center; } }

.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
```

### 11.4 元件樣式

```css
/* ---------- 毛玻璃導覽列 ---------- */
.nav {
  position: sticky; top: 0; z-index: 50;
  height: var(--nav-h);
  display: flex; align-items: center; gap: var(--sp-4);
  padding-inline: var(--gutter);
  background: var(--c-material);
  -webkit-backdrop-filter: var(--blur); backdrop-filter: var(--blur);
  border-bottom: 1px solid var(--c-separator);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .nav { background: var(--c-bg); }
}
.nav__brand { display: flex; align-items: center; gap: var(--sp-2); font-weight: var(--fw-bold); color: var(--c-text); }
.nav__link {
  display: inline-flex; align-items: center; min-height: var(--tap-min);
  padding-inline: var(--sp-3); color: var(--c-text-2); font-size: var(--fs-callout);
  border-bottom: 3px solid transparent;
}
.nav__link[aria-current="page"] { color: var(--c-text); font-weight: var(--fw-semibold); border-bottom-color: var(--c-brand); }

/* ---------- 按鈕 ---------- */
.btn {
  appearance: none; border: 0; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2);
  min-height: var(--tap); padding: 0 22px;
  border-radius: var(--r-pill);
  font: var(--fw-semibold) var(--fs-callout) / 1.2 var(--font-sans);
  text-decoration: none; white-space: nowrap;
  transition: background-color var(--dur-1) var(--ease-standard), transform var(--dur-1) var(--ease-standard);
}
.btn:active { transform: scale(.98); }
.btn:disabled, .btn[aria-disabled="true"] { opacity: .4; cursor: not-allowed; transform: none; }

.btn--primary { background: var(--c-brand-strong); color: var(--c-on-brand); }
.btn--primary:hover { background: color-mix(in srgb, var(--c-brand-strong) 88%, #000); }
.btn--tinted  { background: var(--c-brand-soft); color: var(--c-brand-strong); }
.btn--gray    { background: var(--c-fill); color: var(--c-text); }
.btn--gray:hover { background: var(--c-fill-2); }
.btn--plain   { background: transparent; color: var(--c-brand-strong); padding-inline: var(--sp-2); }
.btn--plain:hover { text-decoration: underline; text-underline-offset: .2em; }
.btn--danger  { background: var(--c-danger-bg); color: var(--c-danger); }
.btn--danger-text { background: transparent; color: var(--c-danger); }
.btn--lg      { min-height: 56px; font-size: var(--fs-body); }
.btn--block   { width: 100%; }
.btn--sm      { min-height: 40px; padding: 0 var(--sp-4); font-size: var(--fs-subhead); }
.link-more::after { content: " ›"; }

/* ---------- 分段控制 ---------- */
.segmented {
  display: inline-flex; padding: 3px; gap: 2px;
  background: var(--c-fill); border-radius: var(--r-pill);
}
.segmented button {
  appearance: none; border: 0; background: transparent; cursor: pointer;
  min-height: 42px; padding: 0 var(--sp-4); border-radius: var(--r-pill);
  font: var(--fw-semibold) var(--fs-subhead) var(--font-sans); color: var(--c-text-2);
  transition: background-color var(--dur-2) var(--ease-standard);
}
.segmented button[aria-pressed="true"], .segmented button[aria-selected="true"] {
  background: var(--c-seg); color: var(--c-text); box-shadow: var(--shadow-1);
}

/* ---------- 篩選膠囊 ---------- */
.chip {
  display: inline-flex; align-items: center; gap: var(--sp-1);
  min-height: 40px; padding: 0 var(--sp-4); border-radius: var(--r-pill);
  border: 1px solid var(--c-separator); background: var(--c-surface);
  font-size: var(--fs-subhead); color: var(--c-text); cursor: pointer;
}
.chip[aria-pressed="true"] { background: var(--c-brand-soft); border-color: transparent; color: var(--c-brand-strong); font-weight: var(--fw-semibold); }
.chip[aria-pressed="true"]::before { content: "✓"; }

/* ---------- 卡片 ---------- */
.card {
  background: var(--c-card);
  border-radius: var(--r-md);
  padding: var(--sp-4);
  display: grid; gap: var(--sp-2);
}
@media (min-width: 600px) { .card { padding: var(--sp-5); } }
a.card, .card--link { color: inherit; text-decoration: none; transition: box-shadow var(--dur-2) var(--ease-standard), transform var(--dur-2) var(--ease-standard); }
a.card:hover, .card--link:hover { box-shadow: var(--shadow-2); transform: translateY(-2px); }
.tile { border-radius: var(--r-xl); padding: var(--sp-6); background: var(--c-card); }
.grid { display: grid; gap: var(--sp-4); grid-template-columns: 1fr; }
@media (min-width: 600px)  { .grid { grid-template-columns: repeat(2, 1fr); gap: var(--sp-5); } }
@media (min-width: 1024px) { .grid--3 { grid-template-columns: repeat(3, 1fr); } }

/* ---------- 分組清單 ---------- */
.list-group-title { margin: var(--sp-5) var(--sp-4) var(--sp-2); font-size: var(--fs-footnote); color: var(--c-text-2); }
.list { background: var(--c-card); border-radius: var(--r-md); overflow: hidden; margin: 0; padding: 0; list-style: none; }
.list__row {
  display: flex; align-items: center; gap: var(--sp-3);
  min-height: 56px; padding: var(--sp-3) var(--sp-4);
  color: inherit; text-decoration: none; position: relative;
}
.list__row + .list__row::before {
  content: ""; position: absolute; top: 0; right: 0; left: var(--sp-4);
  border-top: 1px solid var(--c-separator);
}
.list__main { flex: 1; min-width: 0; }
.list__sub  { display: block; font-size: var(--fs-footnote); color: var(--c-text-2); }
a.list__row::after { content: "›"; color: var(--c-text-2); font-size: 1.3em; }
a.list__row:hover { background: var(--c-surface-2); }

/* ---------- 表單 ---------- */
.field { display: grid; gap: var(--sp-2); margin-bottom: var(--sp-5); }
.field__label { font-size: var(--fs-headline); font-weight: var(--fw-semibold); }
.field__req { color: var(--c-danger); margin-left: 2px; }
.field__hint { font-size: var(--fs-footnote); color: var(--c-text-2); }
.field__error { font-size: var(--fs-footnote); color: var(--c-danger); font-weight: var(--fw-semibold); }
.field__error::before { content: "！"; }

.input, .select, .textarea {
  width: 100%; min-height: var(--input-h);
  padding: 10px 14px;
  font: var(--fs-body) / 1.4 var(--font-sans); color: var(--c-text);
  background: var(--c-surface);
  border: 1px solid var(--c-border); border-radius: var(--r-sm);
  transition: border-color var(--dur-1), box-shadow var(--dur-1);
}
.textarea { min-height: 120px; resize: vertical; line-height: var(--lh-body); }
.input:focus, .select:focus, .textarea:focus {
  outline: none; border-color: var(--c-brand-strong);
  box-shadow: 0 0 0 3px var(--c-focus);
}
.input[aria-invalid="true"], .select[aria-invalid="true"], .textarea[aria-invalid="true"] {
  border-color: var(--c-danger); background: var(--c-danger-bg);
}
.input-unit { display: flex; align-items: center; gap: var(--sp-2); }
.input-unit > span { color: var(--c-text-2); white-space: nowrap; }

/* 大按鈕選項（符合／不符合／不適用） */
.choice { display: flex; flex-wrap: wrap; gap: var(--sp-3); border: 0; padding: 0; margin: 0; }
.choice label {
  flex: 1 1 0; min-width: 5em; min-height: var(--tap);
  display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-1);
  border: 1px solid transparent; border-radius: var(--r-pill);
  background: var(--c-fill); cursor: pointer; font-weight: var(--fw-semibold);
}
.choice input { position: absolute; opacity: 0; }
.choice input:focus-visible + label { outline: 3px solid var(--c-focus); outline-offset: 2px; }
.choice input:checked + label        { background: var(--c-brand-strong); color: var(--c-on-brand); }
.choice input.is-bad:checked + label { background: var(--c-surface); border-color: var(--c-danger); color: var(--c-danger); }
.choice input.is-ok:checked + label::before  { content: "✓"; }
.choice input.is-bad:checked + label::before { content: "✕"; }

/* ---------- 表格 ---------- */
.table-wrap { background: var(--c-card); border-radius: var(--r-md); overflow: auto; }
.table { width: 100%; border-collapse: collapse; font-size: var(--fs-subhead); }
.table th {
  position: sticky; top: 0; background: var(--c-surface-2);
  text-align: left; font-size: var(--fs-footnote); font-weight: var(--fw-semibold); color: var(--c-text-2);
  padding: var(--sp-3) var(--sp-4); white-space: nowrap;
}
.table td { padding: var(--sp-3) var(--sp-4); border-top: 1px solid var(--c-separator); height: 52px; }
.table .num { text-align: right; font-variant-numeric: tabular-nums; }
.table tbody tr:hover { background: var(--c-surface-2); }
@media (max-width: 599px) {
  /* 手機：表格轉卡片，td 需加 data-label 屬性 */
  .table--stack thead { display: none; }
  .table--stack tr { display: block; padding: var(--sp-3) var(--sp-4); border-top: 1px solid var(--c-separator); }
  .table--stack td { display: flex; justify-content: space-between; gap: var(--sp-4); border: 0; height: auto; padding: var(--sp-1) 0; }
  .table--stack td::before { content: attr(data-label); color: var(--c-text-2); font-size: var(--fs-footnote); }
}

/* ---------- 徽章 ---------- */
.badge {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 10px; border-radius: var(--r-pill);
  font-size: var(--fs-caption); font-weight: var(--fw-semibold); line-height: 1.6;
  background: var(--c-fill); color: var(--c-text);
}
.badge--ok     { background: var(--c-ok-bg);     color: var(--c-ok); }
.badge--danger { background: var(--c-danger-bg); color: var(--c-danger); }
.badge--warn   { background: var(--c-warn-bg);   color: var(--c-warn); }
.badge--info   { background: var(--c-info-bg);   color: var(--c-info); }
.badge--brand  { background: var(--c-brand-soft); color: var(--c-brand-strong); }

/* ---------- 橫幅 / Toast ---------- */
.banner { display: flex; gap: var(--sp-3); align-items: flex-start; padding: var(--sp-4); border-radius: var(--r-md); background: var(--c-info-bg); color: var(--c-info); }
.banner--warn   { background: var(--c-warn-bg);   color: var(--c-warn); }
.banner--danger { background: var(--c-danger-bg); color: var(--c-danger); }
.banner--ok     { background: var(--c-ok-bg);     color: var(--c-ok); }
.toast {
  position: fixed; left: 50%; bottom: calc(var(--sp-5) + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  padding: var(--sp-3) var(--sp-5); border-radius: var(--r-pill);
  background: var(--c-text); color: var(--c-bg); box-shadow: var(--shadow-2);
  font-weight: var(--fw-semibold);
  animation: toast-in var(--dur-2) var(--ease-out);
}
@keyframes toast-in { from { opacity: 0; transform: translate(-50%, 8px); } }

/* ---------- 對話框 / 底部抽屜 ---------- */
dialog.sheet {
  border: 0; padding: 0; width: min(560px, calc(100% - var(--gutter) * 2));
  border-radius: var(--r-lg); background: var(--c-pop); color: var(--c-text);
  box-shadow: var(--shadow-2);
}
dialog.sheet::backdrop { background: var(--c-overlay); }
dialog.sheet[open] { animation: sheet-in var(--dur-3) var(--ease-out); }
.sheet__head { padding: var(--sp-5) var(--sp-5) var(--sp-3); font-size: var(--fs-title-3); font-weight: var(--fw-semibold); }
.sheet__body { padding: 0 var(--sp-5) var(--sp-5); }
.sheet__foot { display: flex; justify-content: flex-end; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--c-separator); }
@media (max-width: 599px) {
  dialog.sheet { width: 100%; max-width: none; margin: auto 0 0; border-radius: var(--r-lg) var(--r-lg) 0 0; padding-bottom: env(safe-area-inset-bottom); }
  .sheet__foot { flex-direction: column-reverse; }
  .sheet__foot .btn { width: 100%; }
}
@keyframes sheet-in { from { opacity: 0; transform: translateY(16px); } }

/* ---------- 黏性底部操作列（填寫頁） ---------- */
.action-bar {
  position: sticky; bottom: 0; z-index: 40;
  display: flex; align-items: center; gap: var(--sp-3);
  padding: var(--sp-3) var(--gutter) calc(var(--sp-3) + env(safe-area-inset-bottom));
  background: var(--c-material);
  -webkit-backdrop-filter: var(--blur); backdrop-filter: var(--blur);
  border-top: 1px solid var(--c-separator);
}
.action-bar__status { flex: 1; font-size: var(--fs-footnote); color: var(--c-text-2); }

/* ---------- 骨架載入 ---------- */
.skeleton { background: var(--c-fill); border-radius: var(--r-sm); min-height: 1em; animation: pulse 1.4s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .5; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }
```

### 11.5 範例 HTML

```html
<header class="nav">
  <a class="nav__brand" href="/"><img src="logo.png" alt="" width="28" height="28">例行表單</a>
  <nav aria-label="主要">
    <a class="nav__link" href="#todo" aria-current="page">待辦</a>
    <a class="nav__link" href="#records">紀錄</a>
    <a class="nav__link" href="#review">審核</a>
  </nav>
</header>

<main class="container">
  <h1>今日待辦</h1>
  <div class="segmented" role="tablist">
    <button role="tab" aria-selected="true">今天</button>
    <button role="tab" aria-selected="false">本週</button>
    <button role="tab" aria-selected="false">逾期</button>
  </div>

  <p class="list-group-title">每日</p>
  <ul class="list">
    <li><a class="list__row" href="#">
      <span class="list__main">冰箱溫度紀錄表<span class="list__sub">廚房 · 14:00 前</span></span>
      <span class="badge badge--warn">！ 待填寫</span>
    </a></li>
    <li><a class="list__row" href="#">
      <span class="list__main">環境清潔檢查表<span class="list__sub">一樓 · 已於 09:12 送出</span></span>
      <span class="badge badge--ok">✓ 已完成</span>
    </a></li>
  </ul>

  <div class="field">
    <label class="field__label" for="temp">冷藏溫度<span class="field__req" aria-hidden="true">*</span><span class="sr-only">必填</span></label>
    <div class="input-unit"><input class="input t-num" id="temp" inputmode="decimal"><span>℃</span></div>
    <span class="field__hint">正常範圍 0–7 ℃</span>
  </div>

  <fieldset class="choice">
    <legend class="field__label">地面是否乾燥無積水</legend>
    <input type="radio" name="q1" id="q1a" class="is-ok"><label for="q1a">符合</label>
    <input type="radio" name="q1" id="q1b" class="is-bad"><label for="q1b">不符合</label>
    <input type="radio" name="q1" id="q1c"><label for="q1c">不適用</label>
  </fieldset>
</main>

<div class="action-bar">
  <span class="action-bar__status">必填 12 / 18 · 已自動暫存 14:32</span>
  <button class="btn btn--gray">暫存</button>
  <button class="btn btn--primary">送出審核</button>
</div>
```

---

## 12. 與本專案現有樣式的對照

網站實際的變數在 `web/src/styles/tokens.css`（`apps-script/Index.html` 從 3.0.0 版起只負責轉址）。顏色以該檔為準，改色時兩邊一起改：

| 網站變數 | 本規範代號 | 備註 |
| --- | --- | --- |
| `--bg`（`--nav`、`--bar` 同色） | `--c-bg` | 相同色值 |
| `--card` | `--c-card` | 相同 |
| `--surface` | `--c-surface` | 相同 |
| `--soft` | `--c-surface-2` | 相同 |
| `--pop` | `--c-pop` | 相同 |
| `--segsel` | `--c-seg` | 相同 |
| `--fill` / `--fill2` | `--c-fill` / `--c-fill-2` | 相同 |
| `--ink` | `--c-text` | 相同 |
| `--mute` | `--c-text-2` | 相同 |
| `--line` / `--border` | `--c-separator` / `--c-border` | 相同 |
| `--accent`（`--rose` 同色） | `--c-brand-strong`、`--c-brand` | 相同 |
| `--onaccent` | `--c-on-brand` | 相同 |
| `--lime` | `--c-brand-soft` | 相同 |
| `--sun` | `--c-sun` | 相同 |
| `--coral` / `--coralbg` | `--c-danger` / `--c-danger-bg` | 相同 |
| `--ok`、`--warn`、`--info`（與各自的 `bg`） | `--c-ok`、`--c-warn`、`--c-info`（與各自的 `-bg`） | 相同 |
| `--focus` | `--c-focus` | 主色 45%；網站深色模式為 50% |

---

## 參考資料

- Apple Human Interface Guidelines：[Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)、[Typography](https://developer.apple.com/design/human-interface-guidelines/typography)、[Color](https://developer.apple.com/design/human-interface-guidelines/color)、[Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode)、[Layout](https://developer.apple.com/design/human-interface-guidelines/layout)、[Materials](https://developer.apple.com/design/human-interface-guidelines/materials)、[Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) 對比與操作目標規範
- 本專案顏色：`web/src/styles/tokens.css`、雙福寶長照社團法人色彩識別系統計劃

> 本文件為設計原則的整理與自行訂定的設計代號，與 Apple Inc. 無關；Apple、SF Pro、SF Symbols 為 Apple Inc. 之商標。
