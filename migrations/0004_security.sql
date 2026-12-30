-- Security hardening: D1-backed brute-force lockout for PIN authentication

CREATE TABLE IF NOT EXISTS auth_lockouts (
  ip_hash TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);
