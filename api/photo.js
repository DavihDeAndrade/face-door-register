// GET /api/photo?id=<id>  -> the JPEG, streamed from local disk or the private Blob store.
// Needs the same Authorization header as the rest of the API.
import { store, isId } from '../lib/store.js';
import { authorized, deny } from '../lib/auth.js';

export default async function handler(req, res) {
  if (!authorized(req)) return deny(res);
  const id = String(req.query?.id || '');
  let photo = null;
  try {
    photo = isId(id) ? await store.read(id) : null;
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    return res.end('storage error');
  }
  if (!photo) {
    res.statusCode = 404;
    return res.end('not found');
  }
  res.setHeader('Content-Type', photo.contentType);
  // ids are never reused, so the bytes for an id never change
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.end(photo.body);
}
