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

test.describe("Tap-to-Translate Dictionary & Header Cleanup E2E", () => {
  test("removes unused Telegram badge, translates tapped word, saves chunk after sleep, and locks Lesen before grading", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );

    const uniqueChunk = `die E2E Testphrase ${Date.now()}`;

    await page.route("**/api/dictionary/lookup", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as {
        word: string;
        sentence: string;
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          word: body.word,
          sentence: body.sentence,
          lemma_de: "die Probe",
          article_or_pattern: "die Probe (f)",
          translation_uk: "проба / тест",
          chunk_de: uniqueChunk,
          chunk_translation_uk: "тестова фраза з тапу",
          register: "standard",
          cached: false,
          already_in_deck: false,
          saved_today_count: 1,
        }),
      });
    });

    await page.goto("/");

    // Header must NOT display unused "Telegram" badge
    await expect(page.locator("header").getByText("Telegram", { exact: true })).toHaveCount(0);

    // Go to Listening (Shadowing transcript has tappable German words)
    await page.locator("nav").getByRole("button", { name: "Слухання" }).click();
    const firstWordBtn = page.locator("button[data-lookup-word]").first();
    await expect(firstWordBtn).toBeVisible();
    await firstWordBtn.click();

    // Bottom Sheet opens with translation + chunk option
    const dialog = page.getByRole("dialog", { name: "Переклад слова" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("проба / тест")).toBeVisible();
    await expect(dialog.getByText(uniqueChunk)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(overflow).toBe(false);

    // Save chunk to Cards (real local D1 POST /api/fsrs/cards with schedule_after_sleep: true)
    await dialog.getByRole("button", { name: /\+ У картки \(фразою\)/ }).click();
    await expect(dialog.getByText(/У картках · після сну/)).toBeVisible();
    await dialog.getByRole("button", { name: "Закрити переклад" }).click();
    await expect(dialog).toBeHidden();

    // Verify saved phrase appears in Cards -> Dictionary and clean it up
    await page.locator("nav").getByRole("button", { name: /Картки/ }).click();
    await page.getByRole("tab", { name: /Словник/ }).click();
    const cardRow = page.locator("div.card", { hasText: uniqueChunk }).first();
    await expect(cardRow).toBeVisible();
    await cardRow.getByRole("button", { name: "Видалити" }).click();
    await expect(page.getByText(uniqueChunk)).toHaveCount(0);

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
