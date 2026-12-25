# 一鍵更新 Apps Script（Windows）：把 apps-script 資料夾推上去，並更新同一個網頁部署（網址不變）。
# 需要先安裝 Node.js 與 clasp（npm i -g @google/clasp），並執行過一次 clasp login。
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Push-Location (Join-Path $Root 'apps-script')
try {
  node (Join-Path $Root 'scripts\build-pages.js')
  if ($LASTEXITCODE -ne 0) { throw '建置失敗，還沒有推上去' }
  clasp push --force
  if ($LASTEXITCODE -ne 0) { throw 'clasp push 失敗' }
  $DepFile = Join-Path $Root 'scripts\.deployment-id'
  $Desc = "例行表單系統 $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
  $Id = if (Test-Path $DepFile) { "$(Get-Content $DepFile -Raw)".Trim() }
  if ($Id) {
    clasp update-deployment $Id -d $Desc
    if ($LASTEXITCODE -ne 0) { throw '程式推上去了，但是網頁部署沒有更新，網址還在用舊的程式' }
  } else {
    $out = clasp create-deployment -d $Desc | Out-String
    Write-Host $out
    if ($LASTEXITCODE -ne 0 -or $out -notmatch '(AKfy[\w-]+)') { throw '程式推上去了，但是沒有建立網頁部署' }
    $Id = $Matches[1]
    Set-Content $DepFile $Id
  }
  Write-Host "`n完成。網址：https://script.google.com/macros/s/$Id/exec" -ForegroundColor Green
} finally { Pop-Location }
