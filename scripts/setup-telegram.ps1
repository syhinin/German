# Interactive local setup for Telegram Bot + Mini App on Cloudflare Workers.
# Run this script locally in PowerShell so your bot token never enters chat logs.

$ErrorActionPreference = "Stop"
$AppPublicUrl = "https://deutsch-sprint.hnypjgdb8b.workers.dev"

function Set-WranglerSecret {
    param([string]$Name, [string]$Value)
    $env:_DS_SECRET_NAME = $Name
    $env:_DS_SECRET_VAL = $Value
    try {
        node -e "const { spawnSync } = require('child_process'); const r = spawnSync('npx.cmd', ['wrangler', 'secret', 'put', process.env._DS_SECRET_NAME], { input: process.env._DS_SECRET_VAL, stdio: ['pipe', 'inherit', 'inherit'], shell: true }); process.exit(r.status || 0);"
        if ($LASTEXITCODE -ne 0) { throw "Не вдалося зберегти $Name" }
    } finally {
        Remove-Item Env:_DS_SECRET_NAME -ErrorAction SilentlyContinue
        Remove-Item Env:_DS_SECRET_VAL -ErrorAction SilentlyContinue
    }
}

Write-Host "=== DeutschSprint: налаштування Telegram Bot + Mini App ===" -ForegroundColor Cyan
Write-Host "Встав токен від @BotFather — скрипт сам знайде твій Telegram User ID за повідомленням, яке ти вже надіслав боту."
Write-Host ""

$secureToken = Read-Host "Встав TELEGRAM_BOT_TOKEN (приховано)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
    $botToken = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if ([string]::IsNullOrWhiteSpace($botToken)) {
    throw "TELEGRAM_BOT_TOKEN не може бути порожнім."
}

# Auto-detect ALLOWED_TELEGRAM_USER_ID from getUpdates
$detectedId = ""
$detectedLabel = ""
try {
    $updates = Invoke-RestMethod -Method Get -Uri "https://api.telegram.org/bot$botToken/getUpdates"
    if ($updates.ok -and $updates.result.Count -gt 0) {
        $msgUpdates = @($updates.result | Where-Object { $_.message -and $_.message.from -and $_.message.from.id })
        if ($msgUpdates.Count -gt 0) {
            $latest = $msgUpdates[-1].message.from
            $detectedId = [string]$latest.id
            $detectedLabel = (@($latest.first_name, $latest.username) | Where-Object { $_ }) -join " / @"
        }
    }
} catch {
    Write-Host "Не вдалося автоматично отримати getUpdates (якщо webhook уже стоїть або токен невірний)." -ForegroundColor Yellow
}

if ($detectedId) {
    Write-Host ""
    Write-Host "Знайдено твій Telegram User ID: $detectedId ($detectedLabel)" -ForegroundColor Green
    $override = (Read-Host "Натисни Enter, щоб підтвердити, або введи інший ID").Trim()
    $allowedUserId = if ($override) { $override } else { $detectedId }
} else {
    Write-Host ""
    Write-Host "Повідомлень боту ще не знайдено. Напиши будь-що своєму боту або введи ID вручну:" -ForegroundColor Yellow
    $allowedUserId = (Read-Host "Встав свій числовий ALLOWED_TELEGRAM_USER_ID").Trim()
}

if ($allowedUserId -notmatch '^\d+$') {
    throw "ALLOWED_TELEGRAM_USER_ID має містити лише цифри."
}

# Generate cryptographically strong 32-hex webhook secret
$bytes = New-Object byte[] 16
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$webhookSecret = ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLower()

Write-Host ""
Write-Host "Зберігаю секрети у Cloudflare Workers..." -ForegroundColor Yellow

Set-WranglerSecret -Name "TELEGRAM_BOT_TOKEN" -Value $botToken
Set-WranglerSecret -Name "ALLOWED_TELEGRAM_USER_ID" -Value $allowedUserId
Set-WranglerSecret -Name "TELEGRAM_WEBHOOK_SECRET" -Value $webhookSecret
Set-WranglerSecret -Name "APP_PUBLIC_URL" -Value $AppPublicUrl

Write-Host "Реєструю webhook у Telegram..." -ForegroundColor Yellow
$webhookUrl = "$AppPublicUrl/webhook/telegram"
$resp = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$botToken/setWebhook" -ContentType "application/json" -Body (@{
    url = $webhookUrl
    secret_token = $webhookSecret
} | ConvertTo-Json)

if (-not $resp.ok) {
    throw "Помилка реєстрації webhook: $($resp | ConvertTo-Json -Compress)"
}

Write-Host "Налаштовую кнопку меню Mini App..." -ForegroundColor Yellow
try {
    Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$botToken/setChatMenuButton" -ContentType "application/json" -Body (@{
        menu_button = @{
            type = "web_app"
            text = "DeutschSprint"
            web_app = @{ url = $AppPublicUrl }
        }
    } | ConvertTo-Json -Depth 4) | Out-Null
} catch {
    Write-Host "Попередження: не вдалося оновити кнопку меню, але webhook уже працює." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Готово! Telegram Bot + Mini App підключено." -ForegroundColor Green
Write-Host "Тепер напиши /start своєму боту @DeLern_bot — він прив'яже chat_id і надішле кнопку запуску!"
