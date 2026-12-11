/**
 * Document model.
 *
 * A map is a flat, normalized node table. That makes lookups O(1), makes undo a
 * cheap shallow snapshot, and keeps the outline panel and layout engine reading
 * from exactly the same source. Every mutation here is pure: it returns a new
 * doc and never touches the one it was given.
 */

import { newId, newDocId } from './ids.js'
import { migrateThemeId, DEFAULT_THEME } from './themes.js'

export const SCHEMA_VERSION = 3

export const LAYOUT_IDS = ['mindmap', 'logic-right', 'org', 'timeline', 'fishbone']

export const DEFAULT_CANVAS_NOTE_W = 200
export const DEFAULT_CANVAS_NOTE_H = 120

export function createNode(text = '', patch = {}) {
  return {
    id: newId(),
    text,
    note: '',
    link: '',
    icons: [],
    collapsed: false,
    parentId: null,
    childIds: [],
    style: {},
    showNoteInline: false,
    ...patch,
  }
}

export function createCanvasNote(patch = {}) {
  return {
    id: newId(),
    text: '',
    x: 0,
    y: 0,
    w: DEFAULT_CANVAS_NOTE_W,
    h: DEFAULT_CANVAS_NOTE_H,
    style: {},
    ...patch,
  }
}

export function createDoc({ title = 'Untitled map', rootText = 'Central topic', layout = 'mindmap', themeId = DEFAULT_THEME } = {}) {
  const root = createNode(rootText)
  return {
    schema: SCHEMA_VERSION,
    id: newDocId(),
    title,
    layout,
    themeId,
    connector: null, // null = follow the theme
    rootId: root.id,
    nodes: { [root.id]: root },
    canvasNotes: {},
    showAllNotes: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

/* ── Reads ─────────────────────────────────────────────────────── */

export const getNode = (doc, id) => doc.nodes[id]

export function childrenOf(doc, id) {
  const node = doc.nodes[id]
  if (!node) return []
  return node.childIds.map((c) => doc.nodes[c]).filter(Boolean)
}

export function getDepth(doc, id) {
  let depth = 0
  let cur = doc.nodes[id]
  while (cur && cur.parentId) {
    depth += 1
    cur = doc.nodes[cur.parentId]
  }
  return depth
}

/** Root → node, inclusive. */
export function getPath(doc, id) {
  const path = []
  let cur = doc.nodes[id]
  while (cur) {
    path.unshift(cur.id)
    cur = cur.parentId ? doc.nodes[cur.parentId] : null
  }
  return path
}

/** Index of the level-1 ancestor among the root's children; -1 for the root itself. */
export function getBranchIndex(doc, id) {
  const path = getPath(doc, id)
  if (path.length < 2) return -1
  return doc.nodes[doc.rootId].childIds.indexOf(path[1])
}

export function indexInParent(doc, id) {
  const node = doc.nodes[id]
  if (!node || !node.parentId) return -1
  return doc.nodes[node.parentId].childIds.indexOf(id)
}

/** Preorder walk. Return `false` from `visit` to skip a subtree. */
export function walk(doc, fromId, visit, depth = 0) {
  const node = doc.nodes[fromId]
  if (!node) return
  if (visit(node, depth) === false) return
  for (const childId of node.childIds) walk(doc, childId, visit, depth + 1)
}

/** All ids in a subtree, including the root of it. */
export function collectSubtree(doc, id) {
  const out = []
  walk(doc, id, (n) => { out.push(n.id) })
  return out
}

export function isDescendant(doc, ancestorId, id) {
  let cur = doc.nodes[id]
  while (cur && cur.parentId) {
    if (cur.parentId === ancestorId) return true
    cur = doc.nodes[cur.parentId]
  }
  return false
}

/** Ids reachable without expanding a collapsed node — what the canvas draws. */
export function visibleIds(doc) {
  const out = []
  walk(doc, doc.rootId, (n) => {
    out.push(n.id)
    if (n.collapsed) return false
  })
  return out
}

export function countDescendants(doc, id) {
  return collectSubtree(doc, id).length - 1
}

/* ── Writes ────────────────────────────────────────────────────── */

function withNodes(doc, updates) {
  return { ...doc, nodes: { ...doc.nodes, ...updates }, updatedAt: Date.now() }
}

export function setDocMeta(doc, patch) {
  return { ...doc, ...patch, updatedAt: Date.now() }
}

export function updateNode(doc, id, patch) {
  const node = doc.nodes[id]
  if (!node) return doc
  return withNodes(doc, { [id]: { ...node, ...patch } })
}

export function updateNodes(doc, ids, patch) {
  const updates = {}
  for (const id of ids) {
    const node = doc.nodes[id]
    if (node) updates[id] = { ...node, ...patch }
  }
  return withNodes(doc, updates)
}

/** Merge into a node's style overrides; a value of `null` clears that override. */
export function styleNodes(doc, ids, patch) {
  const updates = {}
  for (const id of ids) {
    const node = doc.nodes[id]
    if (!node) continue
    const style = { ...node.style, ...patch }
    for (const key of Object.keys(patch)) {
      if (patch[key] === null || patch[key] === undefined) delete style[key]
    }
    updates[id] = { ...node, style }
  }
  return withNodes(doc, updates)
}

export function addChild(doc, parentId, text = '', index = null) {
  const parent = doc.nodes[parentId]
  if (!parent) return { doc, id: null }

  const child = createNode(text, { parentId })
  const childIds = [...parent.childIds]
  childIds.splice(index == null ? childIds.length : index, 0, child.id)

  return {
    doc: withNodes(doc, {
      [parentId]: { ...parent, childIds, collapsed: false },
      [child.id]: child,
    }),
    id: child.id,
  }
}

export function addSibling(doc, siblingId, text = '', after = true) {
  const sibling = doc.nodes[siblingId]
  if (!sibling || !sibling.parentId) return addChild(doc, siblingId, text)
  const at = indexInParent(doc, siblingId) + (after ? 1 : 0)
  return addChild(doc, sibling.parentId, text, at)
}

/**
 * Delete nodes and their subtrees. The root is never deleted — clearing it just
 * empties its text. Returns the doc plus a sensible next selection so callers
 * do not leave the user with nothing selected.
 */
export function removeNodes(doc, ids) {
  const targets = ids.filter((id) => id !== doc.rootId && doc.nodes[id])
  if (!targets.length) return { doc, nextSelection: [] }

  // Drop nodes already covered by another target's subtree.
  const roots = targets.filter((id) => !targets.some((o) => o !== id && isDescendant(doc, o, id)))

  const first = doc.nodes[roots[0]]
  const parentId = first.parentId
  const siblingIdx = indexInParent(doc, roots[0])

  const nodes = { ...doc.nodes }
  const touchedParents = new Map()

  for (const id of roots) {
    const node = nodes[id]
    if (!node) continue
    for (const descendant of collectSubtree(doc, id)) delete nodes[descendant]
    const list = touchedParents.get(node.parentId) ?? [...(nodes[node.parentId]?.childIds ?? [])]
    touchedParents.set(node.parentId, list.filter((c) => c !== id))
  }

  for (const [pid, childIds] of touchedParents) {
    if (nodes[pid]) nodes[pid] = { ...nodes[pid], childIds }
  }

  const parent = nodes[parentId]
  const next = parent
    ? parent.childIds[Math.min(siblingIdx, parent.childIds.length - 1)] ?? parentId
    : doc.rootId

  return {
    doc: { ...doc, nodes, updatedAt: Date.now() },
    nextSelection: [next].filter((id) => nodes[id]),
  }
}

/** Reparent and/or reorder. Refuses moves that would create a cycle. */
export function moveNode(doc, id, newParentId, index = null) {
  const node = doc.nodes[id]
  const newParent = doc.nodes[newParentId]
  if (!node || !newParent) return doc
  if (id === doc.rootId) return doc
  if (id === newParentId || isDescendant(doc, id, newParentId)) return doc

  const oldParent = doc.nodes[node.parentId]
  if (!oldParent) return doc

  const updates = {}

  if (oldParent.id === newParentId) {
    const childIds = oldParent.childIds.filter((c) => c !== id)
    const at = index == null ? childIds.length : Math.max(0, Math.min(index, childIds.length))
    childIds.splice(at, 0, id)
    updates[oldParent.id] = { ...oldParent, childIds }
  } else {
    updates[oldParent.id] = { ...oldParent, childIds: oldParent.childIds.filter((c) => c !== id) }
    const childIds = [...newParent.childIds]
    childIds.splice(index == null ? childIds.length : index, 0, id)
    updates[newParentId] = { ...newParent, childIds, collapsed: false }
    updates[id] = { ...node, parentId: newParentId }
  }

  return withNodes(doc, updates)
}

/** Make a node a child of its previous sibling. */
export function indentNode(doc, id) {
  const node = doc.nodes[id]
  if (!node || !node.parentId) return doc
  const idx = indexInParent(doc, id)
  if (idx <= 0) return doc
  const newParentId = doc.nodes[node.parentId].childIds[idx - 1]
  return moveNode(doc, id, newParentId)
}

/** Make a node the next sibling of its parent. */
export function outdentNode(doc, id) {
  const node = doc.nodes[id]
  if (!node || !node.parentId) return doc
  const parent = doc.nodes[node.parentId]
  if (!parent.parentId) return doc // parent is the root — nowhere to go
  return moveNode(doc, id, parent.parentId, indexInParent(doc, parent.id) + 1)
}

/** Shift a node among its siblings by `delta` positions. */
export function reorderNode(doc, id, delta) {
  const node = doc.nodes[id]
  if (!node || !node.parentId) return doc
  const idx = indexInParent(doc, id)
  const next = idx + delta
  const siblings = doc.nodes[node.parentId].childIds
  if (next < 0 || next >= siblings.length) return doc
  return moveNode(doc, id, node.parentId, next)
}

export function toggleCollapse(doc, id, force = null) {
  const node = doc.nodes[id]
  if (!node || !node.childIds.length) return doc
  return updateNode(doc, id, { collapsed: force == null ? !node.collapsed : force })
}

export function setCollapsedAll(doc, collapsed) {
  const updates = {}
  for (const node of Object.values(doc.nodes)) {
    if (node.id !== doc.rootId && node.childIds.length) {
      updates[node.id] = { ...node, collapsed }
    }
  }
  return withNodes(doc, updates)
}

/* ── Copy / paste ──────────────────────────────────────────────── */

/** Detach a subtree into a portable clipboard payload. */
export function cloneSubtree(doc, id) {
  const ids = collectSubtree(doc, id)
  const nodes = {}
  for (const nodeId of ids) nodes[nodeId] = doc.nodes[nodeId]
  return { rootId: id, nodes: JSON.parse(JSON.stringify(nodes)) }
}

/** Insert a clipboard payload under `parentId`, giving every node a fresh id. */
export function pasteSubtree(doc, parentId, clip) {
  const parent = doc.nodes[parentId]
  if (!parent || !clip?.nodes?.[clip.rootId]) return { doc, id: null }

  const idMap = new Map()
  for (const oldId of Object.keys(clip.nodes)) idMap.set(oldId, newId())

  const updates = {}
  for (const [oldId, node] of Object.entries(clip.nodes)) {
    const id = idMap.get(oldId)
    updates[id] = {
      ...node,
      id,
      parentId: idMap.get(node.parentId) ?? null,
      childIds: node.childIds.map((c) => idMap.get(c)).filter(Boolean),
    }
  }

  const newRootId = idMap.get(clip.rootId)
  updates[newRootId] = { ...updates[newRootId], parentId }
  updates[parentId] = {
    ...parent,
    childIds: [...parent.childIds, newRootId],
    collapsed: false,
  }

  return { doc: withNodes(doc, updates), id: newRootId }
}

/** Duplicate a node in place, as its next sibling. */
export function duplicateNode(doc, id) {
  const node = doc.nodes[id]
  if (!node || !node.parentId) return { doc, id: null }
  const clip = cloneSubtree(doc, id)
  const result = pasteSubtree(doc, node.parentId, clip)
  if (!result.id) return result
  return { doc: moveNode(result.doc, result.id, node.parentId, indexInParent(doc, id) + 1), id: result.id }
}

/* ── Canvas notes ──────────────────────────────────────────────── */

export function addCanvasNote(doc, patch = {}) {
  const note = createCanvasNote(patch)
  return {
    doc: { ...doc, canvasNotes: { ...doc.canvasNotes, [note.id]: note }, updatedAt: Date.now() },
    id: note.id,
  }
}

export function updateCanvasNote(doc, id, patch) {
  const note = doc.canvasNotes?.[id]
  if (!note) return doc
  return {
    ...doc,
    canvasNotes: { ...doc.canvasNotes, [id]: { ...note, ...patch } },
    updatedAt: Date.now(),
  }
}

export function removeCanvasNote(doc, id) {
  if (!doc.canvasNotes?.[id]) return doc
  const canvasNotes = { ...doc.canvasNotes }
  delete canvasNotes[id]
  return { ...doc, canvasNotes, updatedAt: Date.now() }
}

/* ── Import hygiene ────────────────────────────────────────────── */

/**
 * Repair an untrusted doc (a loaded file, a stale autosave). Rebuilds parent
 * links from `childIds`, drops orphans and dangling references, and fills in
 * any fields added since the file was written.
 */
export function sanitizeDoc(raw) {
  if (!raw || typeof raw !== 'object' || !raw.nodes || !raw.rootId) {
    throw new Error('Not a valid mind map file')
  }
  if (!raw.nodes[raw.rootId]) throw new Error('Map file has no root topic')

  const nodes = {}
  for (const [id, node] of Object.entries(raw.nodes)) {
    if (!node || typeof node !== 'object') continue
    nodes[id] = {
      ...createNode(''),
      ...node,
      id,
      text: typeof node.text === 'string' ? node.text : '',
      note: typeof node.note === 'string' ? node.note : '',
      link: typeof node.link === 'string' ? node.link : '',
      icons: Array.isArray(node.icons) ? node.icons.filter((i) => typeof i === 'string') : [],
      collapsed: Boolean(node.collapsed),
      style: node.style && typeof node.style === 'object' ? node.style : {},
      childIds: Array.isArray(node.childIds) ? node.childIds.filter((c) => raw.nodes[c]) : [],
      showNoteInline: Boolean(node.showNoteInline),
    }
  }

  const canvasNotes = {}
  if (raw.canvasNotes && typeof raw.canvasNotes === 'object') {
    for (const [id, note] of Object.entries(raw.canvasNotes)) {
      if (!note || typeof note !== 'object') continue
      if (typeof note.x !== 'number' || typeof note.y !== 'number') continue
      canvasNotes[id] = {
        ...createCanvasNote(),
        ...note,
        id,
        text: typeof note.text === 'string' ? note.text : '',
        w: Number.isFinite(note.w) ? note.w : DEFAULT_CANVAS_NOTE_W,
        h: Number.isFinite(note.h) ? note.h : DEFAULT_CANVAS_NOTE_H,
        style: note.style && typeof note.style === 'object' ? note.style : {},
      }
    }
  }

  // Rebuild parent links, breaking any cycles by first-visit-wins.
  const seen = new Set([raw.rootId])
  nodes[raw.rootId].parentId = null
  const queue = [raw.rootId]
  while (queue.length) {
    const id = queue.shift()
    const kept = []
    for (const childId of nodes[id].childIds) {
      if (!nodes[childId] || seen.has(childId)) continue
      seen.add(childId)
      nodes[childId].parentId = id
      kept.push(childId)
      queue.push(childId)
    }
    nodes[id].childIds = kept
  }

  // Anything unreachable from the root is dropped.
  for (const id of Object.keys(nodes)) if (!seen.has(id)) delete nodes[id]

  return {
    schema: SCHEMA_VERSION,
    id: typeof raw.id === 'string' ? raw.id : newDocId(),
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : 'Untitled map',
    layout: LAYOUT_IDS.includes(raw.layout) ? raw.layout : 'mindmap',
    // Mindmap Studio's indigo and sunset themes were renamed; old files keep a look.
    themeId: migrateThemeId(raw.themeId),
    connector: typeof raw.connector === 'string' ? raw.connector : null,
    rootId: raw.rootId,
    nodes,
    canvasNotes,
    showAllNotes: Boolean(raw.showAllNotes),
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  }
}

/** Build a doc from a nested `{text, children:[]}` tree — used by all importers. */
export function docFromTree(tree, meta = {}) {
  const nodes = {}

  const build = (spec, parentId) => {
    const node = createNode(spec.text ?? '', {
      parentId,
      note: spec.note ?? '',
      link: spec.link ?? '',
      icons: spec.icons ?? [],
      showNoteInline: Boolean(spec.showNoteInline),
    })
    nodes[node.id] = node
    node.childIds = (spec.children ?? []).map((child) => build(child, node.id))
    return node.id
  }

  const rootId = build(tree, null)
  return {
    ...createDoc(),
    ...meta,
    rootId,
    nodes,
  }
}

/** Inverse of `docFromTree` — used by all exporters. */
export function treeFromDoc(doc, fromId = doc.rootId) {
  const node = doc.nodes[fromId]
  if (!node) return null
  return {
    text: node.text,
    note: node.note,
    link: node.link,
    icons: node.icons,
    showNoteInline: node.showNoteInline,
    children: node.childIds.map((id) => treeFromDoc(doc, id)).filter(Boolean),
  }
}