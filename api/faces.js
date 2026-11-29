// GET    /api/faces          -> [{id, name, createdAt, photoUrl, size}]
// POST   /api/faces          {name, photo: "data:image/jpeg;base64,..."}
// DELETE /api/faces?id=<id>
// Works as a Vercel Serverless Function and inside server.js (Docker).
import { store, listFaces, parseImage, cleanName } from '../lib/store.js';
import { authorized, deny } from '../lib/auth.js';

const json = (res, code, body) => {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

export const config = { api: { bodyParser: { sizeLimit: '2mb' } } };

export default async function handler(req, res) {
  if (!authorized(req)) return deny(res);
  try {
    if (req.method === 'GET') return json(res, 200, await listFaces());
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const name = cleanName(body.name);
      const buf = parseImage(body.photo);
      return json(res, 201, await store.add(name, buf));
    }
    if (req.method === 'DELETE') {
      const id = String(req.query?.id || '');
      if (!/^[a-z0-9]+$/.test(id)) return json(res, 400, { error: 'bad id' });
      return (await store.remove(id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' });
    }
    res.setHeader('Allow', 'GET, POST, DELETE');
    return json(res, 405, { error: 'method not allowed' });
  } catch (e) {
    return json(res, 400, { error: e.message });
  }
}
