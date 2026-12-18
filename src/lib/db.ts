// Cloudflare D1 database helpers and lazy schema initialization.

const initializedDbs = new WeakSet<D1Database>();

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    supabase_id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    hashed_password TEXT NOT NULL,
    password_version INTEGER NOT NULL DEFAULT 1,
    password_rotation INTEGER NOT NULL DEFAULT 1,
    has_vault INTEGER NOT NULL DEFAULT 0,
    vault_last_sync TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token TEXT PRIMARY KEY,
    supabase_user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(supabase_user_id)`,
  `CREATE TABLE IF NOT EXISTS temporary_content (
    identifier TEXT PRIMARY KEY,
    supabase_user_id TEXT NOT NULL,
    hashed_password TEXT,
    max_date TEXT NOT NULL,
    encrypted_content TEXT NOT NULL,
    iv TEXT NOT NULL,
    auth_tag TEXT NOT NULL,
    strategy TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_temporary_content_user ON temporary_content(supabase_user_id)`,
];

/** Ensure D1 tables exist once per Worker isolate for the given DB binding. */
export async function getDb(db: D1Database): Promise<D1Database> {
  if (!initializedDbs.has(db)) {
    await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
    initializedDbs.add(db);
  }
  return db;
}

export interface UserRow {
  supabase_id: string;
  username: string;
  email: string;
  hashed_password: string;
  password_version: number;
  password_rotation: number | null;
  has_vault: number;
  vault_last_sync: string | null;
  created_at: string;
}

export interface TemporaryContentRow {
  identifier: string;
  supabase_user_id: string;
  hashed_password: string | null;
  max_date: string;
  encrypted_content: string;
  iv: string;
  auth_tag: string;
  strategy: string;
  created_at: string;
}

export interface PasswordResetTokenRow {
  token: string;
  supabase_user_id: string;
  expires_at: string;
  created_at: string;
}
