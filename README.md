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
- **Works with Claude:** an MCP server is built in, so Claude can read your maps, build new ones and
  edit the one you have open while you watch. See [Work with Claude](#work-with-claude).

## Run it with Docker

On any Linux server with Docker, OmniMap runs as plain HTTP on port 8080, like dbt docs or an
internal dashboard:

```bash
git clone https://github.com/deniahc566/OmniMap.git omnimap && cd omnimap
```

```bash
cp .env.example .env
```

Set `OMNIMAP_PASSWORD` in `.env`, then:

```bash
docker compose up -d --build
```

Open `http://<server-ip>:8080` and sign in. Maps are stored in the `omnimap-data` Docker volume.
Plain HTTP sends the password unencrypted, which is fine on an office network or a VPN; on the
open internet, add HTTPS (below).

To update to a newer version:

```bash
git pull && docker compose up -d --build
```

If Docker Hub rate-limits your server, set `NODE_IMAGE` in `.env` to the AWS mirror listed in
`.env.example`.

### Optional: HTTPS on your own domain

With a domain pointing at the server and ports 80 and 443 open, the bundled Caddy (a web server
that gets and renews HTTPS certificates on its own) puts OmniMap on HTTPS. Uncomment the HTTPS
block in `.env`, then:

```bash
docker compose --profile https up -d --build
```

HTTPS is also what lets you add OmniMap as a connector in claude.ai, Claude Desktop and the Claude
app. Over plain HTTP, connect Claude Code with `OMNIMAP_MCP_TOKEN` instead (see
[Work with Claude](#work-with-claude)).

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

The `https` profile above runs Caddy for you. If the server already runs a web server, use that
instead: bind OmniMap to loopback (`OMNIMAP_BIND=127.0.0.1:8080`), set `TRUST_PROXY=1` so sign-in
rate limits and secure cookies see the real client, and proxy your domain to `127.0.0.1:8080`:

- **Caddy** installed on the host: `deploy/Caddyfile`.
- **nginx**: `deploy/nginx.conf`.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `OMNIMAP_PASSWORD` | none | Turns on sign-in. Without it the server logs a warning and anyone who can reach the port can edit every map. |
| `PORT` | `8080` | Port to listen on inside the container. |
| `OMNIMAP_BIND` | `8080` | Compose only: where the host publishes that port. `127.0.0.1:8080` keeps it off the network, for use behind Caddy or nginx. |
| `OMNIMAP_DOMAIN` | none | Compose `https` profile only: the domain Caddy serves and gets a certificate for. |
| `HOST` | `0.0.0.0` | Address to listen on. Use `127.0.0.1` behind a proxy on the same host. |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where maps are stored. |
| `TRUST_PROXY` | `0` | `1` to read the client address and protocol from `X-Forwarded-For` and `X-Forwarded-Proto`. |
| `OMNIMAP_SECURE_COOKIE` | `auto` | `1` forces the `Secure` cookie flag, `0` turns it off, `auto` sets it on HTTPS requests. |
| `OMNIMAP_SECRET` | generated | Key for signing sessions. Generated into `DATA_DIR/.secret` on first start if unset. Changing it, or the password, signs everyone out. |
| `OMNIMAP_PUBLIC_URL` | from each request | The address people reach OmniMap at, such as `https://maps.example.com`. Set it behind a reverse proxy so Claude's sign-in and map links point there. |
| `OMNIMAP_MCP_TOKEN` | none | A fixed bearer token for MCP clients that send a header (Claude Code, the stdio bridge). Without it, Claude signs in with the password instead. |

Five wrong passwords from one address lock that address out for ten minutes. Sessions last 30 days.

## Work with Claude

OmniMap speaks the [Model Context Protocol](https://modelcontextprotocol.io) at `/mcp`. Connect
Claude to it and you can say "add three ideas under the topic I selected" or "turn these meeting
notes into a timeline", and watch the map change in your browser: the changed topics light up
for a moment and a toast offers Undo. If you are typing while Claude saves, the two sets of
changes are merged; neither overwrites the other.

### Connect from claude.ai, Claude Desktop or the Claude app

Claude connects from Anthropic's servers, so OmniMap must be reachable over public HTTPS (see
[Put HTTPS in front](#put-https-in-front)), with `OMNIMAP_PASSWORD` set, and `OMNIMAP_PUBLIC_URL`
set to the address you reach it at, such as `https://maps.example.com`.

1. In Claude's settings, open **Connectors** and add a custom connector.
2. Name it OmniMap and give the URL `https://maps.example.com/mcp`.
3. Claude opens an OmniMap page asking to allow access. Enter your OmniMap password and choose
   **Allow**.

The connector then works in every Claude app on your account. Changing `OMNIMAP_PASSWORD` signs it
out; connect again to sign back in.

### Connect from Claude Code

```bash
claude mcp add --transport http omnimap https://maps.example.com/mcp
```

Then run `/mcp` inside Claude Code and sign in. To skip the sign-in page, set
`OMNIMAP_MCP_TOKEN` on the server (`openssl rand -hex 32` makes a good one) and pass it as a header:

```bash
claude mcp add --transport http omnimap https://maps.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

On plain HTTP, use the token and the server's address:

```bash
claude mcp add --transport http omnimap http://<server-ip>:8080/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

### A server only your network can reach

Behind a VPN, Tailscale or on a home network, Anthropic's servers cannot reach OmniMap, but a client
on your own computer can. Set `OMNIMAP_MCP_TOKEN` on the server and use Claude Code as above, or
Claude Desktop with the bundled stdio bridge (Node 20+, no install) in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "omnimap": {
      "command": "node",
      "args": ["/path/to/omnimap/server/mcp-stdio.mjs"],
      "env": {
        "OMNIMAP_URL": "http://omnimap.your-tailnet.ts.net:8080",
        "OMNIMAP_MCP_TOKEN": "YOUR_TOKEN"
      }
    }
  }
}
```

### What Claude can do

| Tool | What it does |
|---|---|
| `get_user_context` | The map you have open, the topics you selected, and the map's outline |
| `list_maps` | Every map, filtered by title |
| `read_map` | A map as an outline with topic ids, notes and links; one branch of a big map |
| `search_topics` | Topics matching words, in one map or all of them (accents ignored) |
| `create_map` | A new map, filled from a Markdown outline, in any layout and theme |
| `edit_map` | Add topics or whole branches, rename, add notes, links and icons, recolour, move, delete, change layout or theme: many changes in one call, all or nothing |
| `export_map` | A map as Markdown, OPML or JSON |
| `delete_map`, `restore_map` | Move a map to the trash, and back |

Things to try:

- "Look at the map I have open and add three more ideas under the topic I selected."
- "Turn these notes into a mind map in OmniMap: …"
- "Reorganise ‘Ra mắt sản phẩm’ into a timeline by quarter, and switch it to the timeline layout."
- "Find every topic about pricing across my maps and list where they are."

Claude's changes are ordinary saves: they show in the version history, Undo takes them back, and a
deleted map goes to the trash. Claude never sees your password: approving the connector gives it
a token that expires, signed with a key derived from the password.

## Your data

Everything is plain JSON in the data folder, so any backup tool works:

```
data/
  maps/<id>.json         { rev, savedAt, doc }: the current version of each map
  thumbs/<id>.json       the picture on its library card
  history/<id>/*.json    earlier versions: one per 10 minutes of editing, newest 30 kept
  trash/<id>.json        deleted maps (Undo in the library restores them)
  .secret                session signing key
  oauth-clients.json     apps you connected for Claude (no tokens are stored)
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

runs the server API tests (sign-in, lockout, revisions and conflicts, trash, history, input checks),
the MCP tests (the official MCP SDK client over HTTP and over the stdio bridge, every tool, the
OAuth flow with PKCE), the merge tests, and the core tests (layouts and themes against the server's
thumbnail validator, migrations, Markdown round trips).

## How it is put together

```
server/              Node, no npm dependencies
  server.mjs           HTTP, JSON API, security headers, static files from memory (brotli, gzip)
  storage.mjs          atomic JSON files, per-map write queue, revisions, history, trash
  auth.mjs             password sign-in, signed cookie, lockout
  live.mjs             live change events to every tab, and which map each tab has open
  oauth.mjs            OAuth 2.1 with PKCE for MCP clients
  mcp/                 the MCP endpoint and Claude's tools, editing with src/core's model
  mcp-stdio.mjs        stdio bridge for local MCP clients
  import.mjs           bulk import CLI
src/
  core/                no React, no DOM beyond text measurement
    model.js             flat node table; every mutation is pure; sanitizeDoc migrates old files
    layout.js            one tidy-tree core, five layouts; reuses unchanged boxes between edits
    silhouette.js        a map as plain numbers, for library cards and the minimap
    merge.js             three-way merge when Claude or another tab saves while you edit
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
   revision; the tab then merges the newer version with its own changes and saves again, so
   nothing is overwritten silently. Every save is announced live, so open tabs take in changes
   made by Claude or another device as they happen.

### Measured

A 2,220-topic map in headless Chromium, with the CPU slowed 4× to stand in for a modest laptop.
Time per frame, mean (95th percentile):

| | Mindmap Studio | OmniMap |
|---|---|---|
| Pan | 98.5 ms (133) | 17.8 ms (23) |
| Zoom step | 273 ms (362) | 67 ms (80) |
| Move the selection | 183 ms (264) | 50 ms (107) |
| JavaScript before first paint | 475 KB | 384 KB (121 KB gzip); exporters load on first use |
