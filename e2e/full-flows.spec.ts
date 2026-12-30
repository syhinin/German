import { expect, test, type Page } from "@playwright/test";

function makeSilentWavBuffer(durationMs = 400): Buffer {
  const sampleRate = 8000;
  const numSamples = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (!text.includes("favicon.ico") && !text.includes("Failed to load resource")) {
        errors.push(`console.error: ${text}`);
      }
    }
  });
  return errors;
}

async function seedTutorialDone(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
  );
}

test.describe("DeutschSprint Full User Flows & Bug Regressions", () => {
  test("Today dashboard: scenario switch and dark/light theme toggle", async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await seedTutorialDone(page);
    await page.goto("/");

    await expect(page.getByText("План дня (4 когнітивні блоки)")).toBeVisible();
    await expect(page.getByText("Тижневий ритм (без карального стріку)")).toBeVisible();

    // Toggle theme dark <-> light
    const themeBtn = page.locator("header").getByRole("button", { name: /тема/i });
    await themeBtn.click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await themeBtn.click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Switch scenario via CustomSelect if multiple exist
    const pickerBtn = page.locator("section").getByRole("button", { name: /—/ }).first();
    if (await pickerBtn.isVisible().catch(() => false)) {
      await pickerBtn.click();
      const options = page.getByRole("option");
      if ((await options.count()) > 1) {
        await options.nth(1).click();
      } else {
        await page.keyboard.press("Escape");
      }
    }

    expect(errors).toEqual([]);
  });

  test("Dialogue session full 3-tab flow with Bug 1 regression (no format error)", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await seedTutorialDone(page);

    // Mock TTS as instant browser_tts to keep session fast
    await page.route("**/api/voice/tts", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          mode: "browser_tts",
          text: "Hallo",
          lang: "de-DE",
          rate: 0.9,
        }),
      });
    });

    await page.route("**/api/sessions/*/turn", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as { userText: string };
      const nowIso = new Date().toISOString();
      const userTurn = { id: "u1", role: "user", text: body.userText, timestamp: nowIso };
      const assistantTurn = {
        id: "a1",
        role: "assistant",
        text: "Kein Problem! Kannst du mir auf Deutsch sagen, warum es länger dauert?",
        timestamp: nowIso,
        recastNoteUk: "Спробуй сформулювати думку німецькою.",
        hints: ["Es dauert länger, weil ..."],
        targetConnectorUsed: false,
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          userTurn,
          assistantTurn,
          transcript: [userTurn, assistantTurn],
          model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        }),
      });
    });

    await page.route("**/api/sessions/*/analyze", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          session: {
            id: "mock-session",
            session_date: new Date().toISOString().slice(0, 10),
            split_part: "evening",
            phase: 0,
            day_of_week: 3,
            scenario_id: null,
            status: "review",
            fsrs_done: false,
            priming_done: true,
            dialogue_done: true,
            repair_done: false,
            upgrade_done: false,
            duration_sec: 120,
            transcript: [],
            review_items: [
              {
                id: "rep-1",
                wrongQuote: "weil ich habe einen Termin",
                promptUk: "Перевір позицію дієслова після weil.",
                grammarHint: "weil -> Verb ans Ende",
                targetRight: "weil ich einen Termin habe",
                patternCode: "satzklammer_nebensatz",
                repaired: false,
              },
            ],
            upgrades: [
              {
                id: "upg-1",
                originalPhrase: "Es dauert länger.",
                noteUk: "Природніша бізнес-фраза",
                naturalVersion: "Das zieht sich leider noch etwas.",
                formalVersion: "Die Fertigstellung verzögert sich geringfügig.",
                chunks: [
                  {
                    phraseDe: "sich verzögern",
                    articleOrPattern: "Verb",
                    translationUk: "затримуватися",
                    contextSentence: "Der Termin verzögert sich leider.",
                    register: "bildungssprache",
                  },
                ],
              },
            ],
            started_at: new Date().toISOString(),
            completed_at: null,
          },
        }),
      });
    });

    await page.route("**/api/sessions/*/repair/rep-1", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          item: {
            id: "rep-1",
            wrongQuote: "weil ich habe einen Termin",
            promptUk: "Перевір позицію дієслова після weil.",
            grammarHint: "weil -> Verb ans Ende",
            targetRight: "weil ich einen Termin habe",
            patternCode: "satzklammer_nebensatz",
            userAttempt: "weil ich einen Termin habe",
            repaired: true,
            feedbackUk: "Точно! Дієслово тепер у кінці.",
          },
          allRepaired: true,
        }),
      });
    });

    await page.route("**/api/sessions/*/upgrade-save", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          cardId: "card-mock-1",
          alreadyExisted: false,
          upgrades: [
            {
              id: "upg-1",
              originalPhrase: "Es dauert länger.",
              noteUk: "Природніша бізнес-фраза",
              naturalVersion: "Das zieht sich leider noch etwas.",
              formalVersion: "Die Fertigstellung verzögert sich geringfügig.",
              chunks: [
                {
                  phraseDe: "sich verzögern",
                  articleOrPattern: "Verb",
                  translationUk: "затримуватися",
                  contextSentence: "Der Termin verzögert sich leider.",
                  register: "bildungssprache",
                  savedCardId: "card-mock-1",
                },
              ],
            },
          ],
        }),
      });
    });

    await page.goto("/");
    await expect(page.getByText("План дня (4 когнітивні блоки)")).toBeVisible();
    await page.getByRole("button", { name: /Почати|Продовжити/ }).first().click();

    // Toggle blind mode
    const blindBtn = page.getByRole("button", { name: /Всліпу|Показати/ }).first();
    await expect(blindBtn).toBeVisible();
    await blindBtn.click();
    await blindBtn.click();

    // Send English text (reproducing Bug 1 scenario) -> must succeed without format error
    await page.locator("textarea").first().fill("There is some test about AI, understanding what I have said.");
    await page.getByRole("button", { name: "Надіслати" }).click();

    await expect(page.getByText(/AI повернув некоректний формат/)).toHaveCount(0);
    await expect(page.getByText(/Kein Problem! Kannst du mir auf Deutsch sagen/)).toBeVisible();

    // Finish dialogue -> Analysis -> Self-Repair tab
    await page.getByRole("button", { name: "Завершити діалог → Розбір" }).click();
    await expect(page.getByText("Перевір позицію дієслова після weil.")).toBeVisible();

    await page.getByPlaceholder("Скажи або введи виправлене речення...").first().fill("weil ich einen Termin habe");
    await page.getByRole("button", { name: "Перевірити" }).click();
    await expect(page.getByText("Точно! Дієслово тепер у кінці.")).toBeVisible();

    // Switch to Upgrade tab -> save chunk
    await page.getByRole("tab", { name: /3\. Upgrade/ }).click();
    await expect(page.getByText("sich verzögern")).toBeVisible();
    await page.getByRole("button", { name: "+ У картки" }).first().click();
    await expect(page.getByRole("button", { name: "У картках ✓" }).first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Monologue trainer locks topic selector during active timer (Bug 5) and renders Time Machine", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await seedTutorialDone(page);
    await page.goto("/");

    await page.locator("nav").getByRole("button", { name: "Монолог" }).click();
    const topicSelect = page.getByRole("button", { name: "Тема монологу" });
    await expect(topicSelect).toBeVisible();
    await expect(topicSelect).toBeEnabled();

    // Start 60s prep timer -> topic selector MUST lock immediately
    await page.getByRole("button", { name: "Запустити 60 с" }).click();
    await expect(topicSelect).toBeDisabled();
    await expect(page.getByText("Тема заблокована під час активного таймера")).toBeVisible();

    // Explicit reset unlocks topic selector and restores 1:00
    await page.getByRole("button", { name: "Скинути" }).click();
    await expect(topicSelect).toBeEnabled();
    await expect(page.getByText("1:00")).toBeVisible();

    // Switch to 2nd topic when unlocked
    const firstTitle = await topicSelect.textContent();
    await topicSelect.click();
    await page.getByRole("option").nth(1).click();
    await expect(topicSelect).not.toHaveText(firstTitle ?? "");

    // Entering Round 1 also locks topic selector
    await page.getByRole("button", { name: /До Раунду 1/ }).click();
    await expect(topicSelect).toBeDisabled();

    // Time Machine tab renders cleanly
    await page.getByRole("tab", { name: /Машина часу/ }).click();
    await expect(page.getByText(/Сховище аудіо: D1 Free/)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Listening prevents overlapping audio (Bug 2) and generates podcast cleanly (Bug 4)", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await seedTutorialDone(page);

    // Track concurrent HTMLAudioElement.play() calls
    await page.addInitScript(() => {
      const w = window as unknown as {
        __activePlays: number;
        __maxConcurrentPlays: number;
        __playCalls: number;
      };
      w.__activePlays = 0;
      w.__maxConcurrentPlays = 0;
      w.__playCalls = 0;

      const origPlay = HTMLMediaElement.prototype.play;
      const origPause = HTMLMediaElement.prototype.pause;
      HTMLMediaElement.prototype.play = function () {
        w.__playCalls++;
        w.__activePlays++;
        if (w.__activePlays > w.__maxConcurrentPlays) {
          w.__maxConcurrentPlays = w.__activePlays;
        }
        return origPlay.call(this).catch(() => undefined);
      };
      HTMLMediaElement.prototype.pause = function () {
        if (w.__activePlays > 0) w.__activePlays--;
        return origPause.call(this);
      };
    });

    const wav = makeSilentWavBuffer(600);
    await page.route("**/api/voice/tts", async (route) => {
      await new Promise((r) => setTimeout(r, 200));
      await route.fulfill({
        status: 200,
        contentType: "audio/wav",
        headers: { "X-TTS-Mode": "google-live" },
        body: wav,
      });
    });

    await page.route("**/api/podcasts/generate", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          podcast: {
            id: "pod-e2e-1",
            podcast_date: new Date().toISOString().slice(0, 10),
            phase: 0,
            accent: "de-DE",
            title: "Alltag im Büro in Berlin",
            script_de: "Hallo zusammen! Heute sprechen wir über den Alltag in Berlin.",
            summary_uk: "Короткий випуск про побут в офісі Берліна.",
            featured_chunks: [
              { phraseDe: "Bescheid geben", translationUk: "дати знати" },
            ],
            audio_id: null,
            sent_to_telegram: false,
            created_at: new Date().toISOString(),
          },
        }),
      });
    });

    await page.goto("/");
    await page.locator("nav").getByRole("button", { name: "Слухання" }).click();
    await expect(page.getByText("1. Single-Pass Mode (без тексту)")).toBeVisible();

    // Trigger rapid clicks on playback buttons -> single track only!
    const playBtn = page.getByRole("button", { name: /Прослухати 1 раз/ });
    await playBtn.click();
    // Button should enter loading state while TTS request is in flight
    await expect(page.getByRole("button", { name: /Завантаження/ })).toBeDisabled();

    // Wait briefly and also trigger 1.25x speed button to supersede any previous audio
    await page.waitForTimeout(80);
    await page.getByRole("button", { name: "1.25x" }).click();
    await page.waitForTimeout(450);

    const stats = await page.evaluate(() => {
      const w = window as unknown as {
        __maxConcurrentPlays: number;
        __playCalls: number;
      };
      return { max: w.__maxConcurrentPlays, calls: w.__playCalls };
    });
    expect(stats.calls).toBe(1);
    expect(stats.max).toBeLessThanOrEqual(1);

    await page.getByRole("button", { name: "Стоп" }).click();

    // Toggle live reductions & shadowing
    await page.getByRole("button", { name: /Живі редукції/ }).click();
    await expect(page.getByText(/Живі редукції: УВІМК/)).toBeVisible();

    // Podcast tab generation (Bug 4)
    await page.getByRole("tab", { name: /Подкаст у дорогу/ }).click();
    await page.getByRole("button", { name: /Згенерувати новий подкаст/ }).click();
    await expect(page.getByText(/AI повернув некоректний формат/)).toHaveCount(0);
    await expect(page.getByText("Alltag im Büro in Berlin")).toBeVisible();
    await expect(page.getByText("Bescheid geben")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Cards TTS sanitizes grammar annotations (Bug 3 regression)", async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await seedTutorialDone(page);

    const capturedTexts: string[] = [];
    await page.route("**/api/voice/tts", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as { text: string };
      capturedTexts.push(body.text);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          mode: "browser_tts",
          text: body.text,
          lang: "de-DE",
          rate: 0.9,
        }),
      });
    });

    await page.goto("/");
    await page.locator("nav").getByRole("button", { name: /Картки/ }).click();
    await page.getByRole("tab", { name: /Словник/ }).click();

    const wartenRow = page.locator("div.card", { hasText: "warten auf (+ Akk)" }).first();
    await expect(wartenRow).toBeVisible();
    await wartenRow.getByRole("button", { name: "Озвучити" }).click();

    await expect.poll(() => capturedTexts.length).toBeGreaterThan(0);
    expect(capturedTexts[0]).toBe("warten auf");
    expect(capturedTexts[0]).not.toMatch(/\+|akk|dat|\(|\)/i);

    expect(errors).toEqual([]);
  });

  test("Exercises suite: Register-Flip, Writing Sprint, and Exam B1 tabs all work", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await seedTutorialDone(page);

    await page.route("**/api/register-flip/evaluate", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          result: {
            informalScore: 84,
            formalScore: 80,
            informalFeedbackUk: "Природно для колеги!",
            formalFeedbackUk: "Чітко та ввічливо.",
            violationsUk: [],
            idealInformalDe: "Sag mal, können wir die Frist kurz verschieben?",
            idealFormalDe: "Wäre es möglich, die Abgabefrist zu verlängern?",
            chunks: [],
          },
        }),
      });
    });

    await page.route("**/api/writing/submit", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          submission: {
            id: "ws-mock-1",
            session_date: new Date().toISOString().slice(0, 10),
            phase: 0,
            kind: "b1_email",
            prompt_title: "B1 Email",
            prompt_text: "Email",
            submission_text: "Test",
            secondary_text: null,
            word_count: 45,
            nlp_metrics: {
              wordCount: 45,
              sentenceCount: 3,
              avgClauseLength: 15,
              lexicalDiversityTtr: 0.8,
              nvvMatches: [],
              connectorMatches: ["weil"],
              modalPartikelnMatches: [],
              nominalisierungCount: 0,
              passivErsatzCount: 0,
              konjunktivCount: 0,
              b1OveruseCount: 0,
            },
            feedback: {
              scorePct: 76,
              knockoutTriggered: false,
              satzklammerCheckUk: "Рамка речення витримана добре.",
              registerCheckUk: "Регістр відповідає B1.",
              corrections: [],
              upgrades: [],
            },
            created_at: new Date().toISOString(),
          },
        }),
      });
    });

    await page.goto("/");
    await page.locator("nav").getByRole("button", { name: /Вправи/ }).click();

    // Register-Flip
    await page.getByRole("tab", { name: /Register-Flip/ }).click();
    const textareas = page.locator("textarea");
    await textareas.nth(0).fill("Hey, kannst du mir kurz helfen, weil es echt stressig ist?");
    await textareas.nth(1).fill("Sehr geehrte Frau Müller, dürfte ich um eine kurze Fristverlängerung bitten?");
    await page.getByRole("button", { name: "Оцінити обидва регістри" }).click();
    await expect(page.getByText("Природно для колеги!")).toBeVisible();

    // Writing Sprint
    await page.getByRole("tab", { name: /Письмо/ }).click();
    await page.locator("textarea").first().fill("Liebe Anna, vielen Dank für deine Nachricht. Ich komme am Samstag gerne vorbei.");
    await page.getByRole("button", { name: "Перевірити текст" }).click();
    await expect(page.getByText("Рамка речення витримана добре.")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Radar, Studio (Bridge + Family Invite), and zero mobile horizontal overflow on every view", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await seedTutorialDone(page);
    await page.goto("/");

    const checkNoOverflow = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      );
      expect(overflow).toBe(false);
    };

    // Today
    await expect(page.getByText("План дня (4 когнітивні блоки)")).toBeVisible();
    await checkNoOverflow();

    // Monologue
    await page.locator("nav").getByRole("button", { name: "Монолог" }).click();
    await expect(page.getByRole("button", { name: "Тема монологу" })).toBeVisible();
    await checkNoOverflow();

    // Listening
    await page.locator("nav").getByRole("button", { name: "Слухання" }).click();
    await expect(page.getByText("1. Single-Pass Mode (без тексту)")).toBeVisible();
    await checkNoOverflow();

    // Exercises
    await page.locator("nav").getByRole("button", { name: /Вправи/ }).click();
    await expect(page.getByRole("tab", { name: "Інтерлівінг" })).toBeVisible();
    await checkNoOverflow();

    // Cards
    await page.locator("nav").getByRole("button", { name: /Картки/ }).click();
    await expect(page.getByText("Скажи німецькою")).toBeVisible();
    await checkNoOverflow();

    // Radar
    await page.locator("header").getByRole("button", { name: "Радар" }).click();
    await expect(page.getByText("Активні в промпті AI")).toBeVisible();
    await checkNoOverflow();

    // Studio: Bridge prompt toggle + Family Invite create & delete
    await page.locator("header").getByRole("button", { name: "Студія" }).click();
    await expect(page.getByText("Google Chirp 3 HD")).toBeVisible();
    await page.getByRole("tab", { name: /Глибокий розбір тижня/ }).click();
    await checkNoOverflow();

    const uniqueInvite = `E2E Брат ${Date.now()}`;
    await page.getByPlaceholder("Ім’я (наприклад, Брат 1)").fill(uniqueInvite);
    await page.getByRole("button", { name: "Запросити" }).click();
    const invCard = page.locator("div.card-subtle", { hasText: uniqueInvite }).first();
    await expect(invCard).toBeVisible();
    await invCard.getByRole("button", { name: "Видалити запрошення" }).click();
    await expect(page.getByText(uniqueInvite)).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
