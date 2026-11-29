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
| `GET` | `/api/photo?id=<id>` | the JPEG |

If `API_TOKEN` is set, every call needs `Authorization: Bearer <API_TOKEN>` (the page asks for it once).

## Run with Docker (local disk storage)

```bash
docker compose up -d --build        # http://localhost:3000
```
