import { Hono } from 'hono';
import { v4 as uuidv4 } from 'uuid';
import { connectToDatabase } from '@/lib/db';
import { getAuthenticatedUser } from '@/lib/auth';
import { TemporaryContentModel } from '@/lib/userDao';
import { hashContentPassword, verifyContentPassword } from '@/lib/password';
import { openTemporaryContent, sealTemporaryContent } from '@/lib/temporary_content_crypto';
import { logger } from '@/lib/logger';
import type { WorkerEnv } from '@/worker/types';

const CONTENT_MAX_BYTES = 256 * 1024;
const CONTENT_PASSWORD_MIN_LENGTH = 8;

export const temporaryRoutes = new Hono<{ Bindings: WorkerEnv }>();

temporaryRoutes.post('/api/savetemporarycontent', async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) {
    logger.info('Unauthorized access attempt to temporary content');
    return c.json({ success: false, error: 'Unauthorized - Please log in' }, 401);
  }

  const { strategy, max_date, password, content } = await c.req.json<{
    strategy?: string;
    max_date?: string;
    password?: unknown;
    content?: unknown;
  }>();

  if (
    !strategy ||
    !max_date ||
    !content ||
    !['oneread', 'multipleread'].includes(strategy) ||
    typeof content !== 'string' ||
    content.length === 0 ||
    Buffer.byteLength(content, 'utf8') > CONTENT_MAX_BYTES
  ) {
    return c.json({ success: false, error: 'Invalid input' }, 400);
  }

  if (password !== null && password !== undefined) {
    if (typeof password !== 'string' || password.length < CONTENT_PASSWORD_MIN_LENGTH) {
      return c.json({ success: false, error: 'Invalid password' }, 400);
    }
  }

  const expiresAt = new Date(max_date);
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    return c.json({ success: false, error: 'Invalid expiration date' }, 400);
  }

  try {
    await connectToDatabase();
    const identifier = uuidv4();
    const hashedPassword = password ? await hashContentPassword(password) : null;
    const sealed = sealTemporaryContent(content);

    const newContent = await TemporaryContentModel.create({
      supabase_user_id: user.id.toString(),
      identifier,
      hashed_password: hashedPassword,
      max_date: expiresAt,
      encrypted_content: sealed.encryptedContent,
      iv: sealed.iv,
      auth_tag: sealed.authTag,
      strategy,
      created_at: new Date(),
    });

    return c.json({ success: true, identifier: newContent.identifier });
  } catch (err: unknown) {
    logger.error('Unexpected error:', err);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

temporaryRoutes.get('/api/gettemporarycontent', async (c) => {
  const identifier = c.req.query('identifier');
  const password = c.req.query('password');

  if (!identifier) {
    return c.json({ success: false, error: 'Identifier is required' }, 400);
  }

  try {
    await connectToDatabase();
    const content = await TemporaryContentModel.findOne({ identifier });

    if (!content) {
      logger.info('Content not found or expired:', { identifier });
      return c.json({ success: false, error: 'Content not found or expired' }, 404);
    }

    const now = new Date();
    if (new Date(content.max_date) < now) {
      await TemporaryContentModel.deleteOne({ identifier });
      logger.info('Expired content deleted:', { identifier });
      return c.json({ success: false, error: 'Content has expired' }, 410);
    }

    if (content.hashed_password) {
      if (!password) {
        return c.json({ success: false, error: 'Password required' }, 403);
      }
      const isValid = await verifyContentPassword(content.hashed_password, password);
      if (!isValid) {
        return c.json({ success: false, error: 'Invalid password' }, 403);
      }
    }

    if (!content.encrypted_content || !content.auth_tag || !content.iv) {
      await TemporaryContentModel.deleteOne({ identifier });
      logger.info('Unreadable legacy content purged:', { identifier });
      return c.json({ success: false, error: 'Content has expired' }, 410);
    }

    const plaintext = openTemporaryContent({
      encryptedContent: content.encrypted_content,
      iv: content.iv,
      authTag: content.auth_tag,
    });

    if (content.strategy === 'oneread') {
      await TemporaryContentModel.deleteOne({ identifier });
      logger.info('One-read content deleted after access:', { identifier });
    }

    return c.json({ success: true, content: plaintext });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const stack = err instanceof Error ? err.stack : undefined;
    logger.error('Error in gettemporarycontent:', {
      message,
      stack,
      identifier,
    });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

temporaryRoutes.get('/api/getusertemporarycontent', async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) {
    logger.info('Unauthorized access attempt to temporary content');
    return c.json({ success: false, error: 'Unauthorized - Please log in' }, 401);
  }

  try {
    await connectToDatabase();
    const contents = await TemporaryContentModel.find(
      { supabase_user_id: user.id.toString() },
      'identifier max_date'
    );

    const links = contents.map((item) => ({
      identifier: item.identifier,
      max_date: item.max_date,
    }));

    logger.info('User temporary content fetched successfully:', {
      userId: user.id,
      linkCount: links.length,
    });
    return c.json({ success: true, links });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const stack = err instanceof Error ? err.stack : undefined;
    logger.error('Unexpected error in getusertemporarycontent:', {
      message,
      stack,
      userId: user.id,
    });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

temporaryRoutes.post('/api/deleteusertemporarycontent', async (c) => {
  const user = await getAuthenticatedUser(c);
  if (!user) {
    logger.info('Unauthorized access attempt to temporary content');
    return c.json({ success: false, error: 'Unauthorized - Please log in' }, 401);
  }

  const { identifier } = await c.req.json<{ identifier?: string }>();

  if (!identifier) {
    logger.info('Missing identifier in deleteusertemporarycontent');
    return c.json({ success: false, error: 'Identifier is required' }, 400);
  }

  try {
    await connectToDatabase();
    const result = await TemporaryContentModel.deleteOne({
      identifier,
      supabase_user_id: user.id.toString(),
    });

    if (result.deletedCount === 0) {
      logger.info('Content not found or unauthorized deletion attempt:', {
        identifier,
        userId: user.id,
      });
      return c.json({ success: false, error: 'Content not found or unauthorized' }, 404);
    }

    logger.info('Temporary content deleted successfully:', {
      identifier,
      userId: user.id,
    });
    return c.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const stack = err instanceof Error ? err.stack : undefined;
    logger.error('Unexpected error in deleteusertemporarycontent:', {
      message,
      stack,
      userId: user.id,
    });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});
