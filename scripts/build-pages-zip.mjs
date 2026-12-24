/**
 * Build dist/outlook-mail-hub-pages.zip for Cloudflare Pages
 * Direct Upload: static frontend (public/) + functions/ wrappers that
 * reuse the exact same Hono app as the Worker build.
 * After uploading, bind D1 as DB and set ADMIN_PASSWORD / COOKIE_SECRET
 * in Pages project settings. NOTE: Pages has no Cron Triggers, so
 * automatic token rotation / email push do not run on Pages —
 * use the Worker deployment for those.
 * Uses the system `zip` if present, else falls back to a stored-zip writer.
 */
import { build, transform } from 'esbuild';
import { cpSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const stage = join(root, 'dist/pages');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

// Static frontend at zip root
cpSync(join(root, 'public'), stage, { recursive: true });
for (const rel of ['assets/app.js','assets/i18n.js','assets/share.js','assets/style.css','assets/share.css']) {
  const f = join(stage, rel);
  if (existsSync(f)) writeFileSync(f, (await transform(readFileSync(f,'utf8'), { loader: rel.endsWith('.css')?'css':'js', minify:true })).code);
}

// Bundle each Pages Function entry (they import src/index.ts app)
for (const entry of ['functions/api/[[route]].ts', 'functions/s/[[route]].ts']) {
  await build({
    entryPoints: [join(root, entry)],
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    outfile: join(stage, entry.replace(/\.ts$/, '.js')),
    logLevel: 'warning',
  });
}

const zipPath = join(root, 'dist/outlook-mail-hub-pages.zip');
rmSync(zipPath, { force: true });
try {
  execFileSync('zip', ['-qr', zipPath, '.'], { cwd: stage });
} catch {
  writeStoredZip(stage, zipPath);
}
console.log(`dist/outlook-mail-hub-pages.zip ${(statSync(zipPath).size / 1024).toFixed(1)} KiB`);

/** Minimal stored (no compression) ZIP writer fallback. */
function writeStoredZip(dir, out) {
  const files = [];
  (function walk(d) {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else files.push(full);
    }
  })(dir);
  const chunks = [];
  const central = [];
  let offset = 0;
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  for (const file of files) {
    const name = relative(dir, file).split('\\').join('/');
    const data = readFileSync(file);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  writeFileSync(out, Buffer.concat([...chunks, centralBuf, end]));
}
