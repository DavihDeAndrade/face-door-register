// GET /api/photo?id=<id>  -> the JPEG (local/Docker backend only;
// on Vercel the list returns direct Blob CDN URLs instead).
import { store } from '../lib/store.js';
import { authorized, deny } from '../lib/auth.js';

export default async function handler(req, res) {
  if (!authorized(req)) return deny(res);
  const id = String(req.query?.id || '');
  const buf = /^[a-z0-9]+$/.test(id) ? await store.read(id) : null;
  if (!buf) {
    res.statusCode = 404;
    return res.end('not found');
  }
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.end(buf);
}
