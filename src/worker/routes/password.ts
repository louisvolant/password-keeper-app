import crypto from 'crypto';
import { Hono } from 'hono';
import Mailjet from 'node-mailjet';
import { getDb, type PasswordResetTokenRow, type UserRow } from '@/lib/db';
import { getAuthenticatedUser } from '@/lib/auth';
import { verifyPassword, hashPassword } from '@/lib/password';
import { setSessionCookie } from '@/lib/session';
import { logger } from '@/lib/logger';
import type { WorkerEnv } from '@/worker/types';

const NEW_PASSWORD_MIN_LENGTH = 15;

export const passwordRoutes = new Hono<{ Bindings: WorkerEnv }>();

passwordRoutes.post('/api/password/change', async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) {
    logger.info('Attempted password change without a valid session');
    return c.json({ success: false, error: 'Unauthorized - Please log in first' }, 401);
  }

  const { currentpassword, newpassword } = await c.req.json<{
    currentpassword?: string;
    newpassword?: unknown;
  }>();

  if (!currentpassword || !newpassword) {
    return c.json(
      { success: false, error: 'Current password and new password are required' },
      400
    );
  }

  if (typeof newpassword !== 'string' || newpassword.length < NEW_PASSWORD_MIN_LENGTH) {
    return c.json(
      { success: false, error: `New password must be at least ${NEW_PASSWORD_MIN_LENGTH} characters long` },
      400
    );
  }

  const isValidCurrent = await verifyPassword(user.hashed_password, user.password_version, currentpassword);
  if (!isValidCurrent) {
    logger.info('Password change rejected: invalid current password', { userId: user.id });
    return c.json({ success: false, error: 'Invalid credentials' }, 401);
  }

  try {
    const db = await getDb(c.env.DB);
    const { hash: hashedPassword, version: passwordVersion } = await hashPassword(newpassword);

    const updatedUser = await db
      .prepare(
        `UPDATE users
         SET hashed_password = ?, password_version = ?, password_rotation = COALESCE(password_rotation, 0) + 1
         WHERE supabase_id = ?
         RETURNING password_rotation`
      )
      .bind(hashedPassword, passwordVersion, user.id)
      .first<Pick<UserRow, 'password_rotation'>>();

    if (!updatedUser) {
      logger.info('No user found for update:', user.id);
      return c.json({ success: false, error: 'User not found' }, 404);
    }

    setSessionCookie(c, {
      id: user.id,
      username: user.username,
      password_rotation: updatedUser.password_rotation ?? undefined,
    });
    return c.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const stack = err instanceof Error ? err.stack : undefined;
    logger.error('Unexpected error in changepassword route:', {
      message,
      stack,
      userId: user.id,
    });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

passwordRoutes.post('/api/password/reset/request', async (c) => {
  const { email } = await c.req.json<{ email?: string }>();

  if (!email) {
    return c.json({ success: false, error: 'Email is required' }, 400);
  }

  try {
    const db = await getDb(c.env.DB);
    const user = await db
      .prepare('SELECT supabase_id FROM users WHERE email = ?')
      .bind(email)
      .first<Pick<UserRow, 'supabase_id'>>();

    if (!user) {
      return c.json({ success: true });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const createdAt = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO password_reset_tokens (token, supabase_user_id, expires_at, created_at)
         VALUES (?, ?, ?, ?)`
      )
      .bind(token, user.supabase_id, expiresAt, createdAt)
      .run();

    const baseUrl = new URL(c.req.url).origin;
    const resetUrl = `${baseUrl}/passwordrenew?token=${token}`;

    const apiKey = c.env.MAILJET_API_KEY || process.env.MAILJET_API_KEY;
    const apiSecret = c.env.MAILJET_API_SECRET || process.env.MAILJET_API_SECRET;
    if (apiKey && apiSecret) {
      const mailjet = new Mailjet({ apiKey, apiSecret });
      await mailjet.post('send', { version: 'v3.1' }).request({
        Messages: [{
          From: {
            Email: c.env.MAILJET_SENDER_EMAIL || process.env.MAILJET_SENDER_EMAIL || 'contact@securaised.net',
            Name: 'Your App',
          },
          To: [{ Email: email }],
          Subject: 'Password Reset Request',
          TextPart: `Click this link to reset your password: ${resetUrl}`,
          HTMLPart: `<p>Click <a href="${resetUrl}">here</a> to reset your password. This link expires in 24 hours.</p>`,
        }],
      });
    }

    return c.json({ success: true });
  } catch (err: unknown) {
    logger.error('Error in password reset request:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

passwordRoutes.get('/api/password/reset/verify', async (c) => {
  const token = c.req.query('token');

  if (!token) {
    return c.json({ success: false, error: 'Token is required' }, 400);
  }

  try {
    const db = await getDb(c.env.DB);
    const tokenDoc = await db
      .prepare('SELECT expires_at FROM password_reset_tokens WHERE token = ?')
      .bind(token)
      .first<Pick<PasswordResetTokenRow, 'expires_at'>>();

    if (!tokenDoc || new Date(tokenDoc.expires_at) < new Date()) {
      return c.json({ success: false, error: 'Invalid or expired token' });
    }

    return c.json({ success: true });
  } catch (err: unknown) {
    logger.error('Error verifying reset token:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

passwordRoutes.post('/api/password/reset/reset', async (c) => {
  const { token, newpassword } = await c.req.json<{
    token?: string;
    newpassword?: string;
  }>();

  if (!token || !newpassword) {
    return c.json({ success: false, error: 'Token and new password are required' }, 400);
  }

  try {
    const db = await getDb(c.env.DB);
    const tokenDoc = await db
      .prepare('SELECT supabase_user_id, expires_at FROM password_reset_tokens WHERE token = ?')
      .bind(token)
      .first<Pick<PasswordResetTokenRow, 'supabase_user_id' | 'expires_at'>>();

    if (!tokenDoc || new Date(tokenDoc.expires_at) < new Date()) {
      return c.json({ success: false, error: 'Invalid or expired token' }, 400);
    }

    const { hash: hashedPassword, version: passwordVersion } = await hashPassword(newpassword);

    const updated = await db
      .prepare(
        `UPDATE users
         SET hashed_password = ?, password_version = ?, password_rotation = COALESCE(password_rotation, 0) + 1
         WHERE supabase_id = ?
         RETURNING supabase_id`
      )
      .bind(hashedPassword, passwordVersion, tokenDoc.supabase_user_id)
      .first<Pick<UserRow, 'supabase_id'>>();

    if (!updated) {
      logger.error('Failed to update password: User not found');
      return c.json({ success: false, error: 'Failed to reset password' }, 500);
    }

    await db.prepare('DELETE FROM password_reset_tokens WHERE token = ?').bind(token).run();

    return c.json({ success: true });
  } catch (err: unknown) {
    logger.error('Error in password reset:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});
