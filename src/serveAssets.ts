import { EMBEDDED_ASSETS } from './embeddedAssets';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

/** Serve a frontend file inlined into the single-file Worker bundle. */
export function serveEmbeddedAsset(pathname: string): Response | null {
  const path = pathname === '/' ? '/index.html' : pathname;
  const body = EMBEDDED_ASSETS[path];
  if (body === undefined) return null;
  const ext = path.slice(path.lastIndexOf('.'));
  return new Response(body, {
    headers: {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': path.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
