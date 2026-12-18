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
      DB: bindings.d1({
        id: '49ae9888-4dc7-4b7f-aee7-28f5e5f96968',
        name: 'password-keeper-d1',
      }),
      VAULTS_BUCKET: bindings.r2({ name: 'password-keeper-vaults' }),
      SESSION_COOKIE_KEY: bindings.secret(),
      TEMPORARY_CONTENT_ENCRYPTION_KEY: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      MAILJET_API_KEY: bindings.secret(),
      MAILJET_API_SECRET: bindings.secret(),
      MAILJET_SENDER_EMAIL: bindings.secret(),
    },
  },
});
