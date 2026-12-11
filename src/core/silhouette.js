/**
 * Map silhouettes.
 *
 * A silhouette is the map reduced to plain numbers: node boxes, edge paths and
 * a bar where each label's text sits. The library draws one per card and the
 * minimap draws one live. It is data, not markup, so the server can store it
 * and the client renders it through React without ever injecting HTML.
 */

const round = (n) => Math.round(n * 10) / 10

/** Shorten every number in an SVG path to one decimal place. */
function compactPath(d) {
  return d.replace(/-?\d+\.\d+/g, (n) => String(round(Number(n))))
}

/**
 * @param layout     a computed layout
 * @param maxNodes   cap for very large maps; the shallowest topics are kept
 * @returns {{v:1, box:number[], bg:string, edges:Array, nodes:Array, deco:Array}}
 */
export function silhouetteFromLayout(layout, { maxNodes = 400, text = true } = {}) {
  const { boxes, edges, decorations = [], theme, bounds, order } = layout

  let ids = order
  if (ids.length > maxNodes) {
    ids = [...order].sort((a, b) => boxes[a].depth - boxes[b].depth).slice(0, maxNodes)
  }
  const kept = new Set(ids)

  const nodes = []
  for (const id of ids) {
    const box = boxes[id]
    const { style, metrics } = box.item
    const shape = style.shape
    const radius = shape === 'pill' ? box.h / 2 : shape === 'rect' ? 2 : shape === 'ellipse' ? box.h / 2 : 8
    const fill = shape === 'none' || shape === 'underline' || style.fill === 'none' ? '' : style.fill
    const stroke = style.strokeWidth > 0 ? style.stroke : shape === 'underline' ? style.branchColor : ''
    const shapeH = metrics.noteH > 0 ? box.h - metrics.noteH - 6 : box.h
    const textW = text ? Math.min(metrics.textW + metrics.iconsW, box.w - metrics.padX * 2) : 0
    nodes.push([
      round(box.x), round(box.y), round(box.w), round(shapeH), round(radius),
      fill, stroke, style.textColor, round(Math.max(0, textW)), round(style.fontSize),
      metrics.lines.length,
    ])
  }

  return {
    v: 1,
    box: [round(bounds.minX), round(bounds.minY), round(bounds.width), round(bounds.height)],
    bg: theme.canvas,
    deco: decorations.map((d) => [compactPath(d.d), theme.connector.color, round(theme.connector.width * 2.2)]),
    edges: edges
      .filter((e) => kept.has(e.from) && kept.has(e.to))
      .map((e) => [compactPath(e.d), e.color, round(e.width)]),
    nodes,
  }
}
