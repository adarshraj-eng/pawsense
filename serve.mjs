import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.png': 'image/png',
};
const port = Number(process.env.PORT) || 5173;
const allowed = ['index.html', 'manifest.webmanifest', 'sw.js'];

http
  .createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.resolve(root, '.' + p);
    const rel = path.relative(root, file).replaceAll('\\', '/');
    const ok = allowed.includes(rel) || rel.startsWith('css/') || rel.startsWith('js/') || rel.startsWith('assets/') || rel.startsWith('models/') || rel.startsWith('vendor/');
    if (!file.startsWith(root + path.sep) || !ok) {
      res.writeHead(404);
      return res.end('Not found');
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, {
        'Content-Type': types[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
  })
  .listen(port, () => console.log('Pawsense running at http://localhost:' + port));
