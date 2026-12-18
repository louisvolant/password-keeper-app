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
    },
  },
});
