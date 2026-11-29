// Face store. Each registered person is ONE image file whose name encodes
// the metadata:  faces/<id>--<urlencoded name>.jpg
// No database needed, so the same layout works on two backends:
//   - local disk (Docker)   -> DATA_DIR (default ./data)
//   - Vercel Blob (Vercel)  -> used automatically when BLOB_READ_WRITE_TOKEN is set
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const USE_BLOB = !!process.env.BLOB_READ_WRITE_TOKEN;
const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const PREFIX = 'faces/';
const MAX_BYTES = 1_500_000; // photos are resized in the browser; ~60 KB typical

const encodeName = (id, name) => `${id}--${encodeURIComponent(name)}.jpg`;
function decodeName(file) {
  const m = /^([a-z0-9]+)--(.+)\.jpg$/.exec(file);
  return m ? { id: m[1], name: decodeURIComponent(m[2]) } : null;
}

export function parseImage(dataUrl) {
  const m = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new Error('photo must be a base64 image data URL');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_BYTES) throw new Error('photo too large');
  return buf;
}

export function cleanName(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (!n || n.length > 60) throw new Error('name must be 1-60 characters');
  return n;
}

const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

// ---------- local filesystem backend ----------
const dir = path.join(DATA_DIR, PREFIX);
const local = {
  async list() {
    await fs.mkdir(dir, { recursive: true });
    const files = await fs.readdir(dir);
    const out = [];
    for (const f of files) {
      const meta = decodeName(f);
      if (!meta) continue;
      const st = await fs.stat(path.join(dir, f));
      out.push({ ...meta, createdAt: st.mtime.toISOString(), photoUrl: `/api/photo?id=${meta.id}`, size: st.size });
    }
    return out;
  },
  async add(name, buf) {
    await fs.mkdir(dir, { recursive: true });
    const id = newId();
    await fs.writeFile(path.join(dir, encodeName(id, name)), buf);
    return { id, name };
  },
  async find(id) {
    const files = await fs.readdir(dir).catch(() => []);
    const f = files.find((x) => x.startsWith(id + '--'));
    return f ? path.join(dir, f) : null;
  },
  async remove(id) {
    const f = await local.find(id);
    if (!f) return false;
    await fs.unlink(f);
    return true;
  },
  async read(id) {
    const f = await local.find(id);
    return f ? fs.readFile(f) : null;
  },
};

// ---------- Vercel Blob backend (loaded lazily, only on Vercel) ----------
let blobMod;
const blobLib = async () => (blobMod ||= await import('@vercel/blob'));
const blob = {
  async list() {
    const { list } = await blobLib();
    const out = [];
    let cursor;
    do {
      const r = await list({ prefix: PREFIX, cursor, limit: 1000 });
      for (const b of r.blobs) {
        // addRandomSuffix appends "-<rand>" before the extension; strip it
        const file = b.pathname.slice(PREFIX.length).replace(/-[A-Za-z0-9]{20,}\.jpg$/, '.jpg');
        const meta = decodeName(file);
        if (meta) out.push({ ...meta, createdAt: new Date(b.uploadedAt).toISOString(), photoUrl: b.url, size: b.size, _url: b.url });
      }
      cursor = r.cursor;
    } while (cursor);
    return out;
  },
  async add(name, buf) {
    const { put } = await blobLib();
    const id = newId();
    await put(PREFIX + encodeName(id, name), buf, { access: 'public', contentType: 'image/jpeg', addRandomSuffix: true });
    return { id, name };
  },
  async remove(id) {
    const { del } = await blobLib();
    const item = (await blob.list()).find((x) => x.id === id);
    if (!item) return false;
    await del(item._url);
    return true;
  },
  async read() {
    return null; // on Vercel, photoUrl points straight at the blob CDN
  },
};

export const store = USE_BLOB ? blob : local;

export async function listFaces() {
  const items = await store.list();
  items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return items.map(({ _url, ...x }) => x);
}
