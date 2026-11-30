// Photos taken on the door (Pi touchscreen), waiting for a name.
// GET    /api/pending            -> [{id, createdAt, photoUrl, size}]
// POST   /api/pending            {photo: "data:image/jpeg;base64,..."}   (sent by the Pi)
// PUT    /api/pending?id=<id>    {name}  -> becomes a registered face with that name
// DELETE /api/pending?id=<id>            -> discarded
import { store, parseImage, cleanName, isId } from '../lib/store.js';
import { authorized, deny } from '../lib/auth.js';

const json = (res, code, body) => {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

function readJson(req) {
  const body = req.body || {};
  if (typeof body !== 'string') return body;
  try { return JSON.parse(body); } catch { return null; }
}

export default async function handler(req, res) {
  if (!authorized(req)) return deny(res);
  try {
    if (req.method === 'GET') return json(res, 200, await store.listPending());

    if (req.method === 'POST') {
      const body = readJson(req);
      if (!body) return json(res, 400, { error: 'invalid JSON' });
      let buf;
      try { buf = parseImage(body.photo); } catch (e) { return json(res, 400, { error: e.message }); }
      return json(res, 201, await store.addPending(buf));
    }

    const id = String(req.query?.id || '');
    if (!isId(id)) return json(res, 400, { error: 'bad id' });

    if (req.method === 'PUT') {
      const body = readJson(req);
      if (!body) return json(res, 400, { error: 'invalid JSON' });
      let name;
      try { name = cleanName(body.name); } catch (e) { return json(res, 400, { error: e.message }); }
      const face = await store.approve(id, name);
      return face ? json(res, 200, face) : json(res, 404, { error: 'not found' });
    }

    if (req.method === 'DELETE') {
      return (await store.removePending(id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' });
    }

    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return json(res, 405, { error: 'method not allowed' });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'storage error' });
  }
}
