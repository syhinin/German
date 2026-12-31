import { expect, test, type Page } from "@playwright/test";

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (!text.includes("favicon.ico")) {
        errors.push(`console.error: ${text}`);
      }
    }
  });
  return errors;
}

test.describe("Instant Tap-to-Translate Dictionary & Separable Verbs E2E", () => {
  test("translates built-in words instantly (0 lookup requests), detects separable verbs, hides grammar clutter on simple words, saves chunk, and locks Lesen", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    let lookupCalls = 0;

    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );

    await page.route("**/api/dictionary/lookup", async (route) => {
      lookupCalls++;
      await route.continue();
    });

    await page.goto("/");

    // Wait for preloaded lexicon request to finish cleanly
    const lexPromise = page.waitForResponse(
      (res) => res.url().includes("/api/dictionary/lexicon") && res.status() === 200
    );
    await expect(page.locator("header").getByText("Telegram", { exact: true })).toHaveCount(0);

    // Go to Listening (Shadowing transcript has built-in clip: "Kurze Pause im Büro")
    await page.locator("nav").getByRole("button", { name: "Слухання" }).click();
    await lexPromise.catch(() => null);

    // 1) Simple word "Kaffee": instant translation WITHOUT grammar clutter
    const kaffeeBtn = page.locator('button[data-lookup-word="Kaffee"]').first();
    await expect(kaffeeBtn).toBeVisible();
    await kaffeeBtn.click();

    const dialog = page.getByRole("dialog", { name: "Переклад слова" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("der Kaffee", { exact: true })).toBeVisible();
    await expect(dialog.getByText("кава", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Граматика:")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Закрити переклад" }).click();
    await expect(dialog).toBeHidden();

    // 2) Separable verb in "Es kommt darauf an, ob Lukas schon die Datei geschickt hat."
    // Tapping "an" -> full infinitive "ankommen", "kommt … an", chunk "auf etwas ankommen", and grammar note
    const anBtn = page.locator('button[data-lookup-word="an"]').first();
    await expect(anBtn).toBeVisible();
    await anBtn.click();

    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("ankommen", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/kommt … an/)).toBeVisible();
    await expect(dialog.getByText("auf etwas ankommen")).toBeVisible();
    await expect(dialog.getByText("Граматика:")).toBeVisible();
    await expect(dialog.locator("mark")).toHaveCount(2);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(overflow).toBe(false);

    // Save chunk ("auf etwas ankommen") to Cards (after sleep)
    await dialog.getByRole("button", { name: /\+ У картки \(фразою\)/ }).click();
    await expect(dialog.getByText(/У картках · після сну/)).toBeVisible();
    await dialog.getByRole("button", { name: "Закрити переклад" }).click();
    await expect(dialog).toBeHidden();

    // Tapping "kommt" (first part of bracket) ALSO shows "ankommen" and "Уже в картках"
    const kommtBtn = page.locator('button[data-lookup-word="kommt"]').first();
    await kommtBtn.click();
    await expect(dialog.getByText("ankommen", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Уже в картках/)).toBeVisible();
    await dialog.getByRole("button", { name: "Закрити переклад" }).click();

    // 0 network calls to /api/dictionary/lookup for preloaded & separable words!
    expect(lookupCalls).toBe(0);

    // Clean up saved card in Cards -> Dictionary (match exact phrase so seeded card #7 hint "auf etwas ankommen (Nebensatz)" is untouched)
    await page.locator("nav").getByRole("button", { name: /Картки/ }).click();
    await page.getByRole("tab", { name: /Словник/ }).click();
    const savedTitle = page.getByText("auf etwas ankommen", { exact: true });
    await expect(savedTitle).toHaveCount(1);
    const cardRow = page.locator("div.card").filter({ has: savedTitle }).first();
    await cardRow.getByRole("button", { name: "Видалити" }).click();
    await expect(savedTitle).toHaveCount(0);

    // Verify Lesen disables tap-to-translate BEFORE grading and enables AFTER grading
    await page.locator("nav").getByRole("button", { name: /Вправи/ }).click();
    await page.getByRole("tab", { name: /Іспит B1/ }).click();
    await expect(page.getByText("Goethe B1 · Lesen / Лексика і сполучники").first()).toBeVisible();

    const lesenBox = page.locator("p.card-subtle").first();
    await expect(lesenBox.locator("button[data-lookup-word]")).toHaveCount(0);

    await page.getByRole("button", { name: "Оцінити тест" }).click();
    await expect(page.getByText("Детермінований бал").first()).toBeVisible();
    const afterCount = await lesenBox.locator("button[data-lookup-word]").count();
    expect(afterCount).toBeGreaterThan(0);

    expect(errors).toEqual([]);
  });
});
