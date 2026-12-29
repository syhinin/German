# DeutschSprint (A2 → C1)

Особистий **Web PWA + Telegram Mini App** для системного вивчення німецької мови (30 хв/день, «Сендвіч сну» `20+10` / `15+15`, **FSRS-6**, **Prompt-First Self-Repair**, **Upgrade Engine**, **Радар фосилізації** та **Gemini Pro Content Bridge**).

Усе працює на **Cloudflare Free Tier ($0/міс)**:
- **Workers + Static Assets**: єдиний бекенд (Hono) + фронтенд (React 19, Vite 7, Tailwind v4)
- **D1 (SQLite)**: профіль, картки FSRS-6, сесії, сценарії, Радар фосилізації
- **R2**: кеш аудіо TTS (опціонально Azure Speech Free)
- **Workers AI**: `@cf/google/gemma-4-26b-a4b-it` (діалог, розбір, апгрейд) + `@cf/openai/whisper-large-v3-turbo` (STT)
- **Cron Triggers**: м’які нагадування в Telegram Bot (`07:00` та `19:00` UTC)

---

## Локальний запуск

```bash
npm install
npm run cf-typegen
npm run db:migrate:local
npm run dev
```

Без `.dev.vars` локально вмикається режим `open-dev` (без PIN-коду).  
Приклад змінних середовища дивись у `.dev.vars.example`.

### Тести та збірка

```bash
npm test
npm run build
```

---

## Деплой на Cloudflare Free Tier

1. Створи базу **D1** та бакет **R2** (раз і назавжди):

   ```bash
   npx wrangler d1 create deutsch-sprint-db
   npx wrangler r2 bucket create deutsch-sprint-audio
   ```

2. Встав отриманий `database_id` у `wrangler.jsonc` (заміни нулі у `d1_databases[0].database_id`).

3. Застосуй міграцію у продакшн D1:

   ```bash
   npm run db:migrate:remote
   ```

4. Задай секрети захисту (рекомендовано):

   ```bash
   npx wrangler secret put APP_ACCESS_KEY
   ```

5. Задеплой:

   ```bash
   npm run deploy
   ```

---

## Підключення Telegram Bot + Mini App (опціонально)

1. Створи бота через `@BotFather` і отримай токен.
2. Задай секрети у Cloudflare:

   ```bash
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   npx wrangler secret put ALLOWED_TELEGRAM_USER_ID
   npx wrangler secret put APP_PUBLIC_URL
   ```

3. Прив’яжи webhook:

   ```
   https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=<APP_PUBLIC_URL>/webhook/telegram&secret_token=<TELEGRAM_WEBHOOK_SECRET>
   ```

4. Напиши `/start` своєму боту — він прив’яже твій `chat_id` для нагадувань «Сендвіча сну» й надішле кнопку відкриття Mini App.

---

## Опціональна озвучка Azure Speech Free (de-DE / de-AT / de-CH)

За замовчуванням застосунок працює через безкоштовний **Web Speech API** у браузері.  
Для студійних нейронних голосів D-A-CH (500 000 символів/міс безкоштовно назавжди на тарифі F0) додай:

```bash
npx wrangler secret put AZURE_SPEECH_KEY
npx wrangler secret put AZURE_SPEECH_REGION
```

---

## Подальші етапи розвитку

Детальну специфікацію **Етапу 2** (монолог `2→1.5→1` / `3→2→1.5`, клієнтський VAD, «Машина часу» в R2, Selective Shadowing DE/AT/CH, Telegram-подкаст `i+1`) та **Етапу 3** (Інтерлівінг-арена, Register-Flip, спринти письма, суботній мікросимулятор Goethe/telc) збережено у [docs/ROADMAP.md](docs/ROADMAP.md).

---

## Gemini Pro Content Bridge (0 API-токенів)

У вкладці **Студія** натисни **«Копіювати»** на промпті для тижневого пакета, встав його у свій чат **Gemini Pro**, скопіюй отриманий JSON і встав назад — нові сценарії та картки FSRS одразу з’являться у базі D1.
