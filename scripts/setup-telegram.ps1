# Interactive local setup for Telegram Bot + Mini App on Cloudflare Workers.
# Run this script locally in PowerShell so your bot token never enters chat logs.

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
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

function Find-TelegramUser {
    param([string]$Token)
    $updates = Invoke-RestMethod -Method Get -Uri "https://api.telegram.org/bot$Token/getUpdates"
    if (-not $updates.ok -or $updates.result.Count -eq 0) {
        return $null
    }
    foreach ($u in ($updates.result | Sort-Object -Property update_id -Descending)) {
        if ($u.message -and $u.message.from -and $u.message.from.id) {
            return $u.message.from
        }
        if ($u.my_chat_member -and $u.my_chat_member.from -and $u.my_chat_member.from.id) {
            return $u.my_chat_member.from
        }
    }
    return $null
}

Write-Host "=== DeutschSprint: налаштування Telegram Bot + Mini App ===" -ForegroundColor Cyan
Write-Host ""

$secureToken = Read-Host "Встав TELEGRAM_BOT_TOKEN від @BotFather (приховано)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
    $botToken = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if ([string]::IsNullOrWhiteSpace($botToken)) {
    throw "TELEGRAM_BOT_TOKEN не може бути порожнім."
}

# 1. Verify token via getMe
try {
    $me = Invoke-RestMethod -Method Get -Uri "https://api.telegram.org/bot$botToken/getMe"
    if (-not $me.ok) { throw "Token rejected by Telegram" }
    $botUsername = $me.result.username
    Write-Host "Бот за токеном: @$botUsername" -ForegroundColor Green
} catch {
    throw "Токен невалідний або немає доступу до api.telegram.org. Перевір токен від @BotFather."
}

# 2. Clear any stale webhook without dropping pending updates
try {
    Invoke-RestMethod -Method Get -Uri "https://api.telegram.org/bot$botToken/deleteWebhook?drop_pending_updates=false" | Out-Null
} catch {
    # ignore
}

# 3. Check existing updates or poll for up to 90 seconds
$foundUser = $null
try {
    $foundUser = Find-TelegramUser -Token $botToken
} catch {
    Write-Host "Помилка getUpdates: $($_.Exception.Message)" -ForegroundColor Yellow
}

if (-not $foundUser) {
    Write-Host ""
    Write-Host "Відкрий @$botUsername У TELEGRAM (не тут у терміналі!) і надішли йому будь-яке слово, наприклад 'hi'." -ForegroundColor Yellow
    Write-Host "Чекаю повідомлення (до 90 секунд)..." -ForegroundColor Cyan

    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 2
        try {
            $foundUser = Find-TelegramUser -Token $botToken
            if ($foundUser) { break }
        } catch {
            # keep retrying briefly
        }
    }
}

if ($foundUser) {
    $detectedId = [string]$foundUser.id
    $labelParts = @($foundUser.first_name)
    if ($foundUser.username) { $labelParts += "@$($foundUser.username)" }
    $detectedLabel = $labelParts -join " "

    Write-Host ""
    Write-Host "Знайдено твій Telegram User ID: $detectedId ($detectedLabel)" -ForegroundColor Green
    $override = (Read-Host "Натисни Enter, щоб підтвердити, або введи інший числовий ID").Trim()
    $allowedUserId = if ($override) { $override } else { $detectedId }
} else {
    Write-Host ""
    Write-Host "За 90 секунд повідомлення не надійшло." -ForegroundColor Yellow
    $allowedUserId = (Read-Host "Введи свій числовий ALLOWED_TELEGRAM_USER_ID (дізнатися через @userinfobot)").Trim()
}

if ($allowedUserId -notmatch '^\d+$') {
    throw "ALLOWED_TELEGRAM_USER_ID має містити лише цифри."
}

# 4. Generate cryptographically strong 32-hex webhook secret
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
Write-Host "Готово! Telegram Bot @$botUsername + Mini App підключено." -ForegroundColor Green
Write-Host "Тепер напиши /start у @$botUsername — він прив'яже chat_id і надішле кнопку запуску!"
