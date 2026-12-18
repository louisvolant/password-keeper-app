import { bindings, defineConfig } from '@cloudflare/config';
import * as entrypoint from './src/worker/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'password-keeper-app',
    compatibilityDate: '2026-09-24',
    compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
    entrypoint,
    domains: ['www.securaised.net'],
    assets: {
      notFoundHandling: 'none',
      runWorkerFirst: [
        '/',
        '/api/*',
        '/robots.txt',
        '/sitemap.xml',
        '/manifest.webmanifest',
      ],
    },
    env: {
      ASSETS: bindings.assets(),
      VAULTS_BUCKET: bindings.r2({ name: 'password-keeper-vaults' }),
      SESSION_COOKIE_KEY: bindings.secret(),
      MONGODB_ATLAS_USERNAME: bindings.secret(),
      MONGODB_ATLAS_PASSWORD: bindings.secret(),
      MONGODB_ATLAS_CLUSTER_URL: bindings.secret(),
      MONGODB_ATLAS_DB_NAME: bindings.secret(),
      MONGODB_ATLAS_APP_NAME: bindings.secret(),
      TEMPORARY_CONTENT_ENCRYPTION_KEY: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      MAILJET_API_KEY: bindings.secret(),
      MAILJET_API_SECRET: bindings.secret(),
      MAILJET_SENDER_EMAIL: bindings.secret(),
    },
  },
});
