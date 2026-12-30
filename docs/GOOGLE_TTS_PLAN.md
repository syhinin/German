# План реалізації Google Cloud TTS (Chirp 3: HD) для DeutschSprint

> **Головна умова:** \$0/місяць. Повний трьохрівневий захист від виходу за межі безкоштовного пакету **1 000 000 символів/місяць**. У разі наближення або досягнення ліміту — автоматична зупинка викликів Google API, повідомлення власнику і користувачеві та безпечний перехід на резервний Browser TTS.

---

## 1. Мета та архітектура

- **Чому Google Cloud Text-to-Speech (Chirp 3: HD Voices):**
  - Природність голосу рівня живого диктора/подкастера (генеративна інтонація, дихання, правильні німецькі композити й умляути).
  - Безкоштовний постійний ліміт: **1 000 000 символів/місяць** (оновлюється щомісяця; після 1M — \$30/1M).
  - Простий REST-запит із Worker без важких SDK:
    - Endpoint (EU, нижча затримка для Європи): `POST https://eu-texttospeech.googleapis.com/v1/text:synthesize`
    - Авторизація: заголовок `X-Goog-Api-Key: <GOOGLE_TTS_API_KEY>`
    - Формат аудіо: `audioEncoding: "MP3"` (ідеально для браузера, Safari/iOS, Telegram Mini App та `sendAudio` для подкастів у Telegram).
  - Підтримується родина голосів `de-DE-Chirp3-HD-*`.
- **Реалістичний бюджет для 3 користувачів (30 хв/день):**
  - Без кешу: ~150 000 – 300 000 симв./місяць (15–30% фрі-тіру).
  - Зі спільним D1-кешем: **~40 000 – 100 000 симв./місяць** (4–10% фрі-тіру).

---

## 2. Крок 1: Налаштування Google Cloud Console (захист від списань)

Виконується один раз вручну перед тестуванням:

1. **Увімкнення API:**
   - Google Cloud Console → *APIs & Services* → *Library* → знайти **Cloud Text-to-Speech API** → *Enable*.
2. **Створення обмеженого API-ключа:**
   - *APIs & Services* → *Credentials* → *Create Credentials* → *API key*.
   - Обов’язково обмежити ключ (**API restrictions** → *Restrict key* → обрати **виключно Cloud Text-to-Speech API**), щоб навіть у разі витоку ключ не міг викликати інші платні сервіси.
3. **Налаштування квот (Google Cloud Quotas):**
   - *IAM & Admin* → *Quotas & System Limits* → фільтр `Text-to-Speech`.
   - Виставити помірні обмеження (наприклад, на кількість запитів за хвилину `Requests per minute` — ~30–60 RPM), щоб жоден баг чи цикл не міг з’їсти місячний ліміт за секунди.
4. **Бюджетний алерт (Billing Budget Alert):**
   - *Billing* → *Budgets & alerts* → *Create budget*.
   - Встановити бюджет **\$1.00 / місяць** для вибраного проєкту.
   - Пороги сповіщень на email: **50%, 90%, 100%**.
   *(Примітка: Budget Alert у Google Cloud сам по собі не блокує API — саме тому ми додаємо власний **жорсткий стоп-кран у D1** на рівні 900 000 символів нижче.)*
5. **Збереження секрету в Cloudflare Workers (без `\r\n` у кінці!):**
   - Локально для тесту: додати у `.dev.vars` рядок `GOOGLE_TTS_API_KEY=...` (файл у `.gitignore`).
   - Для продакшну (PowerShell-безпечний спосіб без зайвого переносу рядка):
     ```powershell
     $key = Read-Host "Встав GOOGLE_TTS_API_KEY"
     node -e "const { spawnSync } = require('child_process'); spawnSync('npx.cmd', ['wrangler', 'secret', 'put', 'GOOGLE_TTS_API_KEY'], { input: process.argv[1], stdio: ['pipe', 'inherit', 'inherit'] });" $key
     ```

---

## 3. Крок 2: Трьохрівневий захист ліміту (Zero-Cost Guarantee)

```text
Запит озвучення (text, voice, rate)
        │
        ▼
[Рівень 2] Перевірка спільного кешу tts_cache (SHA-256)
        ├── Є в кеші? ──► Повертаємо MP3 миттєво (0 символів витрачено!)
        └── Немає
        │
        ▼
[Рівень 1] Атомарна перевірка tts_monthly_usage ('YYYY-MM')
        ├── used_chars + text.length > 900_000?
        │       ├── ТАК ──► НЕ викликаємо Google API!
        │       │           • Надсилаємо 1× Telegram-алерт власнику
        │       │           • Повертаємо { mode: "limit_reached", messageUk, usedChars, limitChars }
        │       │           • Фронтенд показує банер і вмикає резервний Browser TTS
        │       └── НІ ───► Резервуємо символи в D1 (атомарно)
        │                   • Якщо перетнули 80% (720_000) — 1× Telegram-попередження власнику
        │                   • Викликаємо Google Cloud Chirp 3 HD
        │                   • При помилці Google API — відкочуємо зарезервовані символи
        │                   • Зберігаємо MP3 у спільний tts_cache
        │                   • Повертаємо аудіо з заголовком X-TTS-Mode: google-live
        │
[Рівень 3] Google Cloud Quotas (RPM limit) + Billing Alert ($1/міс)
```

### Ключові параметри безпеки
- **Офіційний безкоштовний ліміт Google:** `1 000 000` символів/місяць.
- **Жорсткий ліміт застосунку (`GOOGLE_TTS_MONTHLY_LIMIT`):** **`900 000` символів/місяць** (буфер безпеки **100 000 символів**, або 10%, на випадок розбіжностей у підрахунку пробілів/переносів/тестових запитів).
- **Спільний кеш між усіма 3 братами:** якщо одна людина озвучила картку FSRS чи уривок «Слухання», інші двоє отримують її з D1 за `0` символів навіть після досягнення ліміту.
- **Розрахунок символів:** рахуємо точну кількість логічних символів (`Array.from(text).length`) — як це робить Google для UTF-8.
- **Очищення кешу:** м’який ліміт розміру `tts_cache` у D1 — **60 МБ** (із запасом усередині 500 МБ безкоштовної БД D1, окремо від `audio_blobs`). При перевищенні видаляються найдавніше використані записи (`ORDER BY last_used_at ASC`).

---

## 4. Крок 3: Схема міграції БД (`migrations/0006_google_tts.sql`)

```sql
-- DeutschSprint: Google Cloud TTS (Chirp 3: HD) usage guard & shared cache

CREATE TABLE IF NOT EXISTS tts_monthly_usage (
  month_key TEXT PRIMARY KEY,          -- формат 'YYYY-MM' (UTC)
  chars_used INTEGER NOT NULL DEFAULT 0,
  chars_limit INTEGER NOT NULL DEFAULT 900000,
  warned_80 INTEGER NOT NULL DEFAULT 0,
  warned_100 INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tts_cache (
  cache_key TEXT PRIMARY KEY,          -- sha256(provider:voice:rate:normalizedText)
  provider TEXT NOT NULL DEFAULT 'google',
  voice_name TEXT NOT NULL,
  speaking_rate REAL NOT NULL,
  char_count INTEGER NOT NULL,
  byte_size INTEGER NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'audio/mpeg',
  data BLOB NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tts_cache_lru
  ON tts_cache (last_used_at ASC);
```

---

## 5. Крок 4: Зміни в бекенді (`src/worker/`)

1. **`src/worker/types.ts`:**
   - Додати `GOOGLE_TTS_API_KEY?: string;` в `OptionalSecrets`.
2. **`src/worker/lib/tts-google.ts` (новий компактний модуль):**
   - `getMonthKeyUtc(date?: Date): string` → `'YYYY-MM'`.
   - `getTtsUsage(db: D1Database): Promise<TtsUsagePayload>` → `{ month, usedChars, limitChars, pct, limitReached }`.
   - `reserveTtsChars(db, textLength, limit)`:
     - Створює рядок для поточного місяця через `INSERT OR IGNORE`.
     - Виконує атомарний `UPDATE ... SET chars_used = chars_used + ?, updated_at = ? WHERE month_key = ? AND chars_used + ? <= ?`.
     - Якщо `meta.changes === 0` → ліміт вичерпано (`{ allowed: false, usage }`).
   - `refundTtsChars(db, textLength)` — повертає символи, якщо HTTP-виклик до Google завершився помилкою.
   - `getCachedTtsAudio(db, cacheKey)` — читає BLOB із `tts_cache` і оновлює `last_used_at`.
   - `putCachedTtsAudio(db, entry)` — перевіряє бюджет **60 МБ**, за потреби чистить старі записи за LRU, вставляє новий MP3.
   - `synthesizeGoogleChirp3(env, text, voiceName, rate)`:
     - Виконує `POST https://eu-texttospeech.googleapis.com/v1/text:synthesize`.
     - Передає `{ input: { text }, voice: { languageCode: "de-DE", name: voiceName }, audioConfig: { audioEncoding: "MP3", speakingRate: rate } }`.
     - Декодує `audioContent` (base64 → `Uint8Array`).
3. **`src/worker/lib/ai.ts`:**
   - Оновити `synthesizeSpeech(...)` з новим ланцюжком пріоритетів:
     1. **Спільний кеш D1 (`tts_cache`)** → повертає MP3 (`cached: true`).
     2. **Google Cloud Chirp 3: HD** (якщо задано `GOOGLE_TTS_API_KEY`):
        - якщо ліміт `900 000` вичерпано → відправляє 1× сповіщення власнику у Telegram (якщо `warned_100 = 0`) і повертає `{ mode: "limit_reached", messageUk: "Місячний безкоштовний ліміт Google TTS вичерпано (900 000 симв.). До 1-го числа працює резервне озвучення браузера.", usage }`;
        - якщо перетнуто 80% (`720 000`) → відправляє 1× попередження власнику у Telegram (`warned_80 = 1`);
        - при успіху — кешує MP3 і повертає `audio/mpeg` (`X-TTS-Mode: google-live`).
     3. **Azure TTS** (опціонально, якщо задано `AZURE_SPEECH_KEY`).
     4. **Browser TTS fallback** (`{ mode: "browser" }`).
4. **`src/worker/routes/voice.ts`:**
   - Додати `GET /api/voice/usage` (повертає поточну статистику використання ліміту для UI).
   - Розширити валідацію `voice` у `POST /api/voice/tts`, щоб приймати нові голоси `de-DE-Chirp3-HD-*`.
   - При `mode === "limit_reached"` повертати `200 JSON` (не 500!) з чітким повідомленням і `usage`.
5. **`src/worker/index.ts`:**
   - У `GET /api/health` додати `googleTtsConfigured: Boolean(c.env.GOOGLE_TTS_API_KEY)` та `ttsUsage` (агрегований лічильник без персональних даних).
6. **`src/worker/routes/podcasts.ts`:**
   - Автоматично підхопить Google Chirp 3 HD через `synthesizeSpeech(...)` — щоденні подкасти `i+1` почнуть генеруватися як студійні `.mp3` і надсилатися прямо в Telegram через `sendAudio`!

---

## 6. Крок 5: Зміни на фронтенді (`src/shared/types.ts`, `src/client/`)

1. **`src/shared/types.ts`:**
   - Розширити `TtsVoice` та `TTS_VOICES` добіркою найкращих німецьких голосів **Chirp 3: HD**:
     - `de-DE-Chirp3-HD-Aoede` — Жіночий, природний (рекомендовано)
     - `de-DE-Chirp3-HD-Despina` — Жіночий, м’який / дикторський
     - `de-DE-Chirp3-HD-Charon` — Чоловічий, спокійний / подкаст
     - `de-DE-Chirp3-HD-Fenrir` — Чоловічий, виразний / живий
     *(Зберегти сумісність зі старими `de-DE-KatjaNeural` / `de-AT-IngridNeural` / `de-CH-LeniNeural`, автоматично маплячи їх на Chirp 3 HD при відсутності Azure.)*
   - Додати `googleTtsConfigured: boolean` і `ttsUsage?: TtsUsagePayload` до `HealthPayload`.
2. **`src/client/lib/audio.ts`:**
   - Обробляти відповідь `{ mode: "limit_reached", messageUk }`:
     - показувати зрозуміле одноразове повідомлення користувачеві (`onTtsNotice` колбек / toast),
     - автоматично переходити на резервний Browser TTS.
   - Покращити вибір голосу у **Browser TTS** (резервний режим): пріоритетно шукати німецькі голоси, які містять `Natural`, `Online`, `Google Deutsch`, `Enhanced`, `Premium`, `Anna`, `Helena`, замість першого роботизованого системного.
3. **`src/client/views/StudioView.tsx`:**
   - У секції **«Статус бекенду»** додати плашку **Google Chirp 3 HD**:
     - зелена, коли підключено і є вільний ліміт;
     - жовта, коли не налаштовано (`Browser TTS`);
     - червона/помаранчева, коли **ліміт вичерпано** (`Ліміт вичерпано — до 1-го числа Browser TTS`).
   - Додати компактний індикатор використання безкоштовного ліміту:
     - `Використано: 42 150 / 900 000 симв. (4.7%)` + прогрес-бар + пояснення *«Спільний кеш економить ~70–85% квоти; при досягненні 900 000 симв. Google API автоматично вимикається.»*

---

## 7. Крок 6: Чекліст тестування на завтра

1. **Google Cloud Console:**
   - [ ] Увімкнено *Cloud Text-to-Speech API*.
   - [ ] Створено API-ключ із обмеженням лише на *Cloud Text-to-Speech API*.
   - [ ] Налаштовано Quota limit (30–60 RPM) та Billing Alert на **\$1.00**.
2. **Автотести (`tests/core.test.ts`):**
   - [ ] Перевірка підрахунку символів (разом із `ä, ö, ü, ß`, емодзі та пунктуацією).
   - [ ] Перевірка формування `cache_key` (однаковий текст + голос + швидкість → однаковий ключ).
   - [ ] Перевірка блокування запиту при `chars_used + len > 900_000` (API не викликається, повертається `limit_reached`).
   - [ ] Перевірка, що кеш-хіт проходить навіть коли `limitReached = true`.
3. **Локальна перевірка:**
   - [ ] `npm run db:migrate:local` (застосовує `0006_google_tts.sql`).
   - [ ] Додати `GOOGLE_TTS_API_KEY` у локальний `.dev.vars`.
   - [ ] Озвучити картку FSRS двічі: перший запит → `X-TTS-Mode: google-live`, другий → `X-TTS-Mode: google-cached` (`chars_used` не змінився).
   - [ ] Тимчасово виставити в локальній D1 `chars_used = 900000` і перевірити, що застосунок **не викликає Google API**, показує повідомлення українською про вичерпаний ліміт і плавно озвучує через Browser TTS.
4. **Реліз у продакшн:**
   - [ ] `npm run db:migrate:remote`.
   - [ ] Завантажити `GOOGLE_TTS_API_KEY` через `wrangler secret put` (PowerShell-безпечно, без `\r\n`).
   - [ ] `npm test` і `npm run deploy`.
   - [ ] Прослухати на телефоні в Telegram Mini App: (а) картку FSRS, (б) відповідь у діалозі, (в) аудіо-уривок у «Слухання», (г) згенерувати подкаст і перевірити доставку `.mp3` в чат `@DeLern_bot`.
   - [ ] Перевірити в Google Cloud Console → *APIs & Services* → *Cloud Text-to-Speech API*, що статистика збігається з лічильником у Студії.
