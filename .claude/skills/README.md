# 專案用 Claude skills

這個資料夾裡的 skill 會在 Claude Code 開這個程式庫時自動載入，用來改善網站畫面與程式邏輯。
都是從 GitHub 原樣複製（未修改），授權檔放在各自資料夾裡。

| Skill | 用途 | 來源 | 授權 |
|---|---|---|---|
| frontend-design | 有設計感、不像樣板的畫面 | anthropics/skills | Apache-2.0 |
| webapp-testing | 用 Playwright 開網頁、點按、截圖檢查 | anthropics/skills | Apache-2.0 |
| ui-ux-pro-max | 配色、字體、版面、無障礙規則與搜尋工具（`scripts/search.py`，免安裝套件） | nextlevelbuilder/ui-ux-pro-max-skill | MIT |
| systematic-debugging | 先找出根本原因再修 bug | obra/superpowers | MIT |
| test-driven-development | 先寫測試再改程式 | obra/superpowers | MIT |
| verification-before-completion | 宣告完成前先實際跑過驗證 | obra/superpowers | MIT |

注意：網站既有的品牌色彩與「Resident Services System」風格優先，skill 的建議只在不衝突時採用。
