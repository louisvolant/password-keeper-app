import crypto from 'crypto';
import axios from 'axios';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { getDb, type UserRow } from '@/lib/db';
import { hashPassword } from '@/lib/password';
import { setSessionCookie } from '@/lib/session';
import {
  OAUTH_STATE_COOKIE_NAME,
  clearOAuthStateCookie,
  codeChallengeS256,
  generateOAuthSession,
  parseOAuthSession,
  safeEqual,
  serializeOAuthSession,
  setOAuthStateCookie,
} from '@/lib/google_oauth';
import { logger } from '@/lib/logger';
import type { WorkerEnv } from '@/worker/types';

export const oauthRoutes = new Hono<{ Bindings: WorkerEnv }>();

// Start the Google OAuth 2.0 authorization-code flow with CSRF state and PKCE S256.
oauthRoutes.get('/api/auth/google', (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return c.json({ error: 'Google sign-in is not configured' }, 501);
  }

  const oauthSession = generateOAuthSession();
  const origin = new URL(c.req.url).origin;
  const redirectUri = `${origin}/api/auth/callback/google`;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'email profile',
    state: oauthSession.state,
    code_challenge: codeChallengeS256(oauthSession.codeVerifier),
    code_challenge_method: 'S256',
  });
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

  setOAuthStateCookie(c, serializeOAuthSession(oauthSession));
  return c.redirect(url, 307);
});

// Finish the Google OAuth 2.0 flow after validating state and PKCE code_verifier.
oauthRoutes.get('/api/auth/callback/google', async (c) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const oauthSession = parseOAuthSession(getCookie(c, OAUTH_STATE_COOKIE_NAME));

  clearOAuthStateCookie(c);

  if (!code) {
    return c.json({ error: 'Missing authorization code' }, 400);
  }

  if (!oauthSession || !state || !safeEqual(oauthSession.state, state)) {
    logger.info('Google OAuth callback rejected: invalid state');
    return c.json({ error: 'Invalid OAuth state' }, 403);
  }

  try {
    const db = await getDb(c.env.DB);
    const origin = new URL(c.req.url).origin;
    const redirectUri = `${origin}/api/auth/callback/google`;

    const tokenParams = new URLSearchParams({
      code,
      client_id: (c.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID) ?? '',
      client_secret: (c.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET) ?? '',
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: oauthSession.codeVerifier,
    });
    const tokenResponse = await axios.post(
      'https://oauth2.googleapis.com/token',
      tokenParams.toString(),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    const { access_token } = tokenResponse.data;

    const userInfo = await axios.get(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      { headers: { Authorization: `Bearer ${access_token}` } }
    );

    const { email } = userInfo.data;
    if (!email || userInfo.data.verified_email === false) {
      return c.json({ error: 'Google account email is not verified' }, 403);
    }

    let userData = await db
      .prepare('SELECT supabase_id, username, password_rotation FROM users WHERE email = ?')
      .bind(email)
      .first<Pick<UserRow, 'supabase_id' | 'username' | 'password_rotation'>>();

    if (!userData) {
      const randomStr = crypto.randomBytes(4).toString('hex');
      const username = `user_${randomStr}`;
      const password = crypto.randomBytes(32).toString('hex');
      const { hash: hashedPassword, version: passwordVersion } = await hashPassword(password);
      const userId = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO users (supabase_id, username, email, hashed_password, password_version, password_rotation, has_vault, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
        )
        .bind(userId, username, email, hashedPassword, passwordVersion, createdAt)
        .run();

      userData = {
        supabase_id: userId,
        username,
        password_rotation: 1,
      };
    }

    setSessionCookie(c, {
      id: userData.supabase_id,
      username: userData.username,
      password_rotation: userData.password_rotation ?? undefined,
    });
    return c.redirect(`${origin}/account`, 307);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const responseData = axios.isAxiosError(error) ? error.response?.data : undefined;
    logger.error('Google OAuth error:', { message, responseData });
    return c.json({ error: 'Authentication failed' }, 500);
  }
});
