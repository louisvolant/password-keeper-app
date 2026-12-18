CREATE TABLE IF NOT EXISTS users (
  supabase_id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  hashed_password TEXT NOT NULL,
  password_version INTEGER NOT NULL DEFAULT 1,
  password_rotation INTEGER NOT NULL DEFAULT 1,
  has_vault INTEGER NOT NULL DEFAULT 0,
  vault_last_sync TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token TEXT PRIMARY KEY,
  supabase_user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user
  ON password_reset_tokens(supabase_user_id);

CREATE TABLE IF NOT EXISTS temporary_content (
  identifier TEXT PRIMARY KEY,
  supabase_user_id TEXT NOT NULL,
  hashed_password TEXT,
  max_date TEXT NOT NULL,
  encrypted_content TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  strategy TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_temporary_content_user
  ON temporary_content(supabase_user_id);
