-- Per-user optional & customizable Telegram reminder preferences and dedup state
ALTER TABLE user_profile ADD COLUMN reminders_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE user_profile ADD COLUMN reminder_state_json TEXT NOT NULL DEFAULT '{}';
