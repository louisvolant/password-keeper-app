import { Hono } from 'hono';
import { v4 as uuidv4 } from 'uuid';
import { connectToDatabase } from '@/lib/db';
import { UsersModel, TemporaryContentModel } from '@/lib/userDao';
import { hashPassword, verifyPassword } from '@/lib/password';
import { setSessionCookie, clearSessionCookie } from '@/lib/session';
import { getAuthenticatedUser } from '@/lib/auth';
import { deleteUserVault, getVaultBucket } from '@/lib/vault';
import { logger } from '@/lib/logger';
import type { WorkerEnv } from '@/worker/types';

interface LoginUserDoc {
  supabase_id: string;
  username: string;
  hashed_password: string;
  password_version?: number;
  password_rotation?: number;
}

export const authRoutes = new Hono<{ Bindings: WorkerEnv }>();

authRoutes.post('/api/register', async (c) => {
  const { username, email, password } = await c.req.json<{
    username?: string;
    email?: string;
    password?: string;
  }>();

  if (!username || !email || !password || password.length < 15) {
    return c.json({ error: 'Invalid input' }, 400);
  }

  try {
    await connectToDatabase();

    const existingUser = await UsersModel.findOne({
      $or: [{ username }, { email }],
    });

    if (existingUser) {
      return c.json({ error: 'Username or email already exists' }, 409);
    }

    const { hash: hashedPassword, version: passwordVersion } = await hashPassword(password);
    const createdAt = new Date();
    const userId = uuidv4();

    await UsersModel.create({
      supabase_id: userId,
      username,
      email,
      hashed_password: hashedPassword,
      password_version: passwordVersion,
      created_at: createdAt,
    });

    setSessionCookie(c, { id: userId, username, password_rotation: 1 });
    return c.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Registration error:', error);
    return c.json({ error: 'Server error', details: message }, 500);
  }
});

authRoutes.post('/api/login', async (c) => {
  try {
    await connectToDatabase();
    const { username, password } = await c.req.json<{
      username?: string;
      password?: string;
    }>();

    if (!username || !password) {
      return c.json({ success: false, error: 'Invalid credentials' }, 400);
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const isEmail = emailRegex.test(username);

    // Use `.lean()` so pre-migration accounts without a persisted `password_rotation`
    // keep `undefined` rather than getting schema `default: 1` hydrated in memory,
    // matching `getAuthenticatedUser()` in src/lib/auth.ts.
    const filter = isEmail
      ? { email: { $regex: new RegExp(`^${username}$`, 'i') } }
      : { username: { $regex: new RegExp(`^${username}$`, 'i') } };
    const userData = await UsersModel.findOne(filter).lean<LoginUserDoc>();

    if (!userData) {
      return c.json({ success: false, error: 'Invalid credentials' }, 401);
    }

    const isValidPassword = await verifyPassword(
      userData.hashed_password,
      userData.password_version,
      password
    );

    if (!isValidPassword) {
      return c.json({ success: false, error: 'Invalid credentials' }, 401);
    }

    setSessionCookie(c, {
      id: userData.supabase_id,
      username: userData.username,
      password_rotation: userData.password_rotation ?? undefined,
    });
    return c.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const stack = err instanceof Error ? err.stack : undefined;
    logger.error('Unexpected error in login route:', { message, stack });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

authRoutes.post('/api/logout', (c) => {
  clearSessionCookie(c);
  return c.json({ success: true });
});

authRoutes.post('/api/check-auth', async (c) => {
  try {
    const user = await getAuthenticatedUser(c);
    if (user) {
      return c.json({ success: true, isAuthenticated: true });
    }
    return c.json({ success: false, isAuthenticated: false, error: 'Not authenticated' });
  } catch {
    return c.json({ success: false, isAuthenticated: false, error: 'Not authenticated' }, 500);
  }
});

authRoutes.post('/api/delete_my_account', async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) {
    logger.info('Attempted account deletion without a valid session');
    return c.json({ success: false, error: 'Unauthorized - Please log in first' }, 401);
  }

  const { currentpassword } = await c.req.json<{ currentpassword?: unknown }>();

  if (!currentpassword || typeof currentpassword !== 'string') {
    return c.json({ success: false, error: 'Current password is required' }, 400);
  }

  const isValid = await verifyPassword(user.hashed_password, user.password_version, currentpassword);
  if (!isValid) {
    logger.info('Account deletion rejected: invalid current password', { userId: user.id });
    return c.json({ success: false, error: 'Invalid credentials' }, 401);
  }

  const userId = user.id;

  try {
    await connectToDatabase();
    await TemporaryContentModel.deleteMany({ supabase_user_id: userId });
    const bucket = getVaultBucket(c.env);
    if (bucket) {
      await deleteUserVault(bucket, userId);
    }
    await UsersModel.deleteOne({ supabase_id: userId });

    clearSessionCookie(c);
    return c.json({
      success: true,
      message: 'Account and all associated data successfully deleted',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Account deletion failed:', { message, userId });
    return c.json({ success: false, error: 'Failed to delete account' }, 500);
  }
});
