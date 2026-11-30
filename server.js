// Tiny zero-dependency server for Docker / local use.
// Mimics Vercel: serves ./public statically and routes /api/<name> to ./api/<name>.js
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { storageMode } from './lib/store.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const handlers = {};

async function readBody(req, limit = 2_500_000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw && (req.headers['content-type'] || '').includes('json') ? JSON.parse(raw) : raw;
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    req.query = Object.fromEntries(url.searchParams);
    try {
      const m = /^\/api\/([a-z]+)$/.exec(url.pathname);
      if (m) {
        handlers[m[1]] ||= (await import(`./api/${m[1]}.js`)).default;
        if (req.method === 'POST' || req.method === 'PUT') req.body = await readBody(req);
        return await handlers[m[1]](req, res);
      }
      const rel = url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^([/\\])+/, '');
      const file = path.join(root, 'public', rel);
      if (!file.startsWith(path.join(root, 'public'))) throw Object.assign(new Error(), { code: 'ENOENT' });
      const data = await fs.readFile(file);
      res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
      res.end(data);
    } catch (e) {
      res.statusCode = e.code === 'ENOENT' || e.code === 'ERR_MODULE_NOT_FOUND' ? 404 : 500;
      res.end(res.statusCode === 404 ? 'not found' : 'error');
      if (res.statusCode === 500) console.error(e);
    }
  })
  .listen(PORT, () => console.log(`register-app on :${PORT} (storage: ${storageMode})`));
