import { Hono } from 'hono';

export interface Env {
  ASSETS: Fetcher;
  VAULTS_BUCKET: R2Bucket;
  MONGODB_ATLAS_USERNAME?: string;
  MONGODB_ATLAS_PASSWORD?: string;
  MONGODB_ATLAS_CLUSTER_URL?: string;
  MONGODB_ATLAS_DB_NAME?: string;
  MONGODB_ATLAS_APP_NAME?: string;
  SESSION_COOKIE_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TEMPORARY_CONTENT_ENCRYPTION_KEY?: string;
  MJ_APIKEY_PUBLIC?: string;
  MJ_APIKEY_PRIVATE?: string;
  MJ_SENDER_EMAIL?: string;
  MJ_SENDER_NAME?: string;
  APP_URL?: string;
}

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => c.json({ ok: true }));

app.all('*', async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
