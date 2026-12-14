#!/usr/bin/env bash
# 部署到 Google Apps Script：推送程式，並更新同一個網頁部署（網址不變）。
# 第一次：先 `clasp login`，再執行 `scripts/deploy.sh init <試算表ID>` 建立綁定在試算表上的 Apps Script 專案。
set -euo pipefail
cd "$(dirname "$0")/../apps-script"
if [ "${1:-}" = "init" ]; then
  [ -f .clasp.json ] && { echo ".clasp.json 已存在"; exit 1; }
  clasp create --type sheets --title "例行表單系統" --parentId "$2" --rootDir .
  git checkout -- appsscript.json 2>/dev/null || true   # clasp create 會覆蓋 manifest
  exit 0
fi
node ../scripts/build-pages.js   # GitHub Pages 版畫面跟著更新（記得 commit docs/index.html）
clasp push --force
DEP_FILE=../scripts/.deployment-id
if [ -s "$DEP_FILE" ]; then
  clasp update-deployment "$(cat "$DEP_FILE")" -d "例行表單系統 $(date +%F\ %H:%M)"
else
  out=$(clasp create-deployment -d "例行表單系統 $(date +%F\ %H:%M)")
  echo "$out"
  echo "$out" | grep -oE 'AKfy[A-Za-z0-9_-]+' | head -1 > "$DEP_FILE"
fi
echo "網址：https://script.google.com/macros/s/$(cat "$DEP_FILE")/exec"
