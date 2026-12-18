import crypto from 'crypto';
import { Hono } from 'hono';
import Mailjet from 'node-mailjet';
import { connectToDatabase } from '@/lib/db';
import { getAuthenticatedUser } from '@/lib/auth';
import { PasswordResetTokensModel, UsersModel } from '@/lib/userDao';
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
    await connectToDatabase();
    const { hash: hashedPassword, version: passwordVersion } = await hashPassword(newpassword);

    const updatedUser = await UsersModel.findOneAndUpdate(
      { supabase_id: user.id },
      {
        hashed_password: hashedPassword,
        password_version: passwordVersion,
        $inc: { password_rotation: 1 },
      },
      { new: true }
    );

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
    await connectToDatabase();
    const user = await UsersModel.findOne({ email });

    if (!user) {
      return c.json({ success: true });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await PasswordResetTokensModel.findOneAndUpdate(
      { supabase_user_id: user.supabase_id, token },
      {
        supabase_user_id: user.supabase_id,
        token,
        expires_at: expiresAt,
        created_at: new Date(),
      },
      { upsert: true, new: true }
    );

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
    await connectToDatabase();
    const tokenDoc = await PasswordResetTokensModel.findOne({ token });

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
    await connectToDatabase();
    const tokenDoc = await PasswordResetTokensModel.findOne({ token });

    if (!tokenDoc || new Date(tokenDoc.expires_at) < new Date()) {
      return c.json({ success: false, error: 'Invalid or expired token' }, 400);
    }

    const { hash: hashedPassword, version: passwordVersion } = await hashPassword(newpassword);

    const userUpdate = await UsersModel.findOneAndUpdate(
      { supabase_id: tokenDoc.supabase_user_id },
      { hashed_password: hashedPassword, password_version: passwordVersion },
      { new: true }
    );

    if (!userUpdate) {
      logger.error('Failed to update password: User not found');
      return c.json({ success: false, error: 'Failed to reset password' }, 500);
    }

    await PasswordResetTokensModel.deleteOne({ token });

    return c.json({ success: true });
  } catch (err: unknown) {
    logger.error('Error in password reset:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});
