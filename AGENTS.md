# 給 AI 的規則

改這個專案的程式前先看這一頁。Claude、Codex、Gemini 都適用。

1. **程式只用 TypeScript**（`.ts`、`.tsx`）。完整規定和例外在 [TECH-STACK.md](TECH-STACK.md)。不要新增 `.js`、`.gs`、`.py`、`.sh`、`.ps1`，也不要自己換框架或加服務。
2. 提交前執行 `npm run typecheck` 和 `npm test`。改了 `web/` 還要執行 `npm run pages`，把 `docs/` 一起提交。
3. 不要手改電腦產生的檔案：`docs/`、`apps-script/dist/`、`worker/src/gas.js`。
4. 這是公開的程式庫，不能放金鑰、真的人名、Email 或住民資料。見 [SECURITY.md](SECURITY.md)。
5. 合併到 `claude/project-thread-vvwvgy` 就會上線，要先得到網站負責人同意，而且 GitHub 的 `test` 檢查要通過。

| 要改什麼 | 先看 |
| --- | --- |
| 前後端怎麼溝通、權限、錯誤碼 | [API.md](API.md) |
| 畫面、顏色、按鍵 | [DESIGN.md](DESIGN.md) |
| 版本號怎麼加 | [VERSIONING.md](VERSIONING.md) |
| 怎麼安裝、測試、部署 | [README.md](README.md) |
