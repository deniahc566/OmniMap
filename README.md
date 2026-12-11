# OmniMap

Mind maps on your own server. OmniMap is the rebuild of Mindmap Studio: the same keyboard-first
editor and five layouts, now with server-side storage you can open from any device, a canvas that
stays smooth on big maps, and a redesigned interface.

- **Five layouts:** mind map, logic chart, org chart, timeline, fishbone. Each is also a template.
- **Six themes:** Ink, Blueprint, Clay, Forest, Midnight, Paper. Recolour any branch by hand.
- **Fast editing:** Tab and Enter to grow the map, a toolbar on the selected topic, a command
  palette (`Ctrl K`), an outline that works like an outliner, and paste a list to get a branch.
- **Saved on the server,** automatically, with conflict detection between tabs and devices, a
  version history, a trash, and drafts kept on the device while offline.
- **Exports:** PDF, PNG, SVG, Markdown, OPML and JSON. Vietnamese and other scripts export exactly
  as they look on screen; the map font travels inside the file.

## Run it with Docker

```bash
git clone <this repository> omnimap && cd omnimap
```

```bash
cp .env.example .env
```

Edit `.env` and set `OMNIMAP_PASSWORD` to something long, then:

```bash
docker compose up -d
```

Open `http://<your-server>:8080` and sign in with that password. Maps are stored in the
`omnimap-data` Docker volume.

If Docker Hub rate-limits your server, build from AWS's mirror of the same official Node image:

```bash
docker compose build --build-arg NODE_IMAGE=public.ecr.aws/docker/library/node:22-alpine
```

## Run it without Docker

Needs Node 20 or later.

```bash
npm ci
```

```bash
npm run build
```

```bash
OMNIMAP_PASSWORD='something long' npm start
```

The server has no npm dependencies of its own: after the build, `dist/` and `server/` are all it
needs. `deploy/omnimap.service` is a hardened systemd unit for this setup.

## Put HTTPS in front

Serve OmniMap behind a reverse proxy that handles HTTPS, bind it to loopback, and set
`TRUST_PROXY=1` so sign-in rate limits and secure cookies see the real client.

- **Caddy** gets certificates on its own: `deploy/Caddyfile`.
- **nginx**: `deploy/nginx.conf`.

With Docker Compose, change the port line to `"127.0.0.1:8080:8080"` when the proxy runs on the
same host.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `OMNIMAP_PASSWORD` | none | Turns on sign-in. Without it the server logs a warning and anyone who can reach the port can edit every map. |
| `PORT` | `8080` | Port to listen on. |
| `HOST` | `0.0.0.0` | Address to listen on. Use `127.0.0.1` behind a proxy on the same host. |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where maps are stored. |
| `TRUST_PROXY` | `0` | `1` to read the client address and protocol from `X-Forwarded-For` and `X-Forwarded-Proto`. |
| `OMNIMAP_SECURE_COOKIE` | `auto` | `1` forces the `Secure` cookie flag, `0` turns it off, `auto` sets it on HTTPS requests. |
| `OMNIMAP_SECRET` | generated | Key for signing sessions. Generated into `DATA_DIR/.secret` on first start if unset. Changing it, or the password, signs everyone out. |

Five wrong passwords from one address lock that address out for ten minutes. Sessions last 30 days.

## Your data

Everything is plain JSON in the data folder, so any backup tool works:

```
data/
  maps/<id>.json         { rev, savedAt, doc }: the current version of each map
  thumbs/<id>.json       the picture on its library card
  history/<id>/*.json    earlier versions: one per 10 minutes of editing, newest 30 kept
  trash/<id>.json        deleted maps (Undo in the library restores them)
  .secret                session signing key
```

Back it up with the server stopped, or at any time: every write goes to a temporary file first and
is renamed into place, so a copy never catches half a map.

```bash
docker run --rm -v omnimap-data:/data -v "$PWD":/backup alpine tar czf /backup/omnimap-backup.tgz -C /data .
```

## Moving maps over from Mindmap Studio

Mindmap Studio kept maps in one browser. In the old app, use **File ▸ Save** (or **Export ▸ JSON**)
for each map, then either drop the `.json` files onto the OmniMap library page, or import a folder
of them on the server and restart:

```bash
DATA_DIR=/path/to/data node server/import.mjs ~/old-maps/*.json
```

With Docker:

```bash
docker compose cp ./old-maps omnimap:/tmp/old-maps
```

```bash
docker compose exec omnimap sh -c 'node server/import.mjs /tmp/old-maps/*.json'
```

```bash
docker compose restart
```

Old themes are carried over: Indigo becomes Ink, Sunset becomes Clay. Markdown and OPML files import
through the library's **Import** button.

## Keyboard

Press `?` in the editor for the full list. The essentials:

| | |
|---|---|
| `Tab` / `Enter` | add a subtopic / add the next topic |
| type, or `F2` | edit the selected topic (`Shift Enter` for a new line) |
| arrows | move between topics |
| `Alt` + arrows | reorder, indent, outdent |
| `/` | collapse or expand a branch |
| `Ctrl K` | command palette: every command, and jump to any topic |
| `Ctrl F` | find in the map (accents ignored: "tieng" finds "Tiếng") |
| `Ctrl C` / `Ctrl V` | copy a branch, paste a branch or an indented list |
| `Ctrl Z` / `Ctrl Shift Z` | undo / redo |
| drag empty canvas | pan; `Shift` + drag draws a selection box |
| `Ctrl` + wheel, pinch | zoom |

## Development

```bash
npm install
```

```bash
npm run dev:server
```

```bash
npm run dev
```

The first runs the API on port 8080 with `--watch`; the second runs Vite on port 5273 and proxies
`/api` to it. Without the API server running, the app falls back to keeping maps in the browser.

```bash
npm test
```

runs the server API tests (sign-in, lockout, revisions and conflicts, trash, history, input checks)
and the core tests (layouts and themes against the server's thumbnail validator, migrations,
Markdown round trips).

## How it is put together

```
server/              Node, no npm dependencies
  server.mjs           HTTP, JSON API, security headers, static files from memory (brotli, gzip)
  storage.mjs          atomic JSON files, per-map write queue, revisions, history, trash
  auth.mjs             password sign-in, signed cookie, lockout
  import.mjs           bulk import CLI
src/
  core/                no React, no DOM beyond text measurement
    model.js             flat node table; every mutation is pure; sanitizeDoc migrates old files
    layout.js            one tidy-tree core, five layouts; reuses unchanged boxes between edits
    silhouette.js        a map as plain numbers, for library cards and the minimap
  store/
    useStore.js          zustand; every document change goes through commit() for undo
    sync.js              autosave: draft on the device, then the server, with revisions
  components/
    MapScene.jsx         the only map renderer, shared by the canvas and every export
    Canvas.jsx           pan, zoom, pinch, hit testing, drag to restructure
  io/                  server API, IndexedDB, exports, the embedded map font
```

Three rules keep it fast and correct:

1. **One renderer.** `MapScene` draws the map on screen and in every export, so a PNG cannot drift
   from the canvas.
2. **The view never re-renders React.** Panning moves a composited layer; zooming resizes the SVG.
   Topics are memoized, and the layout hands back the same box object for anything an edit did not
   move, so typing in one topic redraws that topic. Past 250 topics only those near the viewport
   are drawn.
3. **Saves name the revision they were based on.** The server refuses a save made on a stale
   revision, and the user chooses which version wins; nothing is overwritten silently.

### Measured

A 2,220-topic map in headless Chromium, with the CPU slowed 4× to stand in for a modest laptop.
Time per frame, mean (95th percentile):

| | Mindmap Studio | OmniMap |
|---|---|---|
| Pan | 98.5 ms (133) | 17.8 ms (23) |
| Zoom step | 273 ms (362) | 67 ms (80) |
| Move the selection | 183 ms (264) | 50 ms (107) |
| JavaScript before first paint | 475 KB | 384 KB (121 KB gzip); exporters load on first use |
