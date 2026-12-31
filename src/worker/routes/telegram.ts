import { Hono } from "hono";
import type { AppEnv, AppVariables } from "../types";
import type { Phase, UserProfile } from "../../shared/types";
import { timingSafeEqual } from "../middleware/auth";
import {
  getDueCardCount,
  getIsoDateUtc,
  getLatestSessionForDate,
  getUserProfile,
} from "../lib/db-helpers";
import { ensureSeeded, seedNewMember } from "../lib/seed";
import {
  evaluateUserReminders,
  normalizeReminderSettings,
  parseReminderState,
} from "../lib/reminders";

export const telegramRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateInviteCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let raw = "";
  for (let i = 0; i < bytes.length; i++) {
    raw += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return `INV-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function parseInviteCodeFromStart(text: string): string | null {
  const trimmed = text.trim();
  const match = trimmed.match(/^\/start(?:@\S+)?\s+(\S+)/i);
  if (!match) return null;
  const payload = match[1].trim();
  if (/^invite_/i.test(payload)) {
    const code = payload.slice(7).trim();
    if (/^[A-Z0-9_-]{6,32}$/i.test(code)) {
      return code.toUpperCase();
    }
    return null;
  }
  if (/^INV-[A-Z0-9-]{4,24}$/i.test(payload)) {
    return payload.toUpperCase();
  }
  return null;
}

export async function fetchBotUsername(botToken: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; result?: { username?: string } };
    return data.ok && data.result?.username ? data.result.username : null;
  } catch {
    return null;
  }
}

interface TelegramUpdate {
  message?: {
    chat: { id: number };
    from?: { id: number; first_name?: string; last_name?: string; username?: string };
    text?: string;
  };
}

interface InviteTokenRow {
  code: string;
  label: string;
  initial_phase: number;
  max_uses: number;
  uses_count: number;
  expires_at: string;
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

  await ensureSeeded(c.env.DB);
  const chatId = String(msg.chat.id);
  const fromId = msg.from?.id !== undefined ? String(msg.from.id) : "";
  const rawText = (msg.text ?? "").trim();
  const textLower = rawText.toLowerCase();
  const nowIso = new Date().toISOString();

  let activeUserId: string | null = null;

  // 1) Owner recognition via ALLOWED_TELEGRAM_USER_ID
  if (c.env.ALLOWED_TELEGRAM_USER_ID && fromId === c.env.ALLOWED_TELEGRAM_USER_ID) {
    activeUserId = "owner";
    await c.env.DB.prepare(
      "UPDATE user_profile SET telegram_chat_id = ?, telegram_user_id = ?, updated_at = ? WHERE id = 'owner'"
    )
      .bind(chatId, fromId, nowIso)
      .run();
  }

  // 2) Already-registered invited member lookup
  if (!activeUserId && fromId) {
    const existingMember = await c.env.DB.prepare(
      "SELECT id FROM user_profile WHERE telegram_user_id = ?"
    )
      .bind(fromId)
      .first<{ id: string }>();

    if (existingMember) {
      activeUserId = existingMember.id;
      await c.env.DB.prepare(
        "UPDATE user_profile SET telegram_chat_id = ?, updated_at = ? WHERE id = ?"
      )
        .bind(chatId, nowIso, existingMember.id)
        .run();
    }
  }

  // 3) Invite deep-link onboarding: /start invite_<CODE>
  if (!activeUserId && fromId) {
    const inviteCode = parseInviteCodeFromStart(rawText);
    if (inviteCode) {
      const invite = await c.env.DB.prepare(
        "SELECT code, label, initial_phase, max_uses, uses_count, expires_at FROM invite_tokens WHERE code = ?"
      )
        .bind(inviteCode)
        .first<InviteTokenRow>();

      const isExpired =
        !invite || new Date(invite.expires_at).getTime() <= Date.now();
      const isExhausted = !invite || invite.uses_count >= invite.max_uses;

      if (!invite || isExpired || isExhausted) {
        await sendTelegramMessage(
          c.env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Це посилання-запрошення недійсне, прострочене або вже використане. Попроси власника створити нове."
        );
        return c.json({ ok: true });
      }

      const memberId = `tg_${fromId}`;
      const tgName = [msg.from?.first_name, msg.from?.last_name]
        .filter(Boolean)
        .join(" ")
        .trim();
      const displayName = invite.label.trim() || tgName || "Учасник";
      const phase = (
        invite.initial_phase === 1 || invite.initial_phase === 2
          ? invite.initial_phase
          : 0
      ) as Phase;

      await seedNewMember(c.env.DB, {
        userId: memberId,
        displayName,
        phase,
        telegramUserId: fromId,
        telegramChatId: chatId,
      });

      if (invite.uses_count + 1 >= invite.max_uses) {
        await c.env.DB.prepare("DELETE FROM invite_tokens WHERE code = ?")
          .bind(invite.code)
          .run();
      } else {
        await c.env.DB.prepare(
          `UPDATE invite_tokens
           SET uses_count = uses_count + 1, claimed_by_user_id = ?
           WHERE code = ?`
        )
          .bind(memberId, invite.code)
          .run();
      }

      const phaseLabel =
        phase === 0 ? "A2 → B1" : phase === 1 ? "B1 → B2" : "B2 → C1";

      await sendTelegramMessage(
        c.env.TELEGRAM_BOT_TOKEN,
        chatId,
        `Вітаємо, <b>${displayName}</b>! 🎉\n\n` +
          `Твій особистий простір <b>DeutschSprint</b> готовий (стартова фаза: <b>${phaseLabel}</b>).\n` +
          `Усі твої картки FSRS, діалоги, записи монологів і прогрес повністю приватні.\n\n` +
          `Натисни кнопку нижче, щоб розпочати першу сесію!\n` +
          `Команди: /today, /status`,
        c.env.APP_PUBLIC_URL
      );

      // Notify owner if owner chat_id is known
      const ownerRow = await c.env.DB.prepare(
        "SELECT telegram_chat_id FROM user_profile WHERE id = 'owner'"
      ).first<{ telegram_chat_id: string | null }>();
      if (ownerRow?.telegram_chat_id && ownerRow.telegram_chat_id !== chatId) {
        await sendTelegramMessage(
          c.env.TELEGRAM_BOT_TOKEN,
          ownerRow.telegram_chat_id,
          `✅ <b>${displayName}</b> приєднався до DeutschSprint за запрошенням <code>${invite.code}</code> (${phaseLabel}).`
        );
      }

      return c.json({ ok: true });
    }
  }

  // 4) Uninvited stranger
  if (!activeUserId) {
    await sendTelegramMessage(
      c.env.TELEGRAM_BOT_TOKEN,
      chatId,
      "Цей бот приватний. Попроси особисте посилання-запрошення у власника."
    );
    return c.json({ ok: true });
  }

  const [profile, dueCount, session] = await Promise.all([
    getUserProfile(c.env.DB, activeUserId),
    getDueCardCount(c.env.DB, activeUserId),
    getLatestSessionForDate(c.env.DB, activeUserId, getIsoDateUtc()),
  ]);

  let reply: string;
  if (textLower.startsWith("/reminders")) {
    const arg = textLower.replace(/^\/reminders(@\w+)?\s*/, "").trim();
    if (arg === "off" || arg === "stop" || arg === "вимк") {
      const next = normalizeReminderSettings({ enabled: false }, profile.reminders);
      await c.env.DB.prepare(
        "UPDATE user_profile SET reminders_json = ?, updated_at = ? WHERE id = ?"
      )
        .bind(JSON.stringify(next), new Date().toISOString(), activeUserId)
        .run();
      reply =
        `🔕 Усі нагадування для <b>${profile.display_name}</b> вимкнено.\n` +
        `Щоб увімкнути знову: <code>/reminders on</code> або у розділі «Студія».`;
    } else if (arg === "on" || arg === "start" || arg === "увімк") {
      const next = normalizeReminderSettings({ enabled: true }, profile.reminders);
      await c.env.DB.prepare(
        "UPDATE user_profile SET reminders_json = ?, updated_at = ? WHERE id = ?"
      )
        .bind(JSON.stringify(next), new Date().toISOString(), activeUserId)
        .run();
      reply =
        `🔔 Нагадування для <b>${profile.display_name}</b> увімкнено!\n` +
        `Ранок: ${next.morning_enabled ? next.morning_time : "вимк"} · Вечір: ${next.evening_enabled ? next.evening_time : "вимк"} (${next.timezone}).\n` +
        `Детальне налаштування: «Студія → Нагадування».`;
    } else {
      const r = profile.reminders;
      reply =
        `<b>Нагадування (${profile.display_name})</b>\n` +
        `• Статус: ${r.enabled ? "🔔 Увімкнено" : "🔕 Вимкнено"}\n` +
        `• Ранок (Картки): ${r.morning_enabled ? r.morning_time : "вимк"}\n` +
        `• Вечір (Діалог): ${r.evening_enabled ? r.evening_time : "вимк"}\n` +
        `• Місячний підсумок: ${r.monthly_enabled ? `за ${r.monthly_days_before_end} дн. до кінця` : "вимк"}\n` +
        `• Пояс: ${r.timezone}\n\n` +
        `Швидке керування: <code>/reminders on</code> або <code>/reminders off</code>. Точний час і дні — у розділі «Студія».`;
    }
  } else if (textLower.startsWith("/status")) {
    const r = profile.reminders;
    const remLine = r.enabled
      ? `🔔 ${r.morning_enabled ? r.morning_time : "—"} / ${r.evening_enabled ? r.evening_time : "—"} (${r.timezone})`
      : "🔕 вимкнено";
    reply =
      `<b>DeutschSprint — статус (${profile.display_name})</b>\n` +
      `Фаза: ${profile.phase === 0 ? "A2 → B1" : profile.phase === 1 ? "B1 → B2" : "B2 → C1"}\n` +
      `Режим: ${profile.session_mode} хв/день\n` +
      `Карток FSRS до повторення: <b>${dueCount}</b>\n` +
      `Сьогоднішня сесія: ${session?.dialogue_done ? "✅ діалог виконано" : "⏳ ще не пройдена"}\n` +
      `Нагадування: ${remLine}`;
  } else if (textLower.startsWith("/today")) {
    reply =
      `<b>План на сьогодні (${profile.session_mode} хв)</b>\n` +
      `• FSRS вголос: ${dueCount} карток\n` +
      `• Живий діалог + Кімната самовиправлення\n` +
      `• Upgrade → 1 клік у FSRS\n\n` +
      `Натисни кнопку нижче, щоб почати.`;
  } else {
    reply =
      `Привіт, <b>${profile.display_name}</b>! Бот прив’язаний до твого особистого <b>DeutschSprint</b>.\n\n` +
      `Я надсилатиму м’які нагадування для «Сендвіча сну» (їх можна налаштувати або вимкнути у «Студії» чи командою /reminders).\n` +
      `Команди: /today, /status, /reminders`;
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
  _cron: string,
  now: Date = new Date()
): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;

  await ensureSeeded(env.DB);
  const { results: profiles } = await env.DB.prepare(
    `SELECT id, session_mode, telegram_chat_id, reminders_json, reminder_state_json
     FROM user_profile
     WHERE telegram_chat_id IS NOT NULL`
  ).all<{
    id: string;
    session_mode: UserProfile["session_mode"];
    telegram_chat_id: string | null;
    reminders_json?: string;
    reminder_state_json?: string;
  }>();

  if (profiles.length === 0) return;

  for (const profile of profiles) {
    if (!profile.telegram_chat_id) continue;

    const settings = normalizeReminderSettings(profile.reminders_json);
    const state = parseReminderState(profile.reminder_state_json);
    if (!settings.enabled) continue;

    const [dueCount, session] = await Promise.all([
      getDueCardCount(env.DB, profile.id),
      getLatestSessionForDate(env.DB, profile.id, getIsoDateUtc(now)),
    ]);

    const probe = evaluateUserReminders({
      settings,
      state,
      now,
      dueCount,
      fsrsDoneToday: Boolean(session?.fsrs_done),
      dialogueDoneToday: Boolean(session?.dialogue_done),
      monthlyCompleted: false,
    });

    if (!probe.sendMorning && !probe.sendEvening && !probe.sendMonthly) {
      continue;
    }

    let monthlyCompleted = false;
    if (probe.sendMonthly) {
      const mr = await env.DB.prepare(
        "SELECT status FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
      )
        .bind(profile.id, probe.localMonth)
        .first<{ status: string }>();
      monthlyCompleted = mr?.status === "completed";
    }

    const decision = evaluateUserReminders({
      settings,
      state,
      now,
      dueCount,
      fsrsDoneToday: Boolean(session?.fsrs_done),
      dialogueDoneToday: Boolean(session?.dialogue_done),
      monthlyCompleted,
    });

    const nextState = { ...state };
    let stateChanged = false;

    if (decision.sendMorning) {
      const sent = await sendTelegramMessage(
        env.TELEGRAM_BOT_TOKEN,
        profile.telegram_chat_id,
        `Добрий ранок! Час для ранкової частини «Сендвіча сну».\n` +
          `До повторення вголос: <b>${dueCount}</b> карток.\n\n` +
          `Налаштувати або вимкнути: /reminders`,
        env.APP_PUBLIC_URL
      );
      if (sent) {
        nextState.lastMorningDate = decision.localDate;
        stateChanged = true;
      }
    }

    if (decision.sendEvening || decision.sendMonthly) {
      const monthlyNudge = decision.sendMonthly
        ? `📅 Кінець місяця! Можеш пройти <b>15-хвилинний місячний чекпоінт</b> у розділі «Радар → Місячний підсумок».`
        : "";
      const body = decision.sendEvening
        ? `Вечірня сесія (${profile.session_mode === "30" ? "30" : profile.session_mode.split("+")[0]} хв): ` +
          `живий діалог + 3 самовиправлення + Upgrade перед сном.\n` +
          `Після сну нові чанки закріпляться вдвічі краще!` +
          (monthlyNudge ? `\n\n${monthlyNudge}` : "")
        : monthlyNudge;

      const sent = await sendTelegramMessage(
        env.TELEGRAM_BOT_TOKEN,
        profile.telegram_chat_id,
        `${body}\n\nНалаштувати або вимкнути: /reminders`,
        env.APP_PUBLIC_URL
      );
      if (sent) {
        if (decision.sendEvening) nextState.lastEveningDate = decision.localDate;
        if (decision.sendMonthly) nextState.lastMonthlyMonth = decision.localMonth;
        stateChanged = true;
      }
    }

    if (stateChanged) {
      await env.DB.prepare(
        "UPDATE user_profile SET reminder_state_json = ? WHERE id = ?"
      )
        .bind(JSON.stringify(nextState), profile.id)
        .run();
    }
  }
}
