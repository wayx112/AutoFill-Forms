# 一鍵更新的 Windows 入口。要做的事都在 deploy.ts，這裡只負責叫它。
$ErrorActionPreference = 'Stop'
$Node = if (Get-Command node -ErrorAction SilentlyContinue) { "$(node --version)".TrimStart('v') } else { '0.0' }
if ([version]$Node -lt [version]'22.18') { throw "需要 Node.js 22.18 以上（這台是 $Node）。請到 https://nodejs.org 安裝新版，再執行一次。" }
node --disable-warning=ExperimentalWarning (Join-Path $PSScriptRoot 'deploy.ts') @args
if ($LASTEXITCODE -ne 0) { throw '沒有完成，原因寫在上面。' }
