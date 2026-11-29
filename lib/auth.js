// Shared access token: every /api call must send  Authorization: Bearer <API_TOKEN>
// - Local/Docker: optional; leave API_TOKEN unset for an open demo on your own network.
// - Vercel: REQUIRED. The app is on the public internet and a registered face opens
//   the door, so without API_TOKEN every call is refused (fail closed).
import crypto from 'node:crypto';

export function authorized(req) {
  const expected = process.env.API_TOKEN;
  if (!expected) return !process.env.VERCEL;
  const h = req.headers['authorization'] || '';
  const given = Buffer.from(h.startsWith('Bearer ') ? h.slice(7) : '');
  const want = Buffer.from(expected);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

export function deny(res) {
  res.statusCode = 401;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ error: process.env.API_TOKEN || !process.env.VERCEL ? 'unauthorized' : 'API_TOKEN is not configured' }));
}
