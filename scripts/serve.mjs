// Serves the app at http://localhost:8080 for trying it out and for tests.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export function serve(port = 8080) {
  const server = createServer(async (req, res) => {
    const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html')));
    try {
      if (!path.startsWith(root + sep) || !TYPES[extname(path)]) throw new Error('no');
      const body = await readFile(path);
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)], 'Cache-Control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end('Not found'); }
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok(server)));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const s = await serve(+process.env.PORT || 8080); console.log(`Senine Saver is at http://localhost:${s.address().port}`); }
