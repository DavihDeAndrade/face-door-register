// Optional shared token. If API_TOKEN is set, every /api call must send
//   Authorization: Bearer <API_TOKEN>   (or ?token=<API_TOKEN> for <img> tags)
// Leave it unset for a fully open demo.
import crypto from 'node:crypto';

export function authorized(req) {
  const expected = process.env.API_TOKEN;
  if (!expected) return true;
  const h = req.headers['authorization'] || '';
  const given = h.startsWith('Bearer ') ? h.slice(7) : req.query?.token || '';
  const a = Buffer.from(String(given));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function deny(res) {
  res.statusCode = 401;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: 'unauthorized' }));
}
