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
const etags = new Map<string, string>();
function etagFor(path: string, body: string): string {
  let tag = etags.get(path);
  if (!tag) {
    let h = 5381;
    for (let i = 0; i < body.length; i++) h = ((h << 5) + h + body.charCodeAt(i)) >>> 0;
    tag = '"' + body.length.toString(36) + '-' + h.toString(36) + '"';
    etags.set(path, tag);
  }
  return tag;
}

export function serveEmbeddedAsset(pathname: string, req?: Request): Response | null {
  const path = pathname === '/' ? '/index.html' : pathname;
  const body = EMBEDDED_ASSETS[path];
  if (body === undefined) return null;
  const ext = path.slice(path.lastIndexOf('.'));
  const etag = etagFor(path, body);
  const headers: Record<string, string> = {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Cache-Control': path.endsWith('.html') ? 'no-cache' : 'public, max-age=86400, stale-while-revalidate=604800',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (req?.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers });
}
