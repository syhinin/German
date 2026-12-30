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
});
