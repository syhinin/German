# Interactive local setup for Telegram Bot + Mini App on Cloudflare Workers.
# Run this script locally in PowerShell so your bot token never enters chat logs.

$ErrorActionPreference = "Stop"
$AppPublicUrl = "https://deutsch-sprint.hnypjgdb8b.workers.dev"

Write-Host "=== DeutschSprint: налаштування Telegram Bot + Mini App ===" -ForegroundColor Cyan
Write-Host "1. Створи бота через @BotFather (/newbot) та скопіюй токен."
Write-Host "2. Дізнайся свій числовий Telegram User ID (наприклад, через @userinfobot)."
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

$allowedUserId = (Read-Host "Встав свій числовий ALLOWED_TELEGRAM_USER_ID").Trim()
if ($allowedUserId -notmatch '^\d+$') {
    throw "ALLOWED_TELEGRAM_USER_ID має містити лише цифри."
}

# Generate cryptographically strong 32-hex webhook secret
$bytes = New-Object byte[] 16
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$webhookSecret = ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLower()

Write-Host ""
Write-Host "Зберігаю секрети у Cloudflare Workers..." -ForegroundColor Yellow

$botToken | npx wrangler secret put TELEGRAM_BOT_TOKEN
if ($LASTEXITCODE -ne 0) { throw "Не вдалося зберегти TELEGRAM_BOT_TOKEN" }

$allowedUserId | npx wrangler secret put ALLOWED_TELEGRAM_USER_ID
if ($LASTEXITCODE -ne 0) { throw "Не вдалося зберегти ALLOWED_TELEGRAM_USER_ID" }

$webhookSecret | npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
if ($LASTEXITCODE -ne 0) { throw "Не вдалося зберегти TELEGRAM_WEBHOOK_SECRET" }

$AppPublicUrl | npx wrangler secret put APP_PUBLIC_URL
if ($LASTEXITCODE -ne 0) { throw "Не вдалося зберегти APP_PUBLIC_URL" }

Write-Host "Реєструю webhook у Telegram..." -ForegroundColor Yellow
$webhookUrl = "$AppPublicUrl/webhook/telegram"
$resp = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$botToken/setWebhook" -ContentType "application/json" -Body (@{
    url = $webhookUrl
    secret_token = $webhookSecret
} | ConvertTo-Json)

if (-not $resp.ok) {
    throw "Помилка реєстрації webhook: $($resp | ConvertTo-Json -Compress)"
}

Write-Host ""
Write-Host "Готово! Telegram Bot підключено." -ForegroundColor Green
Write-Host "Напиши /start своєму боту — він прив'яже chat_id і надішле кнопку Mini App."
