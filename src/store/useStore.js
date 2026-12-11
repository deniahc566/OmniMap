/**
 * Application state.
 *
 * Every document mutation funnels through `commit`, which is the only place
 * history is pushed. Commands below are shared verbatim by the keyboard
 * handler, the toolbar, the outline panel and the inspector, so a feature only
 * ever has to be implemented once.
 */

import { create } from 'zustand'
import * as M from '../core/model.js'
import { getLayout } from '../core/layout.js'
import { fromMarkdown } from '../io/markdown.js'
import { fold } from '../core/text.js'

const HISTORY_LIMIT = 150
const ZOOM_MIN = 0.15
const ZOOM_MAX = 4

const narrow = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 760px)').matches

const DEFAULT_UI = {
  outlineOpen: false,
  inspectorOpen: !narrow,
  inspectorTab: 'style',
  minimapOpen: !narrow,
  searchOpen: false,
  query: '',
  searchIndex: 0,
  /** null | 'pdf' | 'palette' | 'shortcuts' | 'history' */
  dialog: null,
  /** Which popover the topic toolbar has open: null | 'color' | 'icon' */
  popover: null,
}

/** Clipboard payloads written to the system clipboard carry this marker. */
export const CLIP_MIME = 'application/x-omnimap'

export const useStore = create((set, get) => ({
  doc: M.createDoc(),
  past: [],
  future: [],
  coalesceKey: null,

  selection: [],
  selectedNoteId: null,
  editing: null, // { kind: 'node'|'note', id, seed } — seed replaces the text on start
  clipboard: null,

  view: { tx: 0, ty: 0, k: 1 },
  viewport: { w: 1200, h: 800 },
  /** Set once the user pans or zooms by hand, which stops resize auto-fitting. */
  viewTouched: false,
  /** A pan, drag or pinch is under way: floating controls step aside. */
  interacting: false,
  /** Bumped when a web font loads, so layout re-measures. */
  layoutTick: 0,
  ui: { ...DEFAULT_UI },
  toast: null,
  dirty: false,

  /** Save state for the open map; written by the sync controller. */
  sync: { status: 'idle', rev: 0, savedAt: 0, message: '' },

  /** Topics another tab or Claude just changed, ringed for a moment: { ids, at }. */
  flash: null,

  /* ── History ─────────────────────────────────────────────────── */

  /**
   * @param recipe   doc => doc, or a doc
   * @param coalesce merge with the previous entry when the key matches (typing)
   * @param select   selection to apply alongside the change
   */
  commit: (recipe, { coalesce = null, select } = {}) => set((s) => {
    const next = typeof recipe === 'function' ? recipe(s.doc) : recipe
    if (!next || next === s.doc) return select ? { selection: select } : {}

    const merge = coalesce !== null && coalesce === s.coalesceKey && s.past.length > 0
    return {
      doc: next,
      past: merge ? s.past : [...s.past, s.doc].slice(-HISTORY_LIMIT),
      future: [],
      coalesceKey: coalesce,
      dirty: true,
      ...(select ? { selection: select } : {}),
    }
  }),

  undo: () => set((s) => {
    if (!s.past.length) return {}
    const prev = s.past[s.past.length - 1]
    return {
      doc: prev,
      past: s.past.slice(0, -1),
      future: [s.doc, ...s.future].slice(0, HISTORY_LIMIT),
      coalesceKey: null,
      editing: null,
      dirty: true,
      selection: s.selection.filter((id) => prev.nodes[id]),
    }
  }),

  redo: () => set((s) => {
    if (!s.future.length) return {}
    const next = s.future[0]
    return {
      doc: next,
      past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
      future: s.future.slice(1),
      coalesceKey: null,
      editing: null,
      dirty: true,
      selection: s.selection.filter((id) => next.nodes[id]),
    }
  }),

  /* ── Selection ───────────────────────────────────────────────── */

  select: (ids) => set({ selection: Array.isArray(ids) ? ids : [ids] }),

  toggleSelect: (id) => set((s) => ({
    selection: s.selection.includes(id)
      ? s.selection.filter((x) => x !== id)
      : [...s.selection, id],
  })),

  /** Extend the selection to cover every node between the anchor and `id`. */
  selectRange: (id) => set((s) => {
    const anchor = s.selection[s.selection.length - 1]
    if (!anchor) return { selection: [id] }
    const order = M.visibleIds(s.doc)
    const a = order.indexOf(anchor)
    const b = order.indexOf(id)
    if (a < 0 || b < 0) return { selection: [id] }
    const span = order.slice(Math.min(a, b), Math.max(a, b) + 1)
    return { selection: [...new Set([...s.selection, ...span])] }
  }),

  selectAll: () => set((s) => ({ selection: M.visibleIds(s.doc) })),
  clearSelection: () => set({ selection: [], selectedNoteId: null }),

  primary: () => {
    const s = get()
    return s.selection[s.selection.length - 1] ?? null
  },

  /* ── Editing ─────────────────────────────────────────────────── */

  startEdit: (id, seed = null) => {
    const target = id ?? get().primary()
    if (!target || !get().doc.nodes[target]) return
    set({ editing: { kind: 'node', id: target, seed }, selection: [target], selectedNoteId: null })
  },

  startEditNote: (id, seed = null) => {
    if (!id || !get().doc.canvasNotes?.[id]) return
    set({ editing: { kind: 'note', id, seed }, selectedNoteId: id, selection: [] })
  },

  stopEdit: () => set({ editing: null, coalesceKey: null }),

  setText: (id, text) => get().commit(
    (doc) => M.updateNode(doc, id, { text }),
    { coalesce: `text:${id}` }
  ),

  /* ── Structure ───────────────────────────────────────────────── */

  addChild: (parentId = null) => {
    const s = get()
    const target = parentId ?? s.primary() ?? s.doc.rootId
    const { doc, id } = M.addChild(s.doc, target)
    if (!id) return
    s.commit(doc, { select: [id] })
    set({ editing: { kind: 'node', id, seed: '' } })
  },

  addSibling: (siblingId = null) => {
    const s = get()
    const target = siblingId ?? s.primary()
    if (!target) return s.addChild(s.doc.rootId)
    const { doc, id } = M.addSibling(s.doc, target)
    if (!id) return
    s.commit(doc, { select: [id] })
    set({ editing: { kind: 'node', id, seed: '' } })
  },

  deleteSelection: () => {
    const s = get()
    if (s.selectedNoteId) {
      s.removeCanvasNote(s.selectedNoteId)
      return
    }
    if (!s.selection.length) return
    const { doc, nextSelection } = M.removeNodes(s.doc, s.selection)
    if (doc === s.doc) return s.notify('The central topic cannot be deleted')
    s.commit(doc, { select: nextSelection })
    set({ editing: null })
  },

  indent: () => {
    const s = get()
    const id = s.primary()
    if (id) s.commit((doc) => M.indentNode(doc, id))
  },

  outdent: () => {
    const s = get()
    const id = s.primary()
    if (id) s.commit((doc) => M.outdentNode(doc, id))
  },

  reorder: (delta) => {
    const s = get()
    const id = s.primary()
    if (id) s.commit((doc) => M.reorderNode(doc, id, delta))
  },

  moveNode: (id, parentId, index) => get().commit((doc) => M.moveNode(doc, id, parentId, index)),

  toggleCollapse: (id = null) => {
    const s = get()
    const target = id ?? s.primary()
    if (target) s.commit((doc) => M.toggleCollapse(doc, target))
  },

  collapseAll: (collapsed) => get().commit((doc) => M.setCollapsedAll(doc, collapsed)),

  /* ── Clipboard ───────────────────────────────────────────────── */

  /** Copy the primary topic's branch; returns the payload for the system clipboard. */
  copy: () => {
    const s = get()
    const id = s.primary()
    if (!id) return null
    const clip = M.cloneSubtree(s.doc, id)
    set({ clipboard: clip })
    return clip
  },

  cut: () => {
    const s = get()
    const id = s.primary()
    if (!id || id === s.doc.rootId) return null
    const clip = M.cloneSubtree(s.doc, id)
    set({ clipboard: clip })
    const { doc, nextSelection } = M.removeNodes(s.doc, [id])
    s.commit(doc, { select: nextSelection })
    return clip
  },

  paste: (clip = null) => {
    const s = get()
    const payload = clip ?? s.clipboard
    const target = s.primary() ?? s.doc.rootId
    if (!payload) return
    const { doc, id } = M.pasteSubtree(s.doc, target, payload)
    if (id) s.commit(doc, { select: [id] })
  },

  /**
   * Paste plain text: one line becomes one topic, and an indented list or a
   * Markdown outline becomes a branch with the same nesting.
   */
  pasteText: (text) => {
    const s = get()
    const clean = String(text ?? '').replace(/\r\n?/g, '\n').trim()
    if (!clean) return
    const target = s.primary() ?? s.doc.rootId
    const lines = clean.split('\n').filter((l) => l.trim())
    const looksLikeList = lines.length > 1 || /^\s*([-*+]|\d+[.)]|#{1,6})\s/.test(lines[0])

    let doc = s.doc
    const added = []
    if (!looksLikeList) {
      const result = M.addChild(doc, target, clean.slice(0, 2000))
      doc = result.doc
      added.push(result.id)
    } else {
      // Plain indented lines read as a list too.
      const asList = lines.map((l) => (/^\s*([-*+]|\d+[.)]|#{1,6})\s/.test(l) ? l : l.replace(/^(\s*)/, '$1- '))).join('\n')
      const imported = fromMarkdown(asList, '')
      const root = imported.nodes[imported.rootId]
      for (const childId of root.childIds) {
        const result = M.pasteSubtree(doc, target, M.cloneSubtree(imported, childId))
        doc = result.doc
        if (result.id) added.push(result.id)
      }
    }
    if (added.length) {
      s.commit(doc, { select: added })
      s.notify(added.length === 1 ? 'Pasted 1 topic' : `Pasted ${added.length} topics`)
    }
  },

  duplicate: () => {
    const s = get()
    const id = s.primary()
    if (!id) return
    const { doc, id: copyId } = M.duplicateNode(s.doc, id)
    if (copyId) s.commit(doc, { select: [copyId] })
  },

  /* ── Node content & style ────────────────────────────────────── */

  styleSelection: (patch) => {
    const s = get()
    if (s.selection.length) s.commit((doc) => M.styleNodes(doc, s.selection, patch))
  },

  clearStyle: () => {
    const s = get()
    if (s.selection.length) s.commit((doc) => M.updateNodes(doc, s.selection, { style: {} }))
  },

  setNote: (id, note) => get().commit((doc) => M.updateNode(doc, id, { note }), { coalesce: `note:${id}` }),
  setLink: (id, link) => get().commit((doc) => M.updateNode(doc, id, { link }), { coalesce: `link:${id}` }),

  toggleNodeInlineNote: (id) => get().commit((doc) => {
    const node = doc.nodes[id]
    if (!node) return doc
    return M.updateNode(doc, id, { showNoteInline: !node.showNoteInline })
  }),

  setShowAllNotes: (v) => get().commit((doc) => M.setDocMeta(doc, { showAllNotes: Boolean(v) })),

  /* ── Canvas notes ────────────────────────────────────────────── */

  addCanvasNote: (x, y, patch = {}) => {
    const s = get()
    const { doc, id } = M.addCanvasNote(s.doc, {
      x: x - M.DEFAULT_CANVAS_NOTE_W / 2,
      y: y - M.DEFAULT_CANVAS_NOTE_H / 2,
      ...patch,
    })
    s.commit(doc)
    set({
      selection: [],
      selectedNoteId: id,
      editing: { kind: 'note', id, seed: '' },
    })
    return id
  },

  setCanvasNoteText: (id, text) => get().commit(
    (doc) => M.updateCanvasNote(doc, id, { text }),
    { coalesce: `canvas-note-text:${id}` }
  ),

  moveCanvasNote: (id, x, y) => get().commit(
    (doc) => M.updateCanvasNote(doc, id, { x, y }),
    { coalesce: `canvas-note-move:${id}` }
  ),

  removeCanvasNote: (id) => {
    const s = get()
    if (!s.doc.canvasNotes?.[id]) return
    s.commit((doc) => M.removeCanvasNote(doc, id))
    set((state) => ({
      selectedNoteId: state.selectedNoteId === id ? null : state.selectedNoteId,
      editing: state.editing?.kind === 'note' && state.editing.id === id ? null : state.editing,
    }))
  },

  selectCanvasNote: (id) => set({ selectedNoteId: id, selection: [] }),
  clearNoteSelection: () => set({ selectedNoteId: null }),

  toggleIcon: (id, icon) => get().commit((doc) => {
    const node = doc.nodes[id]
    if (!node) return doc
    const icons = node.icons.includes(icon)
      ? node.icons.filter((i) => i !== icon)
      : [...node.icons, icon]
    return M.updateNode(doc, id, { icons })
  }),

  /* ── Document meta ───────────────────────────────────────────── */

  setTitle: (title) => get().commit((doc) => M.setDocMeta(doc, { title }), { coalesce: 'title' }),
  /** Changing layout moves everything, so reframe rather than stranding the
   *  user wherever the old geometry happened to leave them. */
  setLayout: (layout) => {
    if (get().doc.layout === layout) return
    get().commit((doc) => M.setDocMeta(doc, { layout }))
    get().fitToScreen()
  },
  setTheme: (themeId) => get().commit((doc) => M.setDocMeta(doc, { themeId })),
  setConnector: (connector) => get().commit((doc) => M.setDocMeta(doc, { connector })),

  /** Replace the whole document — used by New, Open and the map library. */
  loadDoc: (doc, { resetHistory = true, dirty = false, editRoot = false } = {}) => {
    set((s) => ({
      doc,
      past: resetHistory ? [] : [...s.past, s.doc].slice(-HISTORY_LIMIT),
      future: [],
      coalesceKey: null,
      selection: [doc.rootId],
      selectedNoteId: null,
      editing: editRoot ? { kind: 'node', id: doc.rootId, seed: null } : null,
      dirty,
      ui: { ...s.ui, searchOpen: false, query: '', dialog: null, popover: null },
    }))
    get().fitToScreen()
  },

  /** Swap in another version of the open map as one undoable edit. */
  replaceDoc: (doc) => {
    get().commit({ ...doc, id: get().doc.id, updatedAt: Date.now() })
    set((s) => ({ selection: [doc.rootId], editing: null, selectedNoteId: null }))
    get().fitToScreen()
  },

  /**
   * Take in a version that came from the server (Claude's edit, another tab,
   * or a merge with one). It joins the undo history, so Undo takes it back.
   */
  applyRemote: (doc, { dirty = false, flashIds = [] } = {}) => {
    const at = Date.now()
    set((s) => ({
      doc,
      past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
      future: [],
      coalesceKey: null,
      dirty,
      selection: s.selection.filter((id) => doc.nodes[id]),
      selectedNoteId: s.selectedNoteId && doc.canvasNotes?.[s.selectedNoteId] ? s.selectedNoteId : null,
      editing: s.editing && (s.editing.kind === 'note' ? doc.canvasNotes?.[s.editing.id] : doc.nodes[s.editing.id]) ? s.editing : null,
      flash: flashIds.length ? { ids: new Set(flashIds), at } : s.flash,
    }))
    if (flashIds.length) {
      setTimeout(() => {
        if (get().flash?.at === at) set({ flash: null })
      }, 2600)
    }
  },

  markClean: () => set({ dirty: false }),
  setSync: (patch) => set((s) => ({ sync: { ...s.sync, ...patch } })),
  bumpLayout: () => set((s) => ({ layoutTick: s.layoutTick + 1 })),
  setInteracting: (interacting) => {
    if (get().interacting !== interacting) set({ interacting })
  },

  /* ── View ────────────────────────────────────────────────────── */

  setViewport: (w, h) => set({ viewport: { w, h } }),
  setView: (view) => set((s) => ({ view: { ...s.view, ...view }, viewTouched: true })),
  panBy: (dx, dy) => set((s) => ({
    view: { ...s.view, tx: s.view.tx + dx, ty: s.view.ty + dy },
    viewTouched: true,
  })),

  /** Zoom about a fixed screen point so the content under the cursor stays put. */
  zoomAt: (factor, screenX, screenY) => set((s) => {
    const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s.view.k * factor))
    const scale = k / s.view.k
    return {
      viewTouched: true,
      view: {
        k,
        tx: screenX - (screenX - s.view.tx) * scale,
        ty: screenY - (screenY - s.view.ty) * scale,
      },
    }
  }),

  zoomBy: (factor) => {
    const { viewport, zoomAt } = get()
    zoomAt(factor, viewport.w / 2, viewport.h / 2)
  },

  zoomTo: (k) => set((s) => {
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, k))
    const scale = next / s.view.k
    const { w, h } = s.viewport
    return {
      viewTouched: true,
      view: {
        k: next,
        tx: w / 2 - (w / 2 - s.view.tx) * scale,
        ty: h / 2 - (h / 2 - s.view.ty) * scale,
      },
    }
  }),

  /** Scale and centre the whole map inside the viewport. */
  fitToScreen: (pad = null) => {
    const s = get()
    const { bounds } = getLayout(s.doc)
    const { w, h } = s.viewport
    const padding = pad ?? Math.max(24, Math.min(88, w * 0.07))
    if (!bounds.width || !bounds.height) return

    const k = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, Math.min((w - padding * 2) / bounds.width, (h - padding * 2) / bounds.height, 1.6))
    )
    set({
      viewTouched: false,
      view: {
        k,
        tx: w / 2 - (bounds.minX + bounds.width / 2) * k,
        ty: h / 2 - (bounds.minY + bounds.height / 2) * k,
      },
    })
  },

  /** Centre the view on one node without changing zoom. */
  centerOn: (id) => {
    const s = get()
    const box = getLayout(s.doc).boxes[id]
    if (!box) return
    const { w, h } = s.viewport
    set({
      view: {
        ...s.view,
        tx: w / 2 - (box.x + box.w / 2) * s.view.k,
        ty: h / 2 - (box.y + box.h / 2) * s.view.k,
      },
    })
  },

  /** Pan the minimum amount needed to bring a node fully into view. */
  revealNode: (id, margin = 60) => {
    const s = get()
    const box = getLayout(s.doc).boxes[id]
    if (!box) return
    const { k, tx, ty } = s.view
    const { w, h } = s.viewport

    const left = box.x * k + tx
    const top = box.y * k + ty
    const right = left + box.w * k
    const bottom = top + box.h * k

    let dx = 0
    let dy = 0
    if (left < margin) dx = margin - left
    else if (right > w - margin) dx = w - margin - right
    if (top < margin) dy = margin - top
    else if (bottom > h - margin) dy = h - margin - bottom

    if (dx || dy) set({ view: { k, tx: tx + dx, ty: ty + dy } })
  },

  /**
   * Move the selection geometrically. Works in every layout because it reads
   * the placed boxes rather than assuming a tree direction.
   */
  navigate: (direction) => {
    const s = get()
    const from = s.primary()
    const { boxes } = getLayout(s.doc)
    const origin = boxes[from]
    if (!origin) {
      const first = M.visibleIds(s.doc)[0]
      if (first) s.select([first])
      return
    }

    const cx = origin.x + origin.w / 2
    const cy = origin.y + origin.h / 2
    const axis = direction === 'left' || direction === 'right' ? 'x' : 'y'
    const sign = direction === 'right' || direction === 'down' ? 1 : -1

    let best = null
    let bestScore = Infinity

    for (const [id, box] of Object.entries(boxes)) {
      if (id === from) continue
      const dx = box.x + box.w / 2 - cx
      const dy = box.y + box.h / 2 - cy
      const along = axis === 'x' ? dx * sign : dy * sign
      const across = axis === 'x' ? Math.abs(dy) : Math.abs(dx)
      if (along <= 1) continue
      // Prefer near-in-line candidates: drifting sideways costs three times as
      // much as distance in the direction of travel.
      const score = along + across * 3
      if (score < bestScore) { bestScore = score; best = id }
    }

    if (best) {
      set({ selection: [best] })
      get().revealNode(best)
    }
  },

  /* ── UI ──────────────────────────────────────────────────────── */

  setUi: (patch) => set((s) => ({ ui: { ...s.ui, ...patch } })),
  toggleUi: (key) => set((s) => ({ ui: { ...s.ui, [key]: !s.ui[key] } })),

  /**
   * @param action optional { label, run } shown as a button in the toast
   */
  notify: (message, tone = 'info', action = null, duration = action ? 6000 : 2600) => {
    const at = Date.now()
    set({ toast: { message, tone, action, at } })
    setTimeout(() => {
      if (get().toast?.at === at) set({ toast: null })
    }, duration)
  },
  dismissToast: () => set({ toast: null }),
}))

/** Ids matching the current search query, as a Set for cheap lookups. */
/**
 * Topics matching a search, in reading order. Accents are ignored, so a query
 * typed without Vietnamese diacritics still finds the topic.
 */
export function searchMatches(doc, query) {
  const q = fold(query.trim())
  if (!q) return null
  const hits = []
  M.walk(doc, doc.rootId, (node) => {
    if (fold(node.text).includes(q) || fold(node.note).includes(q) || fold(node.link).includes(q)) hits.push(node.id)
  })
  return hits
}