import { Hono } from 'hono';
import { getDb } from '@/lib/db';
import { logger } from '@/lib/logger';
import {
  VAULT_MAX_BYTES,
  buildVaultKey,
  deleteUserVault,
  etagMatches,
  getVaultBucket,
  resolveVaultUser,
  vaultObjectHeaders,
} from '@/lib/vault';
import type { WorkerEnv } from '@/worker/types';

export const vaultRoutes = new Hono<{ Bindings: WorkerEnv }>();

vaultRoutes.get('/api/vault', async (c) => {
  const auth = await resolveVaultUser(c);
  if ('error' in auth) {
    return c.json({ success: false, error: auth.error }, auth.status);
  }

  const bucket = getVaultBucket(c.env);
  if (!bucket) {
    return c.json({ success: false, error: 'Vault storage is not configured' }, 501);
  }

  try {
    const obj = await bucket.get(buildVaultKey(auth.userId));
    if (!obj) {
      return c.json({ success: false, error: 'Vault not found', hasVault: false }, 404);
    }
    return new Response(obj.body as ReadableStream, {
      status: 200,
      headers: vaultObjectHeaders(obj),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    logger.error('Vault download failed:', { message, userId: auth.userId });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

// Hono routes HEAD to GET by default unless explicitly registered before/alongside GET,
// so register HEAD explicitly for KeeWeb revision checks.
vaultRoutes.on('HEAD', '/api/vault', async (c) => {
  const auth = await resolveVaultUser(c);
  if ('error' in auth) {
    return new Response(null, { status: auth.status });
  }

  const bucket = getVaultBucket(c.env);
  if (!bucket) {
    return new Response(null, { status: 501 });
  }

  try {
    const meta = await bucket.head(buildVaultKey(auth.userId));
    if (!meta) {
      return new Response(null, { status: 404 });
    }
    return new Response(null, { status: 200, headers: vaultObjectHeaders(meta) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    logger.error('Vault stat failed:', { message, userId: auth.userId });
    return new Response(null, { status: 500 });
  }
});

vaultRoutes.put('/api/vault', async (c) => {
  const auth = await resolveVaultUser(c);
  if ('error' in auth) {
    return c.json({ success: false, error: auth.error }, auth.status);
  }

  const bucket = getVaultBucket(c.env);
  if (!bucket) {
    return c.json({ success: false, error: 'Vault storage is not configured' }, 501);
  }

  const declaredLength = c.req.header('content-length');
  if (declaredLength && Number(declaredLength) > VAULT_MAX_BYTES) {
    return c.json({ success: false, error: 'Vault file too large' }, 413);
  }

  try {
    const key = buildVaultKey(auth.userId);
    const current = await bucket.head(key);

    const ifMatch = c.req.header('if-match');
    if (ifMatch) {
      if (!current) {
        return c.json({ success: false, error: 'Vault not found (precondition failed)' }, 412);
      }
      if (!etagMatches(ifMatch, current.httpEtag || current.etag)) {
        const currentEtag = current.httpEtag || `"${current.etag}"`;
        return c.json(
          {
            success: false,
            error: 'Vault was modified concurrently',
            etag: currentEtag,
          },
          412,
          { ETag: currentEtag }
        );
      }
    }

    const payload = await c.req.arrayBuffer();
    if (payload.byteLength === 0) {
      return c.json({ success: false, error: 'Empty vault payload' }, 400);
    }
    if (payload.byteLength > VAULT_MAX_BYTES) {
      return c.json({ success: false, error: 'Vault file too large' }, 413);
    }

    const stored = await bucket.put(key, payload, {
      httpMetadata: {
        contentType: 'application/octet-stream',
        cacheControl: 'no-store',
      },
      customMetadata: { userId: auth.userId, updatedAt: new Date().toISOString() },
    });

    const db = await getDb(c.env.DB);
    await db
      .prepare('UPDATE users SET has_vault = 1, vault_last_sync = ? WHERE supabase_id = ?')
      .bind(new Date().toISOString(), auth.userId)
      .run();

    const etag = stored.httpEtag || `"${stored.etag}"`;
    logger.info('Vault saved successfully:', { userId: auth.userId, size: stored.size });
    return c.json(
      {
        success: true,
        hasVault: true,
        etag,
        lastModified: new Date(stored.uploaded).toUTCString(),
        size: stored.size,
      },
      200,
      { ETag: etag }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    logger.error('Vault upload failed:', { message, userId: auth.userId });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

vaultRoutes.delete('/api/vault', async (c) => {
  const auth = await resolveVaultUser(c);
  if ('error' in auth) {
    return c.json({ success: false, error: auth.error }, auth.status);
  }

  const bucket = getVaultBucket(c.env);
  if (!bucket) {
    return c.json({ success: false, error: 'Vault storage is not configured' }, 501);
  }

  try {
    await deleteUserVault(bucket, auth.userId);
    const db = await getDb(c.env.DB);
    await db
      .prepare('UPDATE users SET has_vault = 0, vault_last_sync = NULL WHERE supabase_id = ?')
      .bind(auth.userId)
      .run();
    return c.json({ success: true, hasVault: false });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    logger.error('Vault deletion failed:', { message, userId: auth.userId });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

vaultRoutes.options('/api/vault', () => {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'GET, HEAD, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers':
        'Authorization, Content-Type, Cache-Control, If-Match, If-None-Match, DNT, Keep-Alive, User-Agent, X-Requested-With, Origin, Accept',
      'Access-Control-Expose-Headers': 'ETag, Last-Modified',
      'Access-Control-Max-Age': '1728000',
    },
  });
});

vaultRoutes.get('/api/vault/status', async (c) => {
  try {
    const auth = await resolveVaultUser(c);
    if ('error' in auth) {
      return c.json({ success: false, error: auth.error }, auth.status);
    }

    const bucket = getVaultBucket(c.env);
    if (!bucket) {
      return c.json({ success: false, error: 'Vault storage is not configured' }, 501);
    }

    try {
      const meta = await bucket.head(buildVaultKey(auth.userId));
      if (!meta) {
        return c.json({
          success: true,
          hasVault: false,
          exists: false,
          vaultLastSync: auth.vaultLastSync,
        });
      }
      return c.json({
        success: true,
        hasVault: true,
        exists: true,
        size: meta.size,
        etag: meta.httpEtag || `"${meta.etag}"`,
        lastModified: new Date(meta.uploaded).toUTCString(),
        vaultLastSync: auth.vaultLastSync,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      logger.error('Vault status check failed:', { message, userId: auth.userId });
      return c.json({ success: false, error: 'Internal server error' }, 500);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    logger.error('Vault status setup failed:', { message });
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});
