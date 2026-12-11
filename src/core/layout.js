/**
 * Layout engine.
 *
 * One tidy-tree core does the real work: it stacks each subtree along the cross
 * axis and centres every parent on the span of its children. The five layouts
 * are transforms over that core — the org chart is the horizontal tree with its
 * axes transposed, the timeline mirrors alternating subtrees about a spine, and
 * so on. Everything is measured in map coordinates; pan and zoom live in the view.
 */

import { getTheme, branchColor, resolveStyle, connectorColor } from './themes.js'
import { measureNode } from './measure.js'
import { edgePath } from './connectors.js'

export const LAYOUTS = [
  { id: 'mindmap', name: 'Mind map' },
  { id: 'logic-right', name: 'Logic chart' },
  { id: 'org', name: 'Org chart' },
  { id: 'timeline', name: 'Timeline' },
  { id: 'fishbone', name: 'Fishbone' },
]

const GAPS = {
  mindmap: { level: 62, sibling: 16 },
  'logic-right': { level: 62, sibling: 14 },
  org: { level: 54, sibling: 24 },
  timeline: { level: 46, sibling: 22 },
  fishbone: { level: 48, sibling: 18 },
}

export const CANVAS_PADDING = 120

/* ── Pass 1: measure every visible node ────────────────────────── */

function collectVisible(doc, theme, opts = {}) {
  const items = {}
  const order = []
  const rootChildIds = doc.nodes[doc.rootId]?.childIds ?? []
  const forceShowAll = Boolean(opts.forceShowAll)

  const visit = (id, depth, inherited) => {
    const node = doc.nodes[id]
    if (!node) return

    // A colour set on a topic recolours its whole branch, as a theme colour would.
    const color = node.style?.color ?? (depth === 0
      ? theme.root.fill
      : depth === 1
        ? branchColor(theme, rootChildIds.indexOf(id))
        : inherited)

    const style = resolveStyle(node, depth, color, theme)
    const showNote = forceShowAll || doc.showAllNotes || node.showNoteInline
    const metrics = measureNode(node, style, { showNote })

    items[id] = { id, node, depth, color, style, metrics, w: metrics.w, h: metrics.h }
    order.push(id)

    if (node.collapsed) return
    for (const childId of node.childIds) visit(childId, depth + 1, color)
  }

  visit(doc.rootId, 0, theme.root.fill)
  return { items, order }
}

const kidsOf = (items, id) => {
  const node = items[id]?.node
  if (!node || node.collapsed) return []
  return node.childIds.filter((c) => items[c])
}

/* ── The tidy-tree core ────────────────────────────────────────── */

/**
 * Builds a positioner over `items`.
 *
 * `dir` is +1 to grow right, -1 to grow left. `place(id, x, top)` treats `x` as
 * the node's leading edge in the direction of growth, and `top` as the top of
 * the space reserved for that whole subtree.
 */
function makeTidy(items, { dir = 1, levelGap, siblingGap }) {
  const blocks = new Map()
  const boxes = {}

  function blockOf(id) {
    if (blocks.has(id)) return blocks.get(id)
    const item = items[id]
    const kids = kidsOf(items, id)

    let block = item.h
    if (kids.length) {
      let total = 0
      kids.forEach((kid, i) => {
        total += blockOf(kid)
        if (i) total += siblingGap
      })
      block = Math.max(item.h, total)
    }
    blocks.set(id, block)
    return block
  }

  function place(id, x, top) {
    const item = items[id]
    const block = blockOf(id)
    const kids = kidsOf(items, id)
    const nodeX = dir > 0 ? x : x - item.w

    if (!kids.length) {
      boxes[id] = { x: nodeX, y: top + (block - item.h) / 2, w: item.w, h: item.h }
      return
    }

    let childrenTotal = 0
    kids.forEach((kid, i) => {
      childrenTotal += blockOf(kid)
      if (i) childrenTotal += siblingGap
    })

    const childX = dir > 0 ? x + item.w + levelGap : x - item.w - levelGap
    let cursor = top + (block - childrenTotal) / 2
    const centres = []

    for (const kid of kids) {
      place(kid, childX, cursor)
      centres.push(boxes[kid].y + boxes[kid].h / 2)
      cursor += blockOf(kid) + siblingGap
    }

    // Centre the parent on the span of its children, not on its own block —
    // this is what keeps lopsided branches looking balanced.
    const mid = (centres[0] + centres[centres.length - 1]) / 2
    boxes[id] = { x: nodeX, y: mid - item.h / 2, w: item.w, h: item.h }
  }

  return { blockOf, place, boxes }
}

/** Swap w/h so a horizontal tidy pass produces a vertical tree. */
function transposeItems(items, ids) {
  const out = {}
  for (const id of ids) {
    const item = items[id]
    out[id] = { ...item, w: item.h, h: item.w }
  }
  return out
}

/** Undo `transposeItems` on the resulting boxes. */
function untransposeBoxes(boxes, items) {
  const out = {}
  for (const [id, box] of Object.entries(boxes)) {
    out[id] = { x: box.y, y: box.x, w: items[id].w, h: items[id].h }
  }
  return out
}

/** Mirror a set of boxes vertically about `axisY`. */
function mirrorY(boxes, ids, axisY) {
  for (const id of ids) {
    const box = boxes[id]
    if (box) box.y = 2 * axisY - (box.y + box.h)
  }
}

const subtreeIds = (items, id, out = []) => {
  out.push(id)
  for (const kid of kidsOf(items, id)) subtreeIds(items, kid, out)
  return out
}

/* ── Layout modes ──────────────────────────────────────────────── */

function layoutMindmap(items, rootId, gaps) {
  const root = items[rootId]
  const kids = kidsOf(items, rootId)
  const boxes = { [rootId]: { x: -root.w / 2, y: -root.h / 2, w: root.w, h: root.h } }

  // First half reads down the right side, the remainder down the left.
  const split = Math.ceil(kids.length / 2)
  const sides = [
    { list: kids.slice(0, split), dir: 1, x: root.w / 2 + gaps.level },
    { list: kids.slice(split), dir: -1, x: -root.w / 2 - gaps.level },
  ]

  for (const side of sides) {
    if (!side.list.length) continue
    const tidy = makeTidy(items, { dir: side.dir, ...gaps, levelGap: gaps.level, siblingGap: gaps.sibling })

    let total = 0
    side.list.forEach((kid, i) => {
      total += tidy.blockOf(kid)
      if (i) total += gaps.sibling
    })

    let cursor = -total / 2
    for (const kid of side.list) {
      tidy.place(kid, side.x, cursor)
      cursor += tidy.blockOf(kid) + gaps.sibling
    }
    Object.assign(boxes, tidy.boxes)
  }

  return { boxes, orientation: 'h' }
}

function layoutLogicRight(items, rootId, gaps) {
  const tidy = makeTidy(items, { dir: 1, levelGap: gaps.level, siblingGap: gaps.sibling })
  tidy.place(rootId, 0, 0)
  return { boxes: tidy.boxes, orientation: 'h' }
}

function layoutOrg(items, order, rootId, gaps) {
  const transposed = transposeItems(items, order)
  const tidy = makeTidy(transposed, { dir: 1, levelGap: gaps.level, siblingGap: gaps.sibling })
  tidy.place(rootId, 0, 0)
  return { boxes: untransposeBoxes(tidy.boxes, items), orientation: 'v' }
}

function layoutTimeline(items, order, rootId, gaps) {
  const root = items[rootId]
  const kids = kidsOf(items, rootId)
  const boxes = { [rootId]: { x: 0, y: -root.h / 2, w: root.w, h: root.h } }

  const transposed = transposeItems(items, order)
  const spineGap = 54
  let cursor = root.w + gaps.level * 1.4
  const stops = []

  kids.forEach((kid, i) => {
    const below = i % 2 === 1
    const tidy = makeTidy(transposed, { dir: 1, levelGap: gaps.level, siblingGap: gaps.sibling })
    tidy.place(kid, 0, 0)

    const local = untransposeBoxes(tidy.boxes, items)
    const ids = subtreeIds(items, kid)

    // Normalise so the branch node's own top-left sits at the origin.
    const head = local[kid]
    const minX = Math.min(...ids.map((id) => local[id].x))
    const dx = cursor - minX
    const dy = spineGap - head.y

    for (const id of ids) {
      boxes[id] = { ...local[id], x: local[id].x + dx, y: local[id].y + dy }
    }
    if (!below) mirrorY(boxes, ids, 0)

    const anchorX = boxes[kid].x + boxes[kid].w / 2
    stops.push(anchorX)

    const maxX = Math.max(...ids.map((id) => boxes[id].x + boxes[id].w))
    cursor = maxX + gaps.sibling * 2
  })

  const spineEnd = stops.length ? Math.max(...stops) + 40 : root.w + 80
  const decorations = [{
    kind: 'spine',
    d: `M${root.w + 10},0 L${spineEnd},0`,
  }]

  return { boxes, orientation: 'v', decorations, spineY: 0, stops, rootAnchor: 'spine' }
}

function layoutFishbone(items, order, rootId, gaps) {
  const root = items[rootId]
  const kids = kidsOf(items, rootId)

  const boxes = {}
  const decorations = []
  const boneEdges = []

  const RIB_ANGLE = Math.PI / 3.4 // ~53° off the spine
  const cos = Math.cos(RIB_ANGLE)
  const sin = Math.sin(RIB_ANGLE)

  let slotLeft = 0
  const attachPoints = []

  kids.forEach((kid, i) => {
    const sign = i % 2 === 0 ? -1 : 1 // even branches ride above the spine

    // Each branch is a horizontal tree growing away from the spine, so `dir` is
    // -1 and the subtree trails off to the left of its own node.
    const tidy = makeTidy(items, { dir: -1, levelGap: gaps.level, siblingGap: gaps.sibling })
    tidy.place(kid, 0, 0)
    const ids = subtreeIds(items, kid)
    const local = tidy.boxes

    const left = Math.min(...ids.map((id) => local[id].x))
    const right = Math.max(...ids.map((id) => local[id].x + local[id].w))
    const top = Math.min(...ids.map((id) => local[id].y))
    const bottom = Math.max(...ids.map((id) => local[id].y + local[id].h))

    // Reach far enough up the rib that the whole branch clears the spine.
    const reach = Math.max(120, (bottom - top) / 2 + 60) / sin
    const tipX = slotLeft + (right - left)
    const tipY = sign * reach * sin
    const attachX = tipX + reach * cos

    const head = local[kid]
    const dx = tipX - right
    const dy = tipY - (head.y + head.h / 2)

    for (const id of ids) {
      boxes[id] = { ...local[id], x: local[id].x + dx, y: local[id].y + dy }
    }

    attachPoints.push({ x: attachX, y: 0 })
    boneEdges.push({
      from: rootId,
      to: kid,
      d: `M${attachX},0 L${boxes[kid].x + boxes[kid].w},${boxes[kid].y + boxes[kid].h / 2}`,
      bone: true,
    })

    // Give every branch its own slice of the spine — no two subtrees share
    // horizontal space, whichever side they sit on.
    slotLeft = attachX + gaps.sibling * 2
  })

  let cursor = slotLeft

  // The head sits at the right-hand end of the spine.
  const headX = cursor + gaps.level
  boxes[rootId] = { x: headX, y: -root.h / 2, w: root.w, h: root.h }

  const spineStart = attachPoints.length ? Math.min(...attachPoints.map((p) => p.x)) - 90 : -120
  decorations.push({ kind: 'spine', d: `M${spineStart},0 L${headX},0`, arrow: true })

  return { boxes, orientation: 'h', decorations, boneEdges }
}

/* ── Edge assembly ─────────────────────────────────────────────── */

/** Pick connection sides from where the boxes actually ended up. */
function sidesFor(parent, child, orientation) {
  if (orientation === 'v') {
    return child.y + child.h / 2 >= parent.y + parent.h / 2
      ? { fromSide: 'b', toSide: 't' }
      : { fromSide: 't', toSide: 'b' }
  }
  return child.x + child.w / 2 >= parent.x + parent.w / 2
    ? { fromSide: 'r', toSide: 'l' }
    : { fromSide: 'l', toSide: 'r' }
}

/* ── Entry point ───────────────────────────────────────────────── */

/**
 * @returns {{
 *   boxes: Record<string, {x,y,w,h,depth,side,item}>,
 *   edges: Array<{id,from,to,d,color,width}>,
 *   decorations: Array<{kind,d}>,
 *   bounds: {minX,minY,maxX,maxY,width,height},
 *   items: Record<string, object>,
 *   theme: object,
 * }}
 */
export function computeLayout(doc, opts = {}) {
  const theme = getTheme(doc.themeId)
  const { items, order } = collectVisible(doc, theme, opts)
  const gaps = GAPS[doc.layout] ?? GAPS.mindmap
  const connectorStyle = doc.connector ?? theme.connector.style

  let result
  switch (doc.layout) {
    case 'logic-right': result = layoutLogicRight(items, doc.rootId, gaps); break
    case 'org': result = layoutOrg(items, order, doc.rootId, gaps); break
    case 'timeline': result = layoutTimeline(items, order, doc.rootId, gaps); break
    case 'fishbone': result = layoutFishbone(items, order, doc.rootId, gaps); break
    case 'mindmap':
    default: result = layoutMindmap(items, doc.rootId, gaps); break
  }

  const { boxes: rawBoxes, orientation, decorations = [], boneEdges = [], stops = [] } = result

  // Attach depth, style and the side children hang off (the collapse toggle
  // rides on that edge).
  const boxes = {}
  for (const id of order) {
    const box = rawBoxes[id]
    if (!box) continue
    const item = items[id]
    const parentBox = item.node.parentId ? rawBoxes[item.node.parentId] : null

    // Children continue in the same direction the parent handed off in, so the
    // parent's outgoing side is also this node's outgoing side.
    let side = orientation === 'v' ? 'b' : 'r'
    if (parentBox) side = sidesFor(parentBox, box, orientation).fromSide
    else if (doc.layout === 'fishbone') side = 'l'
    boxes[id] = { ...box, id, depth: item.depth, side, item }
  }

  // Edges.
  const edges = []
  const boneMap = new Map(boneEdges.map((b) => [b.to, b]))

  for (const id of order) {
    const item = items[id]
    const parentId = item.node.parentId
    if (!parentId || !boxes[parentId] || !boxes[id]) continue

    const color = connectorColor(theme, item.color, item.depth)
    const width = theme.connector.width * (item.depth === 1 ? 1.35 : 1)

    const bone = boneMap.get(id)
    if (bone) {
      edges.push({ id: `${parentId}>${id}`, from: parentId, to: id, d: bone.d, color, width: width * 1.15 })
      continue
    }

    // Timeline level-1 nodes hang off the spine rather than off the root box.
    if (doc.layout === 'timeline' && item.depth === 1) {
      const box = boxes[id]
      const cx = box.x + box.w / 2
      const attachY = box.y + box.h / 2 > 0 ? box.y : box.y + box.h
      edges.push({
        id: `${parentId}>${id}`,
        from: parentId, to: id,
        d: `M${cx},0 L${cx},${attachY}`,
        color, width: width * 1.2,
      })
      continue
    }

    const sides = sidesFor(boxes[parentId], boxes[id], orientation)
    edges.push({
      id: `${parentId}>${id}`,
      from: parentId, to: id,
      d: edgePath(boxes[parentId], boxes[id], sides, connectorStyle),
      color, width,
    })
  }

  // Canvas notes: rendered as-is at their stored positions. They also contribute
  // to bounds so exports include them and fit-to-screen scales past them.
  // Passed through as-is so the renderer's memo holds for notes nobody touched.
  const canvasNotes = Object.values(doc.canvasNotes ?? {})

  // Bounds over every box, decoration endpoint and canvas note.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const box of Object.values(boxes)) {
    minX = Math.min(minX, box.x)
    minY = Math.min(minY, box.y)
    maxX = Math.max(maxX, box.x + box.w)
    maxY = Math.max(maxY, box.y + box.h)
  }
  for (const decoration of decorations) {
    for (const [, , x, y] of decoration.d.matchAll(/([ML])(-?[\d.]+),(-?[\d.]+)/g)) {
      minX = Math.min(minX, Number(x)); maxX = Math.max(maxX, Number(x))
      minY = Math.min(minY, Number(y)); maxY = Math.max(maxY, Number(y))
    }
  }
  for (const note of canvasNotes) {
    minX = Math.min(minX, note.x); maxX = Math.max(maxX, note.x + note.w)
    minY = Math.min(minY, note.y); maxY = Math.max(maxY, note.y + note.h)
  }
  if (!Number.isFinite(minX)) { minX = minY = 0; maxX = maxY = 100 }

  return {
    boxes,
    edges,
    decorations,
    items,
    order,
    theme,
    connectorStyle,
    stops,
    canvasNotes,
    bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
  }
}

/* ── Structural sharing ────────────────────────────────────────── */

function sameStyle(a, b) {
  if (a === b) return true
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  for (const key of keys) if (a[key] !== b[key]) return false
  return true
}

/**
 * Hand back the previous layout's box and edge objects wherever nothing about
 * them changed. Docs are replaced on every edit, so without this every topic
 * would get a fresh box and the canvas would redraw the whole map to show one
 * typed letter. With it, the canvas's memoized topics redraw only what moved.
 */
function shareWith(prev, next) {
  if (!prev) return next
  const boxes = next.boxes
  for (const id of next.order) {
    const a = prev.boxes[id]
    const b = boxes[id]
    if (!a || !b) continue
    if (
      a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h &&
      a.side === b.side && a.depth === b.depth &&
      a.item.node === b.item.node && a.item.metrics === b.item.metrics &&
      sameStyle(a.item.style, b.item.style)
    ) boxes[id] = a
  }

  const prevEdges = new Map(prev.edges.map((e) => [e.id, e]))
  next.edges = next.edges.map((e) => {
    const old = prevEdges.get(e.id)
    return old && old.d === e.d && old.color === e.color && old.width === e.width ? old : e
  })
  return next
}

/* ── Memoized entry point ──────────────────────────────────────── */

/**
 * Memoized `computeLayout`. Docs are immutable and replaced wholesale on every
 * edit, so an identity check is a complete cache test — this lets the canvas,
 * the store's navigation commands and the exporters all ask for the layout
 * without recomputing it.
 */
let cachedDoc = null
let cachedLayout = null

export function getLayout(doc) {
  if (doc !== cachedDoc) {
    const next = computeLayout(doc)
    // Only share between versions of the same map.
    cachedLayout = shareWith(cachedLayout && cachedDoc?.id === doc.id ? cachedLayout : null, next)
    cachedDoc = doc
  }
  return cachedLayout
}

/** Forget the cached layout, e.g. once a web font has loaded and widths changed. */
export function invalidateLayout() {
  cachedDoc = null
  cachedLayout = null
}

/* ── Hit testing ───────────────────────────────────────────────── */

const CELL = 256
const grids = new WeakMap()

/** A coarse uniform grid over the boxes, built once per layout on first use. */
function gridFor(layout) {
  let grid = grids.get(layout)
  if (grid) return grid
  grid = new Map()
  layout.order.forEach((id, index) => {
    const box = layout.boxes[id]
    if (!box) return
    const x0 = Math.floor(box.x / CELL)
    const x1 = Math.floor((box.x + box.w) / CELL)
    const y0 = Math.floor(box.y / CELL)
    const y1 = Math.floor((box.y + box.h) / CELL)
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const key = `${gx},${gy}`
        const cell = grid.get(key)
        if (cell) cell.push(index)
        else grid.set(key, [index])
      }
    }
  })
  grids.set(layout, grid)
  return grid
}

/**
 * The topmost topic under a map point, skipping any id in `skip`. Topics drawn
 * later sit on top, so the highest draw index wins.
 */
export function nodeAtPoint(layout, point, skip = null) {
  const cell = gridFor(layout).get(`${Math.floor(point.x / CELL)},${Math.floor(point.y / CELL)}`)
  if (!cell) return null
  let best = -1
  for (const index of cell) {
    if (index <= best) continue
    const id = layout.order[index]
    if (skip?.has(id)) continue
    const box = layout.boxes[id]
    if (point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h) best = index
  }
  return best >= 0 ? layout.order[best] : null
}

/** Every topic whose box intersects a map-space rectangle. */
export function nodesInRect(layout, rect) {
  const out = []
  for (const id of layout.order) {
    const box = layout.boxes[id]
    if (
      box && box.x < rect.x + rect.w && rect.x < box.x + box.w &&
      box.y < rect.y + rect.h && rect.y < box.y + box.h
    ) out.push(id)
  }
  return out
}
