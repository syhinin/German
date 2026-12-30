export interface OptionalSecrets {
  APP_ACCESS_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  ALLOWED_TELEGRAM_USER_ID?: string;
  APP_PUBLIC_URL?: string;
  GOOGLE_TTS_API_KEY?: string;
  AZURE_SPEECH_KEY?: string;
  AZURE_SPEECH_REGION?: string;
  AUDIO_BUCKET?: R2Bucket;
}

export type AppEnv = Env & OptionalSecrets;

export interface AppVariables {
  authMode: "telegram-or-pin" | "pin" | "telegram" | "open-dev";
  authenticatedVia: "telegram" | "pin" | "open-dev";
  telegramUserId?: string;
  userId: string;
  userRole: "owner" | "member";
}
