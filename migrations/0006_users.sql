-- Multi-user support (merged from cf_outlook). Optional: with no rows in
-- users, legacy single-admin login via ADMIN_PASSWORD works unchanged.
-- Existing accounts keep owner_id NULL = owned by the legacy admin;
-- admin-role sessions see all accounts, user-role sessions only their own.
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user',
  disabled      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at    TEXT DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE accounts ADD COLUMN owner_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_accounts_owner ON accounts(owner_id);
