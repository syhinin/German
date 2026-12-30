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

test.describe("Customizable Per-User Reminders E2E", () => {
  test("toggles, customizes, persists across reload, and restores defaults cleanly", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );

    await page.goto("/");
    await page.locator("header").getByRole("button", { name: "Студія" }).click();

    await expect(page.getByText("Нагадування (Telegram)")).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(overflow).toBe(false);

    // Master & morning toggles default ON
    const morningCheckbox = page
      .locator("label", { hasText: "Ранкові (Картки вголос)" })
      .locator('input[type="checkbox"]');
    await expect(morningCheckbox).toBeChecked();

    // Disable morning & Sunday weekday chip, save
    await morningCheckbox.uncheck();
    const sundayChip = page.getByRole("button", { name: "Нд", exact: true });
    await expect(sundayChip).toHaveAttribute("aria-pressed", "true");
    await sundayChip.click();
    await expect(sundayChip).toHaveAttribute("aria-pressed", "false");

    await page.getByRole("button", { name: "Зберегти нагадування" }).click();
    await expect(page.getByText("Нагадування збережено ✓")).toBeVisible();

    // Reload & verify D1 persistence
    await page.reload();
    await page.locator("header").getByRole("button", { name: "Студія" }).click();
    await expect(morningCheckbox).not.toBeChecked();
    await expect(sundayChip).toHaveAttribute("aria-pressed", "false");

    // Restore defaults so local DB stays clean for other runs
    await morningCheckbox.check();
    await sundayChip.click();
    await page.getByRole("button", { name: "Зберегти нагадування" }).click();
    await expect(page.getByText("Нагадування збережено ✓")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
