import type { Env } from './types';

/**
 * Idempotent schema bootstrap. Migrations 0001-0006 remain the canonical
 * history for `wrangler d1 migrations apply`, but single-file Worker and
 * one-click deploys may start against an empty D1 with no migration step,
 * so the app creates anything missing on first use. On an existing
 * cf-outlook-email database every statement here is a no-op except the
 * additive users table / accounts.owner_id column (migration 0006).
 */
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, description TEXT DEFAULT '', color TEXT DEFAULT '#111111', created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `INSERT OR IGNORE INTO groups (id, name, description, color) VALUES (1, '默认分组', '默认邮箱分组', '#111111')`,
  `CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, client_id TEXT NOT NULL, refresh_token TEXT NOT NULL, password TEXT DEFAULT '', group_id INTEGER DEFAULT 1, remark TEXT DEFAULT '', status TEXT DEFAULT 'active', last_error TEXT DEFAULT '', last_error_at TEXT, last_sync_at TEXT, owner_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (group_id) REFERENCES groups(id))`,
  `CREATE TABLE IF NOT EXISTS temp_emails (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, source TEXT DEFAULT '', remark TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, color TEXT DEFAULT '#111111', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS account_tags (account_id INTEGER NOT NULL, tag_id INTEGER NOT NULL, PRIMARY KEY (account_id, tag_id), FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE, FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE)`,
  `CREATE INDEX IF NOT EXISTS idx_account_tags_tag ON account_tags(tag_id)`,
  `CREATE TABLE IF NOT EXISTS push_state (account_id INTEGER PRIMARY KEY, last_pushed_at TEXT DEFAULT '', updated_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS account_share_links (account_id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT NOT NULL, identity TEXT NOT NULL, success INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts(ip, identity, created_at)`,
  `CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS idx_accounts_status ON accounts(status)`,
  `CREATE INDEX IF NOT EXISTS idx_accounts_group ON accounts(group_id)`,
  `CREATE INDEX IF NOT EXISTS idx_accounts_owner ON accounts(owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_accounts_updated ON accounts(updated_at)`,
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', disabled INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
];

// Columns added after 0001; ADD COLUMN has no IF NOT EXISTS in SQLite.
const ADD_COLUMNS = [
  `ALTER TABLE accounts ADD COLUMN last_error TEXT DEFAULT ''`,
  `ALTER TABLE accounts ADD COLUMN last_error_at TEXT`,
  `ALTER TABLE accounts ADD COLUMN last_sync_at TEXT`,
  `ALTER TABLE accounts ADD COLUMN owner_id INTEGER`,
];

let ready: Promise<void> | null = null;

export function ensureSchema(env: Env): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await env.DB.batch(STATEMENTS.map((sql) => env.DB.prepare(sql)));
      for (const sql of ADD_COLUMNS) {
        try {
          await env.DB.prepare(sql).run();
        } catch {
          /* column already exists on migrated databases */
        }
      }
    })().catch((err) => {
      ready = null; // allow retry on next request instead of caching failure
      throw err;
    });
  }
  return ready;
}
