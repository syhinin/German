import { Hono } from "hono";
import type { AppEnv, AppVariables } from "./types";
import type { HealthPayload } from "../shared/types";
import { authMiddleware, getAuthMode } from "./middleware/auth";
import { ensureSeeded } from "./lib/seed";
import { getTtsUsage } from "./lib/tts-google";
import { todayRoutes } from "./routes/today";
import { sessionRoutes } from "./routes/sessions";
import { voiceRoutes } from "./routes/voice";
import { fsrsRoutes } from "./routes/fsrs";
import { radarRoutes } from "./routes/radar";
import { bridgeRoutes } from "./routes/bridge";
import { fluencyRoutes } from "./routes/fluency";
import { listeningRoutes } from "./routes/listening";
import { podcastRoutes } from "./routes/podcasts";
import { stage3Routes } from "./routes/stage3";
import { familyRoutes } from "./routes/family";
import { monthlyRoutes } from "./routes/monthly";
import { dictionaryRoutes } from "./routes/dictionary";
import { handleScheduledReminder, telegramRoutes } from "./routes/telegram";

const app = new Hono<{ Bindings: AppEnv; Variables: AppVariables }>();

// Security headers (allows Telegram Mini App iframe while blocking arbitrary clickjacking)
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "microphone=(self), camera=(), geolocation=()");
  c.header(
    "Content-Security-Policy",
    "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
  );
});

// Public health check
app.get("/api/health", async (c) => {
  let dbOk = false;
  try {
    await c.env.DB.prepare("SELECT 1 as ok").first();
    dbOk = true;
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "health_db_error",
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  const ttsUsage = dbOk ? await getTtsUsage(c.env.DB) : undefined;

  const payload: HealthPayload = {
    ok: dbOk,
    authMode: getAuthMode(c.env),
    dbOk,
    aiBound: Boolean(c.env.AI),
    googleTtsConfigured: Boolean(c.env.GOOGLE_TTS_API_KEY),
    azureTtsConfigured: Boolean(c.env.AZURE_SPEECH_KEY && c.env.AZURE_SPEECH_REGION),
    telegramConfigured: Boolean(c.env.TELEGRAM_BOT_TOKEN),
    ttsUsage,
    timestamp: new Date().toISOString(),
  };

  return c.json(payload, dbOk ? 200 : 500);
});

// Telegram webhook (verified via TELEGRAM_WEBHOOK_SECRET inside route)
app.route("/", telegramRoutes);

// Protected API middleware: auth + cache isolation headers + idempotent DB seed
app.use("/api/*", async (c, next) => {
  await next();
  c.header("Vary", "X-Telegram-Init-Data, X-App-Pin, Authorization");
  if (!c.res.headers.get("Cache-Control")) {
    c.header("Cache-Control", "no-store, private");
  }
});
app.use("/api/*", authMiddleware);
app.use("/api/*", async (c, next) => {
  await ensureSeeded(c.env.DB);
  await next();
});

// Mount feature routes
app.route("/api", todayRoutes);
app.route("/api", sessionRoutes);
app.route("/api", voiceRoutes);
app.route("/api", fsrsRoutes);
app.route("/api", radarRoutes);
app.route("/api", bridgeRoutes);
app.route("/api", fluencyRoutes);
app.route("/api", listeningRoutes);
app.route("/api", podcastRoutes);
app.route("/api", stage3Routes);
app.route("/api", familyRoutes);
app.route("/api", monthlyRoutes);
app.route("/api", dictionaryRoutes);

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: "unhandled_error",
      path: c.req.path,
      method: c.req.method,
      error: err.message,
    })
  );
  return c.json(
    { error: "Внутрішня помилка сервера. Спробуй ще раз." },
    500
  );
});

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: AppEnv, ctx: ExecutionContext) {
    ctx.waitUntil(handleScheduledReminder(env, controller.cron));
  },
} satisfies ExportedHandler<AppEnv>;
