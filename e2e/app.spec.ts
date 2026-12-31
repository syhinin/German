import { expect, test, type Page } from "@playwright/test";

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Ignore expected favicon/network noise only if explicitly unrelated
      if (!text.includes("favicon.ico")) {
        errors.push(`console.error: ${text}`);
      }
    }
  });
  return errors;
}

async function dismissTutorialIfOpen(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Інтерактивний гайд DeutschSprint" });
  if (await dialog.isVisible().catch(() => false)) {
    await page.getByRole("button", { name: "Закрити туторіал" }).click();
    await expect(dialog).toBeHidden();
  }
}

test.describe("DeutschSprint E2E", () => {
  test("first-time interactive tutorial opens automatically and replays from header", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");

    const dialog = page.getByRole("dialog", { name: "Інтерактивний гайд DeutschSprint" });
    await expect(dialog).toBeVisible();

    // Step 1: toggle Sleep Sandwich
    await dialog.getByRole("button", { name: "30 хв разом" }).click();
    await expect(dialog.getByText("Суцільна сесія 30 хв:")).toBeVisible();
    await dialog.getByRole("button", { name: "Далі" }).click();

    // Step 2: interactive 4-block timeline
    await dialog.getByRole("button", { name: /Кімната самовиправлення/ }).click();
    await expect(dialog.getByText("2. Кімната самовиправлення (3 помилки)")).toBeVisible();
    await dialog.getByRole("button", { name: "Далі" }).click();

    // Step 3: self-repair mini drill
    await dialog.getByRole("button", { name: /weil ich einen Termin habe/ }).click();
    await expect(dialog.getByText("Точно в ціль!")).toBeVisible();
    await dialog.getByRole("button", { name: "Далі" }).click();

    // Step 4: Upgrade + FSRS rating
    await dialog.getByRole("button", { name: "Зробити Upgrade" }).click();
    await expect(dialog.getByText("zeitnah Abhilfe schaffen")).toBeVisible();
    await dialog.getByRole("button", { name: /Добре/ }).click();
    await expect(dialog.getByText("Наступне повторення через 1 день:")).toBeVisible();
    await dialog.getByRole("button", { name: "Далі" }).click();

    // Step 5: App map — verify uniform badge-accent color for menu location pills
    for (const tabName of ["Сьогодні", "Слухання", "Радар", "Студія"]) {
      await dialog.getByRole("button", { name: tabName }).click();
      const pill = dialog.getByText(/^(Нижнє меню|Верхнє меню)$/);
      await expect(pill).toHaveClass(/badge-accent/);
    }
    await dialog.getByRole("button", { name: "Картки", exact: true }).click();
    await expect(dialog.getByText("Розумні флешкартки")).toBeVisible();
    await dialog.getByRole("button", { name: "Далі" }).click();

    // Step 6: realistic estimator — NO "У Студію" button, finish returns to active "Сьогодні"
    await dialog.getByRole("button", { name: "4 дн" }).click();
    await expect(dialog.getByRole("button", { name: "У Студію" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Зрозуміло — почати!" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("План дня (4 когнітивні блоки)")).toBeVisible();

    // Reload should NOT auto-open again
    await page.reload();
    await expect(page.getByText("План дня (4 когнітивні блоки)")).toBeVisible();
    await expect(dialog).toBeHidden();

    // Replay from header while inside "Студія" — finishing MUST return to "Сьогодні"
    await page.locator("header").getByRole("button", { name: "Студія" }).click();
    await page.locator("header").getByRole("button", { name: "Туторіал" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /Крок 6/ }).click();
    await dialog.getByRole("button", { name: "Зрозуміло — почати!" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("План дня (4 когнітивні блоки)")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("redesigned cards view hides hint until clicked and supports add/delete in dictionary", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );
    await page.goto("/");
    await dismissTutorialIfOpen(page);

    await page.locator("nav").getByRole("button", { name: /Картки/ }).click();
    await expect(page.getByText("Скажи німецькою")).toBeVisible();

    // Hint must NOT be visible before clicking "Підказка"
    await expect(page.getByText("Підказка:")).toBeHidden();
    const hintBtn = page.getByRole("button", { name: "Підказка" });
    if (await hintBtn.isVisible().catch(() => false)) {
      await hintBtn.click();
      await expect(hintBtn).toBeHidden();
    }

    // Voice recording is the wide primary button on the right; reveal answer is secondary on the left
    const speakBtn = page.getByRole("button", { name: "Вимовити вголос" });
    const revealBtn = page.getByRole("button", { name: "Показати відповідь" });
    await expect(speakBtn).toBeVisible();
    await expect(speakBtn).toHaveClass(/btn-primary/);
    await expect(revealBtn).toBeVisible();
    await expect(revealBtn).toHaveClass(/btn-secondary/);

    const speakBox = await speakBtn.boundingBox();
    const revealBox = await revealBtn.boundingBox();
    expect(speakBox && revealBox).toBeTruthy();
    expect(speakBox!.x).toBeGreaterThan(revealBox!.x);
    expect(speakBox!.width).toBeGreaterThan(revealBox!.width);

    // Check zero horizontal overflow on card front
    const cardOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(cardOverflow).toBe(false);

    // Reveal answer and rate
    await revealBtn.click();
    await expect(page.getByText("Наскільки легко згадав?")).toBeVisible();

    // Switch to Dictionary tab, create and delete a card
    await page.getByRole("tab", { name: /Словник/ }).click();
    await page.getByRole("button", { name: "Додати" }).click();

    const uniquePhrase = `e2e testphrase ${Date.now()}`;
    await page.getByPlaceholder("Нім. фраза (напр. sich erinnern an + Akk)").fill(uniquePhrase);
    await page.getByPlaceholder("Переклад українською").fill("тестова фраза E2E");
    await page.getByPlaceholder("Речення-приклад німецькою").fill("Das ist ein E2E Test.");
    await page.getByRole("button", { name: "Зберегти картку" }).click();

    await expect(page.getByText(uniquePhrase)).toBeVisible();

    const cardRow = page.locator("div.card", { hasText: uniquePhrase }).first();
    await cardRow.getByRole("button", { name: "Видалити" }).click();
    await expect(page.getByText(uniquePhrase)).toBeHidden();

    expect(errors).toEqual([]);
  });

  test("exercises tab shows Start button before timer starts and runs B1 exam", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );
    await page.goto("/");
    await dismissTutorialIfOpen(page);

    await page.locator("nav").getByRole("button", { name: /Вправи/ }).click();

    // Interleaving timer must wait for explicit Start click
    const startBtn = page.getByRole("button", { name: "Старт" });
    await expect(startBtn).toBeVisible();
    await expect(page.getByRole("button", { name: "Пауза" })).toBeHidden();
    await startBtn.click();
    await expect(page.getByRole("button", { name: "Пауза" })).toBeVisible();

    // Switch to level-matched B1 exam tab and submit deterministic Lesen
    await page.getByRole("tab", { name: /Іспит B1/ }).click();
    await expect(page.getByText("Goethe B1 · Lesen / Лексика і сполучники").first()).toBeVisible();
    await page.getByRole("button", { name: "Оцінити тест" }).click();
    await expect(page.getByText("Детермінований бал").first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("listening is de-DE only, radar & studio render cleanly with no mobile overflow", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );
    await page.goto("/");
    await dismissTutorialIfOpen(page);

    // Listening: zero AT/CH chips
    await page.locator("nav").getByRole("button", { name: "Слухання" }).click();
    await expect(page.getByText("1. Single-Pass Mode (без тексту)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Усі D-A-CH" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "AT", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "CH", exact: true })).toHaveCount(0);

    // Radar: 4-week grid renders
    await page.locator("header").getByRole("button", { name: "Радар" }).click();
    await expect(page.getByText("Активні в промпті AI")).toBeVisible();

    // Studio: Google Chirp 3 HD status + free-tier bar + family section
    await page.locator("header").getByRole("button", { name: "Студія" }).click();
    await expect(page.getByText("Google Chirp 3 HD")).toBeVisible();
    await expect(page.getByText(/Безкоштовний ліміт озвучення/)).toBeVisible();
    await expect(page.getByText("Сім’я та запрошення (Telegram)")).toBeVisible();

    // Check zero horizontal overflow on current viewport (strict mobile check)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(overflow).toBe(false);

    expect(errors).toEqual([]);
  });
});
