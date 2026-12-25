// Serves dist-web the way GitHub Pages does: under a sub-path, with byte ranges.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', webmanifest: 'application/manifest+json' };
export function serve(root, prefix = '/ATLAS/', port = 0) {
  const s = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/favicon.ico') return res.writeHead(204).end();
    if (!path.startsWith(prefix)) return res.writeHead(404).end();
    let f = join(root, normalize(path.slice(prefix.length)) || 'index.html');
    if (f.endsWith('/') || f === join(root, '.')) f = join(root, 'index.html');
    let size;
    try { size = statSync(f).size; } catch { return res.writeHead(404).end(); }
    const type = TYPES[f.split('.').pop()] ?? 'application/octet-stream';
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
    if (m) {
      const a = Number(m[1]);
      const b = Math.min(size - 1, m[2] ? Number(m[2]) : size - 1);
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', ETag: `"${size}"` });
      return createReadStream(f, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    createReadStream(f).pipe(res);
  });
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}${prefix}`, close: () => { s.close(); s.closeAllConnections(); } })));
}
// Also shipped inside Atlas-web.zip as serve.mjs.
if (/(static-server|serve)\.mjs$/.test(process.argv[1] ?? '')) console.log((await serve(process.argv[2] ?? 'dist-web', '/ATLAS/', Number(process.argv[3] ?? 8790))).url);
