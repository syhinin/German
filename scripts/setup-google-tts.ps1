# Secure setup script for Google Cloud Text-to-Speech (Chirp 3: HD)
$ErrorActionPreference = "Stop"

Write-Host "=== DeutschSprint: налаштування Google Cloud TTS (Chirp 3: HD) ===" -ForegroundColor Cyan
Write-Host "1. У Google Cloud Console увімкни 'Cloud Text-to-Speech API'."
Write-Host "2. Створи API-ключ, обмежений ВИКЛЮЧНО на Cloud Text-to-Speech API."
Write-Host "3. Налаштуй Billing Budget Alert на `$1.00 та Quotas (30-60 RPM)."
Write-Host ""

$secureKey = Read-Host "Встав GOOGLE_TTS_API_KEY (приховано)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
    $apiKey = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if ([string]::IsNullOrWhiteSpace($apiKey)) {
    throw "Ключ порожній."
}

Write-Host "Перевіряю ключ тестовим запитом (5 символів)..." -ForegroundColor Yellow
$body = @{
    input = @{ text = "Hallo" }
    voice = @{ languageCode = "de-DE"; name = "de-DE-Chirp3-HD-Aoede" }
    audioConfig = @{ audioEncoding = "MP3"; speakingRate = 0.95 }
} | ConvertTo-Json -Depth 4

try {
    $resp = Invoke-RestMethod -Method Post `
        -Uri "https://eu-texttospeech.googleapis.com/v1/text:synthesize" `
        -Headers @{ "X-Goog-Api-Key" = $apiKey; "Content-Type" = "application/json; charset=utf-8" } `
        -Body $body
    if (-not $resp.audioContent) {
        throw "Відповідь Google API не містить audioContent."
    }
    Write-Host "Успішно! Google Chirp 3 HD повернув MP3-аудіо." -ForegroundColor Green
} catch {
    Write-Host "Помилка перевірки ключа Google TTS: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Write-Host "Зберігаю секрет GOOGLE_TTS_API_KEY у Cloudflare Workers (без переносу рядка)..." -ForegroundColor Yellow
$env:_DS_SECRET_NAME = "GOOGLE_TTS_API_KEY"
$env:_DS_SECRET_VAL = $apiKey
try {
    node -e "const { spawnSync } = require('child_process'); const r = spawnSync('npx.cmd', ['wrangler', 'secret', 'put', process.env._DS_SECRET_NAME], { input: process.env._DS_SECRET_VAL, stdio: ['pipe', 'inherit', 'inherit'], shell: true }); process.exit(r.status ?? 1);"
    if ($LASTEXITCODE -ne 0) {
        throw "Не вдалося записати секрет у Cloudflare Workers."
    }
} finally {
    Remove-Item Env:_DS_SECRET_NAME -ErrorAction SilentlyContinue
    Remove-Item Env:_DS_SECRET_VAL -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "Готово! Google Cloud Chirp 3 HD підключено з лімітом 900 000 симв./місяць (10% запас до 1M безкоштовних)." -ForegroundColor Green
