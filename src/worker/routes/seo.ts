import type { Context } from 'hono';
import type { WorkerEnv } from '@/worker/types';

const SITE_URL = 'https://www.securaised.net';

const EDGE_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=0, s-maxage=86400, must-revalidate',
  'CDN-Cache-Control': 'public, max-age=86400, stale-while-revalidate=3600',
  'Cloudflare-CDN-Cache-Control': 'public, max-age=86400, stale-while-revalidate=3600',
};

interface RouteSeoConfig {
  title: string;
  description?: string;
  canonical?: string;
  noindex?: boolean;
  edgeCache?: boolean;
}

const STATIC_ROUTES: Record<string, RouteSeoConfig> = {
  '/': {
    title: 'Securaised - Secure Password Keeper & Secret Sharing',
    description:
      'Store passwords in an AES-256 encrypted vault and share self-destructing secret links. Zero-knowledge, encrypted client-side.',
    canonical: SITE_URL,
    edgeCache: true,
  },
  '/confidentiality-rules': {
    title: 'Confidentiality Rules',
    description: 'How Securaised handles your data: encryption, storage and privacy rules.',
    canonical: `${SITE_URL}/confidentiality-rules`,
    edgeCache: true,
  },
  '/general-conditions': {
    title: 'General Conditions',
    description: 'Terms and conditions for using the Securaised application.',
    canonical: `${SITE_URL}/general-conditions`,
    edgeCache: true,
  },
  '/passwordlost': {
    title: 'Forgot Password',
    description: 'Request a password reset link for your Securaised account.',
    canonical: `${SITE_URL}/passwordlost`,
    edgeCache: true,
  },
  '/temporarycontent': {
    title: 'Temporary Link',
    noindex: true,
    edgeCache: true,
  },
  '/account': {
    title: 'My Account',
    noindex: true,
  },
  '/passwordchange': {
    title: 'Change Password',
    noindex: true,
  },
  '/passwordrenew': {
    title: 'Reset Password',
    description: 'Reset your account password',
    noindex: true,
  },
  '/securecontent': {
    title: 'Secure Vault',
    noindex: true,
  },
};

function resolveRouteSeo(pathname: string): RouteSeoConfig | null {
  if (STATIC_ROUTES[pathname]) {
    return STATIC_ROUTES[pathname];
  }
  if (pathname.startsWith('/securelinkview/') && pathname.length > '/securelinkview/'.length) {
    return {
      title: 'Secure Link',
      noindex: true,
    };
  }
  return null;
}

export function robotsTxtResponse(): Response {
  const body = [
    'User-Agent: *',
    'Allow: /',
    'Disallow: /account',
    'Disallow: /passwordchange',
    'Disallow: /passwordrenew',
    'Disallow: /securecontent',
    'Disallow: /securelinkview',
    'Disallow: /temporarycontent',
    '',
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    '',
  ].join('\n');

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      ...EDGE_CACHE_HEADERS,
    },
  });
}

export function sitemapXmlResponse(): Response {
  const urls = [
    SITE_URL,
    `${SITE_URL}/confidentiality-rules`,
    `${SITE_URL}/general-conditions`,
    `${SITE_URL}/passwordlost`,
  ];
  const entries = urls.map((loc) => `  <url>\n    <loc>${loc}</loc>\n  </url>`).join('\n');
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      ...EDGE_CACHE_HEADERS,
    },
  });
}

export function manifestWebResponse(): Response {
  const manifest = {
    name: 'Securaised - Password Keeper',
    short_name: 'Securaised',
    description:
      'Store passwords in an AES-256 encrypted vault and share self-destructing secret links.',
    start_url: '/',
    id: '/',
    display: 'standalone',
    background_color: '#111827',
    theme_color: '#111827',
    orientation: 'portrait-primary',
    scope: '/',
    icons: [
      {
        src: '/favicon.ico',
        sizes: '16x16 32x32 48x48',
        type: 'image/x-icon',
      },
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-maskable-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/apple-touch-icon.png',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      ...EDGE_CACHE_HEADERS,
    },
  });
}

export async function serveSpaRoute(c: Context<{ Bindings: WorkerEnv }>): Promise<Response> {
  const url = new URL(c.req.url);
  const seo = resolveRouteSeo(url.pathname);
  if (!seo) {
    return c.text('Not Found', 404);
  }

  const assetUrl = new URL('/index.html', url.origin);
  const assetResponse = await c.env.ASSETS.fetch(new Request(assetUrl.toString()));
  if (!assetResponse.ok) {
    return c.text('Not Found', 404);
  }

  let html = await assetResponse.text();
  const metaTags: string[] = [];
  if (seo.canonical) {
    metaTags.push(`<link rel="canonical" href="${seo.canonical}" />`);
  }
  if (seo.noindex) {
    metaTags.push('<meta name="robots" content="noindex, nofollow" />');
  }

  html = html.replace(/<title>.*?<\/title>/i, `<title>${seo.title}</title>`);
  if (seo.description) {
    html = html.replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${seo.description}" />`
    );
  }
  html = html.replace('<!--ROUTE_META-->', metaTags.join('\n    '));

  const headers = new Headers(assetResponse.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  if (seo.edgeCache) {
    for (const [k, v] of Object.entries(EDGE_CACHE_HEADERS)) {
      headers.set(k, v);
    }
  } else {
    headers.set('Cache-Control', 'no-store');
  }

  return new Response(html, { status: 200, headers });
}
