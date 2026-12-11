/**
 * Connector geometry.
 *
 * Layout decides *which* sides two boxes join on; this module turns that into an
 * SVG path. Keeping it separate means every layout gets every connector style
 * for free.
 */

/** Anchor point on a box for a given side. */
export function anchor(box, side) {
  switch (side) {
    case 'l': return { x: box.x, y: box.y + box.h / 2 }
    case 'r': return { x: box.x + box.w, y: box.y + box.h / 2 }
    case 't': return { x: box.x + box.w / 2, y: box.y }
    case 'b': return { x: box.x + box.w / 2, y: box.y + box.h }
    default: return { x: box.x + box.w / 2, y: box.y + box.h / 2 }
  }
}

const isHorizontal = (side) => side === 'l' || side === 'r'

/** Rounded orthogonal path: out along the from-axis, turn, in along the to-axis. */
function roundedElbow(p1, p2, horizontal, radius) {
  const midX = (p1.x + p2.x) / 2
  const midY = (p1.y + p2.y) / 2

  if (horizontal) {
    const dy = p2.y - p1.y
    if (Math.abs(dy) < 0.6) return `M${p1.x},${p1.y} L${p2.x},${p2.y}`
    const r = Math.min(radius, Math.abs(midX - p1.x), Math.abs(dy) / 2)
    const sx = Math.sign(midX - p1.x) || 1
    const sy = Math.sign(dy)
    return (
      `M${p1.x},${p1.y} ` +
      `L${midX - r * sx},${p1.y} ` +
      `Q${midX},${p1.y} ${midX},${p1.y + r * sy} ` +
      `L${midX},${p2.y - r * sy} ` +
      `Q${midX},${p2.y} ${midX + r * sx},${p2.y} ` +
      `L${p2.x},${p2.y}`
    )
  }

  const dx = p2.x - p1.x
  if (Math.abs(dx) < 0.6) return `M${p1.x},${p1.y} L${p2.x},${p2.y}`
  const r = Math.min(radius, Math.abs(midY - p1.y), Math.abs(dx) / 2)
  const sy = Math.sign(midY - p1.y) || 1
  const sx = Math.sign(dx)
  return (
    `M${p1.x},${p1.y} ` +
    `L${p1.x},${midY - r * sy} ` +
    `Q${p1.x},${midY} ${p1.x + r * sx},${midY} ` +
    `L${p2.x - r * sx},${midY} ` +
    `Q${p2.x},${midY} ${p2.x},${midY + r * sy} ` +
    `L${p2.x},${p2.y}`
  )
}

/** Sharp orthogonal path through the midpoint of the gap. */
function elbow(p1, p2, horizontal) {
  if (horizontal) {
    const midX = (p1.x + p2.x) / 2
    return `M${p1.x},${p1.y} L${midX},${p1.y} L${midX},${p2.y} L${p2.x},${p2.y}`
  }
  const midY = (p1.y + p2.y) / 2
  return `M${p1.x},${p1.y} L${p1.x},${midY} L${p2.x},${midY} L${p2.x},${p2.y}`
}

/** Smooth cubic bezier, control points pushed along the connecting axis. */
function curve(p1, p2, horizontal) {
  if (horizontal) {
    const dx = (p2.x - p1.x) * 0.5
    return `M${p1.x},${p1.y} C${p1.x + dx},${p1.y} ${p2.x - dx},${p2.y} ${p2.x},${p2.y}`
  }
  const dy = (p2.y - p1.y) * 0.5
  return `M${p1.x},${p1.y} C${p1.x},${p1.y + dy} ${p2.x},${p2.y - dy} ${p2.x},${p2.y}`
}

/**
 * Build the path for one edge.
 *
 * @param {object} from  parent box {x,y,w,h}
 * @param {object} to    child box
 * @param {object} edge  {fromSide, toSide}
 * @param {string} style curve | rounded | elbow | straight
 */
export function edgePath(from, to, edge, style = 'curve') {
  const p1 = anchor(from, edge.fromSide)
  const p2 = anchor(to, edge.toSide)
  const horizontal = isHorizontal(edge.fromSide)

  switch (style) {
    case 'straight': return `M${p1.x},${p1.y} L${p2.x},${p2.y}`
    case 'elbow': return elbow(p1, p2, horizontal)
    case 'rounded': return roundedElbow(p1, p2, horizontal, 14)
    case 'curve':
    default: return curve(p1, p2, horizontal)
  }
}

/** A straight segment between two raw points — used for fishbone ribs and spines. */
export function linePath(p1, p2) {
  return `M${p1.x},${p1.y} L${p2.x},${p2.y}`
}

export const CONNECTOR_STYLES = [
  { id: 'curve', name: 'Curved' },
  { id: 'rounded', name: 'Rounded' },
  { id: 'elbow', name: 'Elbow' },
  { id: 'straight', name: 'Straight' },
]