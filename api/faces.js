// GET    /api/faces          -> [{id, name, createdAt, photoUrl, size}]
// POST   /api/faces          {name, photo: "data:image/jpeg;base64,..."}
// DELETE /api/faces?id=<id>
// Works as a Vercel Function and inside server.js (Docker).
import { store, parseImage, cleanName, isId } from '../lib/store.js';
import { authorized, deny } from '../lib/auth.js';

const json = (res, code, body) => {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

export default async function handler(req, res) {
  if (!authorized(req)) return deny(res);
  try {
    if (req.method === 'GET') return json(res, 200, await store.list());
    if (req.method === 'POST') {
      let body = req.body || {};
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { return json(res, 400, { error: 'invalid JSON' }); }
      }
      let name, buf;
      try {
        name = cleanName(body.name);
        buf = parseImage(body.photo);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      return json(res, 201, await store.add(name, buf));
    }
    if (req.method === 'DELETE') {
      const id = String(req.query?.id || '');
      if (!isId(id)) return json(res, 400, { error: 'bad id' });
      return (await store.remove(id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' });
    }
    res.setHeader('Allow', 'GET, POST, DELETE');
    return json(res, 405, { error: 'method not allowed' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'storage error' });
  }
}
