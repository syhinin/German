import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type {
  FamilyInvite,
  FamilyMemberSummary,
  FamilyPayload,
  Phase,
} from "../../shared/types";
import { getIsoDateUtc } from "../lib/db-helpers";
import { fetchBotUsername, generateInviteCode } from "./telegram";

export const familyRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

const OWNER_ONLY_ERROR = "Керування учасниками доступне лише власнику.";

function buildDeepLink(botUsername: string | null, code: string): string | null {
  if (!botUsername) return null;
  return `https://t.me/${botUsername}?start=invite_${code}`;
}

interface RawMemberRow {
  id: string;
  display_name: string;
  role: string;
  phase: number;
  telegram_user_id: string | null;
  telegram_chat_id: string | null;
  updated_at: string;
}

interface RawInviteRow {
  code: string;
  label: string;
  initial_phase: number;
  max_uses: number;
  uses_count: number;
  claimed_by_user_id: string | null;
  expires_at: string;
  created_at: string;
}

familyRoutes.get("/family", async (c) => {
  if (c.get("userRole") !== "owner") {
    return c.json({ error: OWNER_ONLY_ERROR }, 403);
  }

  const db = c.env.DB;
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400 * 1000);
  const weekStartDate = getIsoDateUtc(sevenDaysAgo);

  // Purge already-exhausted single-use invites so accepted members never duplicate in the invite list
  await db.prepare("DELETE FROM invite_tokens WHERE uses_count >= max_uses").run();

  const [
    botUsername,
    { results: memberRows },
    { results: cardCounts },
    { results: sessionCounts },
    { results: inviteRows },
  ] = await Promise.all([
    c.env.TELEGRAM_BOT_TOKEN
      ? fetchBotUsername(c.env.TELEGRAM_BOT_TOKEN)
      : Promise.resolve(null),
    db
      .prepare(
        `SELECT id, display_name, role, phase, telegram_user_id, telegram_chat_id, updated_at
         FROM user_profile
         ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, updated_at DESC`
      )
      .all<RawMemberRow>(),
    db
      .prepare("SELECT user_id, COUNT(*) as cnt FROM fsrs_cards GROUP BY user_id")
      .all<{ user_id: string; cnt: number }>(),
    db
      .prepare(
        `SELECT user_id, COUNT(DISTINCT session_date) as cnt
         FROM sessions
         WHERE session_date >= ?
           AND (status = 'completed' OR (dialogue_done = 1 AND repair_done = 1) OR fsrs_done = 1)
         GROUP BY user_id`
      )
      .bind(weekStartDate)
      .all<{ user_id: string; cnt: number }>(),
    db
      .prepare(
        `SELECT code, label, initial_phase, max_uses, uses_count, claimed_by_user_id, expires_at, created_at
         FROM invite_tokens
         WHERE uses_count < max_uses
         ORDER BY created_at DESC
         LIMIT 30`
      )
      .all<RawInviteRow>(),
  ]);

  const cardMap = new Map(cardCounts.map((r) => [r.user_id, r.cnt]));
  const sessionMap = new Map(sessionCounts.map((r) => [r.user_id, r.cnt]));

  const members: FamilyMemberSummary[] = memberRows.map((m) => ({
    id: m.id,
    display_name: m.display_name || (m.id === "owner" ? "Власник" : "Учасник"),
    role: m.role === "owner" ? "owner" : "member",
    phase: m.phase as Phase,
    telegram_connected: Boolean(m.telegram_user_id || m.telegram_chat_id),
    cards_count: cardMap.get(m.id) ?? 0,
    sessions_7d: sessionMap.get(m.id) ?? 0,
    updated_at: m.updated_at,
  }));

  const invites: FamilyInvite[] = inviteRows.map((inv) => ({
    code: inv.code,
    label: inv.label,
    initial_phase: inv.initial_phase as Phase,
    max_uses: inv.max_uses,
    uses_count: inv.uses_count,
    claimed_by_user_id: inv.claimed_by_user_id,
    expires_at: inv.expires_at,
    created_at: inv.created_at,
    deep_link: buildDeepLink(botUsername, inv.code),
  }));

  const payload: FamilyPayload = {
    botUsername,
    members,
    invites,
  };
  return c.json(payload);
});

const CreateInviteSchema = z.object({
  label: z.string().min(1).max(50),
  initialPhase: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(0),
  maxUses: z.number().int().min(1).max(5).default(1),
  expiresDays: z.number().int().min(1).max(30).default(7),
});

familyRoutes.post("/family/invites", async (c) => {
  if (c.get("userRole") !== "owner") {
    return c.json({ error: OWNER_ONLY_ERROR }, 403);
  }

  const parsed = CreateInviteSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "Вкажи ім’я учасника та коректні параметри запрошення." },
      400
    );
  }

  const code = generateInviteCode();
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + parsed.data.expiresDays * 86400 * 1000
  ).toISOString();
  const createdAt = now.toISOString();

  await c.env.DB.prepare(
    `INSERT INTO invite_tokens
     (code, label, initial_phase, created_by, max_uses, uses_count, expires_at, created_at)
     VALUES (?, ?, ?, 'owner', ?, 0, ?, ?)`
  )
    .bind(
      code,
      parsed.data.label.trim(),
      parsed.data.initialPhase,
      parsed.data.maxUses,
      expiresAt,
      createdAt
    )
    .run();

  const botUsername = c.env.TELEGRAM_BOT_TOKEN
    ? await fetchBotUsername(c.env.TELEGRAM_BOT_TOKEN)
    : null;

  const invite: FamilyInvite = {
    code,
    label: parsed.data.label.trim(),
    initial_phase: parsed.data.initialPhase,
    max_uses: parsed.data.maxUses,
    uses_count: 0,
    claimed_by_user_id: null,
    expires_at: expiresAt,
    created_at: createdAt,
    deep_link: buildDeepLink(botUsername, code),
  };

  return c.json({ invite }, 201);
});

familyRoutes.delete("/family/invites/:code", async (c) => {
  if (c.get("userRole") !== "owner") {
    return c.json({ error: OWNER_ONLY_ERROR }, 403);
  }

  const code = c.req.param("code").toUpperCase();
  await c.env.DB.prepare("DELETE FROM invite_tokens WHERE code = ?")
    .bind(code)
    .run();

  return c.json({ ok: true });
});

familyRoutes.delete("/family/members/:id", async (c) => {
  if (c.get("userRole") !== "owner") {
    return c.json({ error: OWNER_ONLY_ERROR }, 403);
  }

  const memberId = c.req.param("id");
  if (!memberId || memberId === "owner") {
    return c.json({ error: "Неможливо видалити акаунт власника." }, 400);
  }

  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM fsrs_review_logs WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM fsrs_cards WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM fossilization_patterns WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM fluency_recordings WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM audio_blobs WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM daily_podcasts WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM writing_submissions WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM exam_simulations WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM monthly_reviews WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM user_listening_progress WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM user_interleaving_progress WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM user_scenario_usage WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM content_packs WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM scenarios WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM listening_clips WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM interleaving_items WHERE user_id = ?").bind(memberId),
    db.prepare("DELETE FROM user_profile WHERE id = ? AND role != 'owner'").bind(memberId),
  ]);

  return c.json({ ok: true });
});
