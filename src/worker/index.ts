import { Hono } from 'hono';
import { authRoutes } from '@/worker/routes/auth';
import { oauthRoutes } from '@/worker/routes/oauth';
import { passwordRoutes } from '@/worker/routes/password';
import { temporaryRoutes } from '@/worker/routes/temporary';
import { vaultRoutes } from '@/worker/routes/vault';
import { staleRedirectRecoveryResponse } from '@/worker/routes/recovery';
import {
  manifestWebResponse,
  robotsTxtResponse,
  serveSpaRoute,
  sitemapXmlResponse,
} from '@/worker/routes/seo';
import type { WorkerEnv } from '@/worker/types';

const app = new Hono<{ Bindings: WorkerEnv }>();

// Sync Worker string bindings into process.env for Node-compat libraries (Mongoose, etc.)
// and enforce strict anti-caching headers on every /api/* response.
app.use('/api/*', async (c, next) => {
  for (const [key, value] of Object.entries(c.env)) {
    if (typeof value === 'string' && !process.env[key]) {
      process.env[key] = value;
    }
  }
  await next();
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  c.header('CDN-Cache-Control', 'no-store');
  c.header('Cloudflare-CDN-Cache-Control', 'no-store');
});

app.route('/', authRoutes);
app.route('/', oauthRoutes);
app.route('/', passwordRoutes);
app.route('/', temporaryRoutes);
app.route('/', vaultRoutes);

// Legacy removed pages that permanently redirect to home.
app.get('/access-audit', (c) => c.redirect('/', 308));
app.get('/version-history', (c) => c.redirect('/', 308));

// Static SEO & PWA metadata routes with Cloudflare edge caching headers.
app.get('/robots.txt', () => robotsTxtResponse());
app.get('/sitemap.xml', () => sitemapXmlResponse());
app.get('/manifest.webmanifest', () => manifestWebResponse());

// Recovery route for clients holding stale /:path* redirects in cache.
app.get('*', (c, next) => {
  const pathname = new URL(c.req.url).pathname;
  if (pathname.includes(':path') || pathname.includes('%3Apath')) {
    return staleRedirectRecoveryResponse();
  }
  return next();
});

app.get('*', async (c) => {
  const url = new URL(c.req.url);
  // Serve static assets from ASSETS first when not an SPA route.
  if (url.pathname !== '/' && url.pathname.includes('.')) {
    const assetResponse = await c.env.ASSETS.fetch(c.req.raw);
    if (assetResponse.status !== 404) {
      return assetResponse;
    }
  }
  return serveSpaRoute(c);
});

app.all('*', async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
