// Face store with two backends, chosen by environment:
//   - cloud (Vercel): names in Neon Postgres (DATABASE_URL), photos in a PRIVATE
//     Vercel Blob store (BLOB_READ_WRITE_TOKEN). Photos are never publicly
//     reachable: they are streamed through the authenticated /api/photo route.
//   - local (Docker): one file per person in DATA_DIR/faces/<id>--<name>.jpg,
//     no database and no npm dependencies.
// Cloud libraries are imported lazily, so the Docker image needs no node_modules.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CLOUD = !!(process.env.DATABASE_URL && process.env.BLOB_READ_WRITE_TOKEN);
const MAX_BYTES = 1_500_000; // photos are resized in the browser; ~60 KB typical

export const storageMode = CLOUD ? 'neon + vercel-blob' : 'local disk';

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

export const isId = (id) => /^[a-z0-9]{8,32}$/.test(String(id || ''));
const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const photoUrl = (id) => `/api/photo?id=${id}`;

// ---------- local filesystem backend ----------
const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const dir = path.join(DATA_DIR, 'faces');
const fileName = (id, name) => `${id}--${encodeURIComponent(name)}.jpg`;
function decodeFile(file) {
  const m = /^([a-z0-9]+)--(.+)\.jpg$/.exec(file);
  return m ? { id: m[1], name: decodeURIComponent(m[2]) } : null;
}
const pendDir = path.join(DATA_DIR, 'pending');
const pendingFile = (id) => path.join(pendDir, `${id}.jpg`);
const exists = (f) => fs.access(f).then(() => f, () => null);
async function findFile(id) {
  const files = await fs.readdir(dir).catch(() => []);
  const f = files.find((x) => x.startsWith(id + '--'));
  return f ? path.join(dir, f) : null;
}

const local = {
  async list() {
    await fs.mkdir(dir, { recursive: true });
    const out = [];
    for (const f of await fs.readdir(dir)) {
      const meta = decodeFile(f);
      if (!meta) continue;
      const st = await fs.stat(path.join(dir, f));
      out.push({ ...meta, createdAt: st.mtime.toISOString(), photoUrl: photoUrl(meta.id), size: st.size });
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  async add(name, buf) {
    await fs.mkdir(dir, { recursive: true });
    const id = newId();
    await fs.writeFile(path.join(dir, fileName(id, name)), buf);
    return { id, name };
  },
  async remove(id) {
    const f = await findFile(id);
    if (!f) return false;
    await fs.unlink(f);
    return true;
  },
  async read(id) {
    const f = (await findFile(id)) || (await exists(pendingFile(id)));
    return f ? { body: await fs.readFile(f), contentType: 'image/jpeg' } : null;
  },
  // photos taken on the door, waiting for a name: DATA_DIR/pending/<id>.jpg
  async listPending() {
    await fs.mkdir(pendDir, { recursive: true });
    const out = [];
    for (const f of await fs.readdir(pendDir)) {
      const m = /^([a-z0-9]+)\.jpg$/.exec(f);
      if (!m) continue;
      const st = await fs.stat(path.join(pendDir, f));
      out.push({ id: m[1], createdAt: st.mtime.toISOString(), photoUrl: photoUrl(m[1]), size: st.size });
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  async addPending(buf) {
    await fs.mkdir(pendDir, { recursive: true });
    const id = newId();
    await fs.writeFile(pendingFile(id), buf);
    return { id };
  },
  async removePending(id) {
    return fs.unlink(pendingFile(id)).then(() => true, () => false);
  },
  async approve(id, name) {
    if (!(await exists(pendingFile(id)))) return false;
    await fs.mkdir(dir, { recursive: true });
    await fs.rename(pendingFile(id), path.join(dir, fileName(id, name)));
    return { id, name };
  },
};

// ---------- cloud backend: Neon (names) + private Vercel Blob (photos) ----------
let sqlFn, schemaReady, blobMod;
async function db() {
  if (!sqlFn) {
    const { neon } = await import('@neondatabase/serverless');
    sqlFn = neon(process.env.DATABASE_URL); // HTTP queries: no connection pool to manage in functions
  }
  // idempotent, additive; runs once per function instance
  schemaReady ||= (async () => {
    await sqlFn`
      CREATE TABLE IF NOT EXISTS faces (
        id             TEXT PRIMARY KEY,
        name           TEXT NOT NULL,
        photo_pathname TEXT NOT NULL,
        photo_size     INTEGER NOT NULL,
        created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
    // photos taken on the door, waiting for someone to name (approve) or discard them
    await sqlFn`
      CREATE TABLE IF NOT EXISTS pending_photos (
        id             TEXT PRIMARY KEY,
        photo_pathname TEXT NOT NULL,
        photo_size     INTEGER NOT NULL,
        created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
  })().catch((e) => { schemaReady = null; throw e; });
  await schemaReady;
  return sqlFn;
}
const blob = async () => (blobMod ||= await import('@vercel/blob'));

const cloud = {
  async list() {
    const sql = await db();
    const rows = await sql`SELECT id, name, photo_size, created_at FROM faces ORDER BY created_at`;
    return rows.map((r) => ({
      id: r.id, name: r.name, createdAt: new Date(r.created_at).toISOString(), photoUrl: photoUrl(r.id), size: r.photo_size,
    }));
  },
  async add(name, buf) {
    const sql = await db();
    const { put, del } = await blob();
    const id = newId();
    const { pathname } = await put(`faces/${id}.jpg`, buf, {
      access: 'private', contentType: 'image/jpeg', addRandomSuffix: false,
    });
    try {
      await sql`INSERT INTO faces (id, name, photo_pathname, photo_size) VALUES (${id}, ${name}, ${pathname}, ${buf.length})`;
    } catch (e) {
      await del(pathname).catch(() => {}); // don't leave an orphan photo behind
      throw e;
    }
    return { id, name };
  },
  async remove(id) {
    const sql = await db();
    const rows = await sql`DELETE FROM faces WHERE id = ${id} RETURNING photo_pathname`;
    if (!rows.length) return false;
    const { del } = await blob();
    await del(rows[0].photo_pathname).catch((e) => console.error('blob delete failed', e));
    return true;
  },
  async read(id) {
    const sql = await db();
    const rows = await sql`
      SELECT photo_pathname FROM faces WHERE id = ${id}
      UNION ALL SELECT photo_pathname FROM pending_photos WHERE id = ${id}`;
    if (!rows.length) return null;
    const { get } = await blob();
    const r = await get(rows[0].photo_pathname, { access: 'private' });
    if (!r?.stream) return null;
    const body = Buffer.from(await new Response(r.stream).arrayBuffer());
    return { body, contentType: r.headers?.get?.('content-type') || 'image/jpeg' };
  },
  async listPending() {
    const sql = await db();
    const rows = await sql`SELECT id, photo_size, created_at FROM pending_photos ORDER BY created_at`;
    return rows.map((r) => ({ id: r.id, createdAt: new Date(r.created_at).toISOString(), photoUrl: photoUrl(r.id), size: r.photo_size }));
  },
  async addPending(buf) {
    const sql = await db();
    const { put, del } = await blob();
    const id = newId();
    const { pathname } = await put(`pending/${id}.jpg`, buf, {
      access: 'private', contentType: 'image/jpeg', addRandomSuffix: false,
    });
    try {
      await sql`INSERT INTO pending_photos (id, photo_pathname, photo_size) VALUES (${id}, ${pathname}, ${buf.length})`;
    } catch (e) {
      await del(pathname).catch(() => {});
      throw e;
    }
    return { id };
  },
  async removePending(id) {
    const sql = await db();
    const rows = await sql`DELETE FROM pending_photos WHERE id = ${id} RETURNING photo_pathname`;
    if (!rows.length) return false;
    const { del } = await blob();
    await del(rows[0].photo_pathname).catch((e) => console.error('blob delete failed', e));
    return true;
  },
  async approve(id, name) {
    // move the row in one transaction; the blob stays where it is (pathname is stored per row)
    const sql = await db();
    const [moved] = await sql.transaction([
      sql`INSERT INTO faces (id, name, photo_pathname, photo_size)
          SELECT id, ${name}, photo_pathname, photo_size FROM pending_photos WHERE id = ${id}
          RETURNING id`,
      sql`DELETE FROM pending_photos WHERE id = ${id}`,
    ]);
    return moved.length ? { id, name } : false;
  },
};

export const store = CLOUD ? cloud : local;
