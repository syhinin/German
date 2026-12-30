import { Hono } from "hono";
import type { AppEnv, AppVariables } from "../types";
import { timingSafeEqual } from "../middleware/auth";
import {
  getDueCardCount,
  getIsoDateUtc,
  getLatestSessionForDate,
  getOwnerProfile,
} from "../lib/db-helpers";
import { ensureSeeded } from "../lib/seed";

export const telegramRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

interface TelegramUpdate {
  message?: {
    chat: { id: number };
    from?: { id: number; first_name?: string };
    text?: string;
  };
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string | number,
  text: string,
  appUrl?: string
): Promise<boolean> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
  };
  if (appUrl && appUrl.startsWith("https://")) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text: "Відкрити DeutschSprint",
            web_app: { url: appUrl },
          },
        ],
      ],
    };
  }

  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    console.error(
      JSON.stringify({ event: "telegram_send_failed", status: res.status })
    );
    return false;
  }
  return true;
}

export async function sendTelegramAudio(
  botToken: string,
  chatId: string | number,
  audioBytes: Uint8Array,
  filename: string,
  caption: string,
  title: string
): Promise<boolean> {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption.slice(0, 1000));
  form.append("parse_mode", "HTML");
  form.append("title", title.slice(0, 80));
  form.append("performer", "DeutschSprint i+1");
  form.append(
    "audio",
    new Blob([audioBytes.buffer as ArrayBuffer], { type: "audio/mpeg" }),
    filename
  );

  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendAudio`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    console.error(
      JSON.stringify({ event: "telegram_send_audio_failed", status: res.status })
    );
    return false;
  }
  return true;
}

telegramRoutes.post("/webhook/telegram", async (c) => {
  if (!c.env.TELEGRAM_BOT_TOKEN) {
    return c.json({ ok: true, skipped: "no_bot_token" });
  }

  // Fail-closed: never accept Telegram webhook updates without a configured secret token
  if (!c.env.TELEGRAM_WEBHOOK_SECRET) {
    console.error(
      JSON.stringify({
        event: "telegram_webhook_missing_secret",
      })
    );
    return c.json({ error: "Webhook secret is not configured" }, 503);
  }

  const secretHeader = c.req.header("X-Telegram-Bot-Api-Secret-Token") ?? "";
  const ok = await timingSafeEqual(secretHeader, c.env.TELEGRAM_WEBHOOK_SECRET);
  if (!ok) {
    return c.json({ error: "Forbidden" }, 403);
  }

  const update = (await c.req.json().catch(() => null)) as TelegramUpdate | null;
  const msg = update?.message;
  if (!msg?.chat?.id) {
    return c.json({ ok: true });
  }

  // Enforce single-owner security if ALLOWED_TELEGRAM_USER_ID is set
  const fromId = msg.from?.id !== undefined ? String(msg.from.id) : undefined;
  if (c.env.ALLOWED_TELEGRAM_USER_ID && fromId !== c.env.ALLOWED_TELEGRAM_USER_ID) {
    await sendTelegramMessage(
      c.env.TELEGRAM_BOT_TOKEN,
      msg.chat.id,
      "Цей бот приватний і налаштований для особистого використання."
    );
    return c.json({ ok: true });
  }

  await ensureSeeded(c.env.DB);
  const chatId = String(msg.chat.id);
  await c.env.DB.prepare(
    "UPDATE user_profile SET telegram_chat_id = ?, updated_at = ? WHERE id = 'owner'"
  )
    .bind(chatId, new Date().toISOString())
    .run();

  const text = (msg.text ?? "").trim().toLowerCase();
  const [profile, dueCount, session] = await Promise.all([
    getOwnerProfile(c.env.DB),
    getDueCardCount(c.env.DB),
    getLatestSessionForDate(c.env.DB, getIsoDateUtc()),
  ]);

  let reply: string;
  if (text.startsWith("/status")) {
    reply =
      `<b>DeutschSprint — твій статус</b>\n` +
      `Фаза: ${profile.phase === 0 ? "A2 → B1" : profile.phase === 1 ? "B1 → B2" : "B2 → C1"}\n` +
      `Режим: ${profile.session_mode} хв/день\n` +
      `Карток FSRS до повторення: <b>${dueCount}</b>\n` +
      `Сьогоднішня сесія: ${session?.dialogue_done ? "✅ діалог виконано" : "⏳ ще не пройдена"}`;
  } else if (text.startsWith("/today")) {
    reply =
      `<b>План на сьогодні (${profile.session_mode} хв)</b>\n` +
      `• FSRS вголос: ${dueCount} карток\n` +
      `• Живий діалог + Кімната самовиправлення\n` +
      `• Upgrade → 1 клік у FSRS\n\n` +
      `Натисни кнопку нижче, щоб почати.`;
  } else {
    reply =
      `Привіт! Бот прив’язаний до твого особистого <b>DeutschSprint</b>.\n\n` +
      `Я надсилатиму м’які нагадування для «Сендвіча сну» (вечір — діалог, ранок — FSRS вголос).\n` +
      `Команди: /today, /status`;
  }

  await sendTelegramMessage(
    c.env.TELEGRAM_BOT_TOKEN,
    chatId,
    reply,
    c.env.APP_PUBLIC_URL
  );
  return c.json({ ok: true });
});

export async function handleScheduledReminder(
  env: AppEnv,
  cron: string
): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;

  await ensureSeeded(env.DB);
  const profile = await getOwnerProfile(env.DB);
  if (!profile.telegram_chat_id) return;

  const todayDate = getIsoDateUtc();
  const [dueCount, session] = await Promise.all([
    getDueCardCount(env.DB),
    getLatestSessionForDate(env.DB, todayDate),
  ]);

  const isMorning = cron.includes(" 7 ") || cron.startsWith("0 7");

  if (isMorning) {
    if (dueCount === 0 && session?.fsrs_done) return;
    await sendTelegramMessage(
      env.TELEGRAM_BOT_TOKEN,
      profile.telegram_chat_id,
      `Добрий ранок! Час для ранкової частини «Сендвіча сну» (10 хв).\n` +
        `До повторення вголос: <b>${dueCount}</b> карток FSRS.`,
      env.APP_PUBLIC_URL
    );
  } else {
    if (session?.dialogue_done) return;
    await sendTelegramMessage(
      env.TELEGRAM_BOT_TOKEN,
      profile.telegram_chat_id,
      `Вечірня сесія (${profile.session_mode === "30" ? "30" : profile.session_mode.split("+")[0]} хв): ` +
        `живий діалог + 3 самовиправлення + Upgrade перед сном.\n` +
        `Після сну нові чанки закріпляться вдвічі краще!`,
      env.APP_PUBLIC_URL
    );
  }
}
