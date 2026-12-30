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

test.describe("Monthly Review & Checkpoint E2E", () => {
  test("opens Monthly Mirror from Today and completes 3-step checkpoint end-to-end", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );

    await page.goto("/");
    await expect(page.getByText("Місячний підсумок і чекпоінт")).toBeVisible();
    await page.getByText("Місячний підсумок і чекпоінт").click();

    await expect(page.getByText(/Місячне дзеркало ·/)).toBeVisible();
    await expect(page.getByText(/Топ-5 найвпертіших карток місяця/)).toBeVisible();

    // Check zero horizontal overflow on mobile & desktop
    const overflow1 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(overflow1).toBe(false);

    // Start (or resume if desktop already started it in same local DB)
    const startBtn = page.getByRole("button", { name: "Почати місячний чекпоінт" });
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click();
    }

    await expect(page.getByText(/Крок 1 \(5 хв\)/)).toBeVisible();

    // Submit answer to first drill item
    const drillInput = page.getByPlaceholder("Введи або надиктуй німецькою...").first();
    await drillInput.fill("warten auf");
    await page.getByRole("button", { name: "Перевірити" }).first().click();
    await expect(page.getByText(/Точність:/)).toBeVisible();

    // Step 2: Integration production + verdict
    await expect(page.getByText(/Крок 2 \(8 хв\)/)).toBeVisible();
    const textarea = page
      .getByPlaceholder(/Напиши або надиктуй 4–8 речень німецькою/)
      .first();
    await textarea.fill(
      "Diesen Monat habe ich viel geübt. Ich warte auf einen Termin, gebe dir morgen Bescheid und wir müssen eine Entscheidung treffen."
    );
    await page.getByRole("button", { name: "Завершити і отримати вердикт" }).click();

    await expect(page.getByText(/Крок 3 · Вердикт місяця/)).toBeVisible();
    await expect(page.getByText(/Загальний бал:/)).toBeVisible();
    await expect(page.getByText("Архів місяців")).toBeVisible();

    const overflow2 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(overflow2).toBe(false);

    expect(errors).toEqual([]);
  });
});
