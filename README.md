# Face Door — Register App

One-page web app to register people for the face-recognition door: type a name, upload **one** front-facing photo.
The door ([face-door-raspberry](https://github.com/DavihDeAndrade/face-door-raspberry)) polls this app, downloads new photos once and computes the face embeddings on the Raspberry Pi.

* Frontend: a single static HTML file, vanilla JS (~6 KB). Photos are resized to 640 px in the browser before upload.
* API: `api/*.js`, plain Node handlers that run as Vercel Functions or inside `server.js` (zero-dependency Node HTTP server for Docker).

## API

| Method | Route | |
|---|---|---|
| `GET` | `/api/faces` | `[{id, name, createdAt, photoUrl, size}]` |
| `POST` | `/api/faces` | `{name, photo: "data:image/jpeg;base64,..."}` |
| `DELETE` | `/api/faces?id=<id>` | |
| `GET` | `/api/photo?id=<id>` | the JPEG (registered or pending) |
| `GET` | `/api/pending` | photos taken on the door's touchscreen, waiting for a name |
| `POST` | `/api/pending` | `{photo}`, sent by the Pi |
| `PUT` | `/api/pending?id=<id>` | `{name}`: registers the photo under that name |
| `DELETE` | `/api/pending?id=<id>` | discards it |

Every call needs `Authorization: Bearer <API_TOKEN>` (the page asks for it once and keeps it in the browser).
On Vercel the token is **required**: without `API_TOKEN` all calls are refused, because a registered face opens the door.

## Storage

| Where | Names | Photos | Selected when |
|---|---|---|---|
| Vercel | Neon Postgres, tables `faces` and `pending_photos` (created automatically) | **Private** Vercel Blob, streamed through `/api/photo` | `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` are set |
| Docker / local | file name `DATA_DIR/faces/<id>--<name>.jpg`; pending: `DATA_DIR/pending/<id>.jpg` | same file | otherwise |

## Deploy on Vercel

Project `face-door-register` (region `gru1`), linked to this repo: `main` is production, other branches get previews.
Resources connected only to this project:

* Neon database `face-door-register-db` (Free plan) → `DATABASE_URL`
* Private Blob store `face-door-register-photos` (gru1) → `BLOB_READ_WRITE_TOKEN`
* `API_TOKEN` (sensitive) for Production and Preview

Local run against those resources: `vercel env pull .env.local`, then `set -a; . ./.env.local; set +a; node server.js`.

## Run with Docker (local disk storage)

```bash
docker compose up -d --build        # http://localhost:3000
```

No npm install needed: the cloud libraries are only imported when the cloud variables are set.
