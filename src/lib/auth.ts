// Authenticated-request helper.
//
// The session cookie is stateless; this module is the single place that
// binds it back to the user row in D1 and enforces the password-rotation
// check. A session stays valid only while the user's current
// `password_rotation` matches the value embedded in the cookie, so changing
// or resetting a password immediately revokes every session issued before
// the rotation (e.g. a cookie stolen from a shared computer or malware).

import type { Context } from 'hono';
import { getDb, type UserRow } from '@/lib/db';
import { getSession } from '@/lib/session';
import type { WorkerEnv } from '@/worker/types';

export interface AuthenticatedUser {
  id: string;
  username: string;
  hashed_password: string;
  password_version?: number;
}

/**
 * Compare the persisted user password-rotation counter against the session cookie.
 * Normalizes pre-migration missing counters (`undefined`/`null`) consistently so legacy
 * users remain authenticated until their next rotation while any increment revokes
 * prior cookies.
 */
export function isSessionRotationValid(
  dbRotation: number | null | undefined,
  sessionRotation: number | null | undefined
): boolean {
  return (dbRotation ?? 0) === (sessionRotation ?? 0);
}

export async function getAuthenticatedUser(
  c: Context<{ Bindings: WorkerEnv }>
): Promise<AuthenticatedUser | null> {
  const session = getSession(c);
  if (!session) {
    return null;
  }

  const db = await getDb(c.env.DB);
  const user = await db
    .prepare(
      'SELECT supabase_id, username, hashed_password, password_version, password_rotation FROM users WHERE supabase_id = ?'
    )
    .bind(session.id)
    .first<Pick<UserRow, 'supabase_id' | 'username' | 'hashed_password' | 'password_version' | 'password_rotation'>>();

  if (!user) {
    return null;
  }

  if (!isSessionRotationValid(user.password_rotation, session.password_rotation)) {
    return null;
  }

  return {
    id: user.supabase_id,
    username: user.username,
    hashed_password: user.hashed_password,
    password_version: user.password_version,
  };
}
