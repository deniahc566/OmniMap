# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Commands

```bash
npm install          # first-time setup
npm run dev:server   # API server on :8085, restarts on change (DATA_DIR defaults to ./data)
npm run dev          # Vite on :5273, proxies /api to :8085; without the API the app uses IndexedDB
npm run build        # client into dist/
npm start            # production server: serves dist/ and the API
npm test             # node:test, server API and core
```

The server reads `dist/` into memory at start-up: restart it after every build, or it keeps serving
the old one.

## Architecture

Client: React 19, Vite, Zustand, idb-keyval, lucide-react. Server: Node only, no npm dependencies
(`server/`). Docker image: `Dockerfile`; `docker-compose.yml` runs it as plain HTTP on 8085. HTTPS is
left to a reverse proxy in front (`deploy/nginx.conf`); a systemd unit is in `deploy/`.

### Rules that keep it correct

- **`src/components/MapScene.jsx` is the only map renderer.** The canvas mounts it and every
  exporter runs it through `renderToStaticMarkup`. A visual change goes through `MapScene`, or
  exports drift from the screen. The floating `<textarea>` in `NodeEditor.jsx` is the one exception.
- **Every document change goes through `commit()`** in `src/store/useStore.js` (undo and the
  autosave both hang off it). Never `set({ doc })` directly.
- **Loaded maps pass through `sanitizeDoc`** (`src/core/model.js`). Old files migrate there: bump
  `SCHEMA_VERSION` when the shape changes and add the migration there.
- **`src/core/` has no React and no DOM** except text measurement in `measure.js`.
- **Saves carry `baseRev`.** The server answers 409 when the map moved on; `src/store/sync.js`
  merges the newer version in and saves again with the new `baseRev`. Never retry a 409 with
  `force` without the user choosing it (the conflict dialog, when a merge cannot run).

### Rules that keep it fast

- **The view never re-renders React.** `Canvas.jsx` subscribes to `view` and writes it to the DOM
  once per frame: pan = `translate3d` on a composited layer, zoom = resize the SVG. Do not move
  `view` into render, and **never set CSS custom properties on the canvas or an ancestor during a
  pan**: an inherited property change restyles every SVG element (it cost 13 ms a frame once).
- **Topics and edges are memoized on their layout objects.** `getLayout` reuses the previous box
  or edge object when nothing about it changed (`shareWith` in `layout.js`). Keep props to
  `MapNode` stable: pass layout objects, not copies.
- **Past 250 topics the canvas culls** to the viewport plus a margin (`nodesInRect`).
- **Exporters and react-dom/server load on first export** (`import()` in `io/exporters.js`). Do
  not import `exportImage.jsx` or `exportPdf.js` statically from anything the editor loads;
  `pdfPlan.js` exists so the PDF dialog can show sizes without them.

### Working with Claude (MCP)

- `server/mcp/` is Claude's side: `protocol.mjs` (stateless Streamable HTTP, JSON answers),
  `tools.mjs` (tool list and text results), `ops.mjs` (batched edits, all or nothing, on the latest
  version; refs name topics added earlier in a batch), `outline.mjs` (maps as outlines with ids).
- The server imports `src/core/model.js`, `themes.js`, `text.js` and `src/io/markdown.js`, so keep
  them free of npm packages and of the DOM (`ids.js` uses Web Crypto for that reason). The
  Dockerfile copies those folders into the runtime image; add any new shared file there too.
- Auth on `/mcp` is bearer only (OAuth tokens from `server/oauth.mjs`, or `OMNIMAP_MCP_TOKEN`), never
  the cookie, so it needs no CSRF guard. Tokens are signed with the session key, which includes the
  password hash: changing the password revokes them.
- Every save emits a storage `change` event; `server/live.mjs` streams it to tabs (`/api/events`)
  with `by` (the agent's name) or `client` (the tab that saved). Tabs report what they have open
  to `/api/presence`, which `get_user_context` reads.
- In the client, `sync.js` takes remote versions through `pullRemote()`: adopt when the tab is
  clean, `mergeDocs()` (`src/core/merge.js`) when it is not, also on a 409. `applyRemote` pushes the
  old doc onto the undo stack, so Undo reverts Claude's change. The conflict dialog is the fallback
  only when a merge cannot run.

### Fonts

The interface is Instrument Sans; anything the user types (topics, titles, outline) is Inter,
because Instrument Sans has no Vietnamese. Topic text is measured on a canvas before layout, so
`io/fonts.js` waits for Inter and re-measures whenever another subset loads. Exports embed the
Inter subsets a map uses (`exportFontCss`) because an SVG drawn into an `<img>` cannot see page fonts.

### Server

- `server/storage.mjs`: atomic writes (temp file, fsync, rename), one queue per map, revisions,
  history snapshots (one per 10 minutes, 30 kept), trash. `validateThumb` accepts only the
  silhouette's numeric shape; `test/core.test.mjs` checks every layout and theme against it.
- `server/auth.mjs`: one password from `OMNIMAP_PASSWORD`; HMAC-signed expiry cookie; lockout.
- Writes must be JSON and same-origin (CSRF); see the CSP in `server.mjs` before adding any
  external resource. The app makes no third-party requests and should keep it that way.

## Design

Tokens in `src/styles/tokens.css`, dealt by the taste skill: palette white-link-blue (white, ink
#111, one blue accent #1a4be0), type Instrument Sans + DM Mono, soft radius 8/12/20. One button
pair (filled accent for the one main action, tonal for the rest), hover lifts 1px and press sinks,
cards lift 2px. No violet or lavender anywhere in the interface or the default map themes.
User stories and the roadmap: `docs/user-stories.md`.
