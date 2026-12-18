import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [react(), cloudflare()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  environments: {
    ssr: {
      optimizeDeps: {
        include: ['punycode', 'mongoose', 'node-mailjet', 'winston', 'axios'],
      },
    },
  },
  server: {
    port: 3000,
    strictPort: true,
    allowedHosts: ['www.securaised.net', 'localhost', '127.0.0.1'],
  },
  preview: {
    port: 3000,
    strictPort: true,
    allowedHosts: ['www.securaised.net', 'localhost', '127.0.0.1'],
  },
});
