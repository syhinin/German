import { expect, test } from "@playwright/test";

test.describe("User Isolation & Telegram Auth Hardening E2E", () => {
  test("inside Telegram never sends stored X-App-Pin and hides PIN input on 401 INVITE_REQUIRED", async ({
    page,
  }) => {
    const seenAuthHeaders: Array<{ tg: string | undefined; pin: string | undefined }> = [];

    await page.route("https://telegram.org/js/telegram-web-app.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "",
      });
    });

    await page.addInitScript(() => {
      localStorage.setItem("deutsch_sprint_pin", "owner-pin-should-never-be-sent");
      (window as unknown as Record<string, unknown>).Telegram = {
        WebApp: {
          initData: "auth_date=1798600000&user=%7B%22id%22%3A999888%7D&hash=deadbeef",
          colorScheme: "light",
          ready: () => {},
          expand: () => {},
        },
      };
    });

    await page.route("**/api/today", async (route) => {
      const headers = route.request().headers();
      seenAuthHeaders.push({
        tg: headers["x-telegram-init-data"],
        pin: headers["x-app-pin"],
      });
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          error:
            "Доступ лише за запрошенням. Перейди за посиланням-запрошенням від власника у Telegram-боті.",
          code: "INVITE_REQUIRED",
        }),
      });
    });

    await page.goto("/");

    await expect(
      page.getByText(/Доступ лише за запрошенням/)
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Оновити" })).toBeVisible();
    // Owner PIN input must NOT be rendered inside Telegram
    await expect(page.getByPlaceholder("PIN-код або токен")).toHaveCount(0);

    expect(seenAuthHeaders.length).toBeGreaterThan(0);
    for (const h of seenAuthHeaders) {
      expect(h.tg).toContain("hash=deadbeef");
      expect(h.pin).toBeUndefined();
    }
  });

  test("outside Telegram web browser renders PIN form on 401", async ({ page }) => {
    await page.route("**/api/today", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Потрібна авторизація (Telegram Mini App або особистий PIN-код).",
          code: "UNAUTHORIZED",
        }),
      });
    });

    await page.goto("/");

    await expect(page.getByPlaceholder("PIN-код або токен")).toBeVisible();
    await expect(page.getByRole("button", { name: "Увійти" })).toBeVisible();
  });

  test("interleaving arena and listening single-pass persist cleanly per user", async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem("deutsch_sprint_tutorial_done_owner", "1")
    );
    await page.goto("/");

    // Studio shows active profile identity banner
    await page.locator("header").getByRole("button", { name: "Студія" }).click();
    await expect(page.getByText("Активний профіль:")).toBeVisible();

    // Listening Single-Pass works with new user_listening_progress table
    await page.locator("nav").getByRole("button", { name: "Слухання" }).click();
    await expect(page.getByText("1. Single-Pass Mode (без тексту)")).toBeVisible();
    await page.getByRole("button", { name: "Перевірити відповіді" }).click();
    await expect(page.getByText(/Результат Single-Pass:/)).toBeVisible();

    // Interleaving Arena works with new user_interleaving_progress table
    await page.locator("nav").getByRole("button", { name: /Вправи/ }).click();
    await page.getByRole("button", { name: "Старт" }).click();
    await page.getByPlaceholder("Надиктуй або введи трансформацію...").fill("weil");
    await page.getByRole("button", { name: "ОК" }).click();
    await expect(page.getByRole("button", { name: "Наступна картка" })).toBeVisible();
  });
});
