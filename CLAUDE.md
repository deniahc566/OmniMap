# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Commands

```bash
npm install          # first-time setup
npm run dev:server   # API server on :8080, restarts on change (DATA_DIR defaults to ./data)
npm run dev          # Vite on :5273, proxies /api to :8080; without the API the app uses IndexedDB
npm run build        # client into dist/
npm start            # production server: serves dist/ and the API
npm test             # node:test, server API and core
```

The server reads `dist/` into memory at start-up: restart it after every build, or it keeps serving
the old one.

## Architecture

Client: React 19, Vite, Zustand, idb-keyval, lucide-react. Server: Node only, no npm dependencies
(`server/`). Docker image: `Dockerfile`, `docker-compose.yml`; deploy examples in `deploy/`.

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
  shows the conflict dialog. Never retry a 409 with `force` without the user choosing it.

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
