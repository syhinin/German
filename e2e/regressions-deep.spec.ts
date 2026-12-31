import { expect, test, type Page } from "@playwright/test";

function makeSilentWavBuffer(durationMs = 1500): Buffer {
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

test.describe("Deep Regressions: Pause/Resume Audio & Deterministic Dialogue Flow", () => {
  test("Listening Single-Pass supports Pause -> Resume cleanly without losing progress", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );

    const wav = makeSilentWavBuffer(2500);
    await page.route("**/api/voice/tts", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "audio/wav",
        headers: { "X-TTS-Mode": "google-live" },
        body: wav,
      });
    });

    await page.goto("/");
    await page.locator("nav").getByRole("button", { name: "Слухання" }).click();

    const playBtn = page.getByRole("button", { name: /Прослухати 1 раз/ });
    await playBtn.click();

    const pauseBtn = page.getByRole("button", { name: "Пауза" });
    await expect(pauseBtn).toBeEnabled();
    await pauseBtn.click();

    const resumeBtn = page.getByRole("button", { name: "Продовжити" });
    await expect(resumeBtn).toBeVisible();
    await resumeBtn.click();
    await expect(page.getByRole("button", { name: "Пауза" })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Dialogue tracks target connectors accurately, strips hint ellipses, and always populates Repair/Upgrade", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );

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

    let turnCall = 0;
    await page.route("**/api/sessions/*/turn", async (route) => {
      turnCall++;
      const body = JSON.parse(route.request().postData() ?? "{}") as { userText: string };
      const nowIso = new Date().toISOString();
      const userTurn = { id: `u-${turnCall}`, role: "user", text: body.userText, timestamp: nowIso };
      const matched =
        turnCall === 1 ? [] : ["weil", "warten auf"];
      const assistantTurn = {
        id: `a-${turnCall}`,
        role: "assistant",
        text: "Danke! Kannst du das noch kurz genauer erklären?",
        timestamp: nowIso,
        recastNoteUk: null,
        hints: ["Es dauert länger, weil ..."],
        targetConnectorUsed: matched.length > 0,
        matchedConnectors: matched,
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
            id: "mock-reg-session",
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
            review_items: [],
            upgrades: [
              {
                id: "u1",
                originalPhrase: "Ich warte auf die E-Mail.",
                noteUk: "Природний діловий варіант",
                naturalVersion: "Ich warte gerade noch auf die Rückmeldung.",
                formalVersion: "Derzeit stehe ich noch in Erwartung einer Rückmeldung.",
                chunks: [
                  {
                    phraseDe: "auf eine Rückmeldung warten",
                    articleOrPattern: "warten auf + Akk",
                    translationUk: "чекати на відповідь",
                    contextSentence: "Ich warte noch auf eine Rückmeldung.",
                    register: "standard",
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

    await page.goto("/");
    await page.getByRole("button", { name: /Почати|Продовжити/ }).first().click();

    // Helper explanation for target connectors visible
    await expect(page.getByText(/Вживай ці конструкції у своїх репліках/)).toBeVisible();
    await expect(page.getByText(/Цільові зв’язки \(0\//)).toBeVisible();

    // Turn 1: NO target connectors used -> NO green badge
    const textarea = page.locator("textarea").first();
    await textarea.fill("Ich schicke dir das Ergebnis bis morgen Mittag.");
    await page.getByRole("button", { name: "Надіслати" }).click();
    await expect(page.getByText(/Цільова зв’язка ✓/)).toHaveCount(0);

    // Clicking hint strips trailing "..."
    const hintBtn = page.getByRole("button", { name: "Es dauert länger, weil ..." });
    await expect(hintBtn).toBeVisible();
    await hintBtn.click();
    const valAfterHint = await textarea.inputValue();
    expect(valAfterHint).not.toContain("...");

    // Turn 2: Real connectors -> green pill + exact badge!
    await textarea.fill("Ich warte auf die E-Mail, weil das System hängt.");
    await page.getByRole("button", { name: "Надіслати" }).click();
    await expect(page.getByText("weil, warten auf ✓")).toBeVisible();

    // Analyze -> when 0 errors, Tab 2 shows positive state with button to Tab 3 Upgrade
    await page.getByRole("button", { name: "Завершити діалог → Розбір" }).click();
    await expect(page.getByText("auf eine Rückmeldung warten")).toBeVisible();

    await page.getByRole("tab", { name: /2\. Ремонт/ }).click();
    await expect(page.getByText("Критичних помилок не знайдено ✓")).toBeVisible();
    await page.getByRole("button", { name: "Перейти до Upgrade" }).click();
    await expect(page.getByText("auf eine Rückmeldung warten")).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });

  test("Cards queue reloads when last review returns remainingDue > 0 and clears nav badge at 0", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );

    const makeCard = (id: string, phrase: string, uk: string) => ({
      id,
      phrase_de: phrase,
      article_or_pattern: "",
      translation_uk: uk,
      context_sentence: `${phrase}.`,
      register: "standard",
      phase: 0,
      source_session_id: null,
      due: new Date().toISOString(),
      stability: 1,
      difficulty: 5,
      elapsed_days: 0,
      scheduled_days: 0,
      learning_steps: 0,
      reps: 1,
      lapses: 0,
      state: 1,
      last_review: null,
      created_at: new Date().toISOString(),
      previews: [
        { rating: 1, label: "Знову", due: new Date().toISOString(), intervalText: "1 хв" },
        { rating: 2, label: "Важко", due: new Date().toISOString(), intervalText: "10 хв" },
        { rating: 3, label: "Добре", due: new Date().toISOString(), intervalText: "1 дн" },
        { rating: 4, label: "Легко", due: new Date().toISOString(), intervalText: "4 дн" },
      ],
    });

    let dueCalls = 0;
    let reviewCalls = 0;
    let currentDueCount = 1;

    await page.route("**/api/voice/tts", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ mode: "browser_tts", text: "Test", lang: "de-DE", rate: 0.9 }),
      });
    });

    await page.route("**/api/today", async (route) => {
      try {
        const response = await route.fetch();
        const json = (await response.json()) as Record<string, unknown>;
        json.dueCount = currentDueCount;
        await route.fulfill({ response, json });
      } catch {
        // Ignore route.fetch disposal during test teardown
      }
    });

    await page.route("**/api/fsrs/due", async (route) => {
      dueCalls++;
      const cards =
        currentDueCount === 0
          ? []
          : [
              makeCard(
                `sync-${dueCalls}`,
                dueCalls === 1 ? "Bescheid geben" : "warten auf (+ Akk)",
                dueCalls === 1 ? "дати знати" : "чекати на"
              ),
            ];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          cards,
          stats: { totalCards: 8, dueCount: currentDueCount, reviewedToday: reviewCalls },
        }),
      });
    });

    await page.route("**/api/fsrs/review", async (route) => {
      reviewCalls++;
      // First review simulates "Знову" leaving 1 card due immediately; second clears queue to 0
      currentDueCount = reviewCalls === 1 ? 1 : 0;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          cardId: `sync-${reviewCalls}`,
          nextDue: new Date().toISOString(),
          nextIntervalText: currentDueCount === 1 ? "1 хв" : "1 дн",
          reviewedToday: reviewCalls,
          remainingDue: currentDueCount,
        }),
      });
    });

    await page.goto("/");
    const cardsNavBtn = page.locator("nav").getByRole("button", { name: /Картки/ });
    await cardsNavBtn.click();

    await expect(page.getByText("дати знати", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Показати відповідь" }).click();
    await page.getByRole("button", { name: /Знову/ }).click();

    // Must reload due card instead of showing "Усі картки на зараз виконано!" with stale badge
    await expect(page.getByText("Усі картки на зараз виконано!")).toHaveCount(0);
    await expect(page.getByText("чекати на", { exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Повторити (1)" })).toBeVisible();

    // Second review clears remainingDue to 0 -> both tab count and nav badge disappear
    await page.getByRole("button", { name: "Показати відповідь" }).click();
    await page.getByRole("button", { name: /Добре/ }).click();

    await expect(page.getByText("Усі картки на зараз виконано!")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Повторити (0)" })).toBeVisible();
    await expect(cardsNavBtn).toHaveText("Картки");

    expect(errors).toEqual([]);
  });
});
