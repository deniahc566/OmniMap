/**
 * Text measurement and node sizing.
 *
 * Layout needs a box for every node before anything is rendered, so sizes come
 * from an offscreen 2D context rather than the DOM. Results are memoized —
 * layout re-runs on every keystroke and most nodes are unchanged.
 */

const ctx = typeof document !== 'undefined'
  ? document.createElement('canvas').getContext('2d')
  : null

const cache = new Map()
const CACHE_LIMIT = 6000

export const PAD_X_RATIO = 0.85
export const PAD_Y_RATIO = 0.5
export const LINE_HEIGHT_RATIO = 1.38
export const MIN_WIDTH = 46
export const ICON_GAP = 4
export const BADGE_SIZE = 13
export const NOTE_FONT_RATIO = 0.82
export const NOTE_TOP_GAP = 6
export const NOTE_MAX_WIDTH = 220

/**
 * The face every topic is set in, on screen and in exports. Inter covers
 * Vietnamese (stacked diacritics included); the exporters embed the same files
 * so a PNG or PDF measures and draws exactly like the canvas.
 */
export const MAP_FONT = '"Inter Variable", Inter, "Segoe UI", system-ui, -apple-system, sans-serif'

export function fontString({ fontSize = 14, bold = false, italic = false, fontFamily }) {
  const family = fontFamily || MAP_FONT
  return `${italic ? 'italic ' : ''}${bold ? '650' : '400'} ${fontSize}px ${family}`
}

function widthOf(text, font) {
  if (!ctx) return text.length * 7 // SSR / export fallback
  ctx.font = font
  return ctx.measureText(text).width
}

/** Break a single over-long token character by character. */
function breakToken(token, font, maxWidth, out) {
  let line = ''
  for (const char of token) {
    const next = line + char
    if (line && widthOf(next, font) > maxWidth) {
      out.push(line)
      line = char
    } else {
      line = next
    }
  }
  return line
}

/**
 * Greedy word wrap that falls back to character wrapping for unbroken runs, so
 * long URLs and scripts without spaces still fit inside the node.
 */
export function wrapText(text, { font, maxWidth }) {
  const lines = []

  for (const paragraph of String(text).split('\n')) {
    if (!paragraph) { lines.push(''); continue }

    let line = ''
    for (const token of paragraph.split(/(\s+)/)) {
      if (!token) continue
      const candidate = line + token

      if (line && widthOf(candidate, font) > maxWidth) {
        lines.push(line.trimEnd())
        const trimmed = token.trimStart()
        line = widthOf(trimmed, font) > maxWidth ? breakToken(trimmed, font, maxWidth, lines) : trimmed
      } else if (!line && widthOf(candidate, font) > maxWidth) {
        line = breakToken(candidate, font, maxWidth, lines)
      } else {
        line = candidate
      }
    }
    lines.push(line.trimEnd())
  }

  const width = lines.reduce((max, line) => Math.max(max, widthOf(line, font)), 0)
  return { lines, width }
}

/**
 * Full box geometry for one node.
 *
 * @param node   the model node (text, icons, note, link)
 * @param style  the resolved style (fontSize, bold, italic, maxWidth, shape)
 * @returns {{w,h,lines,lineHeight,padX,padY,textW,iconsW,badgesW,contentW}}
 */
export function measureNode(node, style, opts = {}) {
  const fontSize = style.fontSize ?? 14
  const maxWidth = style.maxWidth ?? 240
  const font = fontString({ fontSize, bold: style.bold, italic: style.italic, fontFamily: style.fontFamily })

  const showNote = Boolean(opts.showNote && node.note)

  const key = `${node.text}|${font}|${maxWidth}|${node.icons?.join('') ?? ''}|` +
    `${node.note ? 1 : 0}${node.link ? 1 : 0}|${style.shape ?? ''}|${node.childIds?.length ?? 0}|` +
    `${showNote ? node.note : ''}`

  const hit = cache.get(key)
  if (hit) return hit

  const { lines, width: textW } = wrapText(node.text || ' ', { font, maxWidth })

  // Emoji come from the system's colour font and are wider than an em, so
  // measure each one rather than guessing, then leave a gap before the text.
  const iconSize = fontSize * 1.05
  const iconFont = `400 ${iconSize}px ${MAP_FONT}`
  const iconWidths = (node.icons ?? []).map((icon) => Math.max(iconSize, Math.ceil(widthOf(icon, iconFont))))
  const iconsW = iconWidths.length
    ? iconWidths.reduce((sum, w) => sum + w, 0) + (iconWidths.length - 1) * ICON_GAP + Math.round(fontSize * 0.35)
    : 0
  const badgeCount = (node.note && !showNote ? 1 : 0) + (node.link ? 1 : 0)
  const badgesW = badgeCount ? badgeCount * (BADGE_SIZE + ICON_GAP) : 0

  const padX = Math.round(fontSize * PAD_X_RATIO)
  const padY = Math.round(fontSize * PAD_Y_RATIO)
  const lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO)

  const contentW = iconsW + textW + badgesW
  let w = Math.max(Math.ceil(contentW + padX * 2), MIN_WIDTH)
  let h = Math.max(lines.length * lineHeight + padY * 2, Math.round(fontSize * 2))

  // Ellipses need extra room to fit the same text inside a curve.
  if (style.shape === 'ellipse') {
    w = Math.ceil(w * 1.22)
    h = Math.ceil(h * 1.28)
  }

  // Inline note text lives underneath the shape. Reserving space here means the
  // tidy-tree packer keeps siblings from overlapping it.
  let noteLines = null
  let noteFont = ''
  let noteFontSize = 0
  let noteLineHeight = 0
  let noteW = 0
  let noteH = 0

  if (showNote) {
    noteFontSize = Math.max(11, Math.round(fontSize * NOTE_FONT_RATIO))
    noteFont = fontString({ fontSize: noteFontSize, fontFamily: style.fontFamily })
    noteLineHeight = Math.round(noteFontSize * LINE_HEIGHT_RATIO)
    const noteMaxWidth = Math.max(Math.min(NOTE_MAX_WIDTH, maxWidth), w - padX * 2)
    const wrapped = wrapText(node.note, { font: noteFont, maxWidth: noteMaxWidth })
    noteLines = wrapped.lines
    noteW = Math.min(noteMaxWidth, Math.max(wrapped.width, 40))
    noteH = noteLines.length * noteLineHeight
    const needW = Math.ceil(noteW + padX * 2)
    if (needW > w) w = needW
    h += noteH + NOTE_TOP_GAP
  }

  const box = {
    w, h, lines, lineHeight, padX, padY,
    textW, iconsW, iconWidths, badgesW, contentW, iconSize, font, fontSize,
    noteLines, noteFont, noteFontSize, noteLineHeight, noteH, noteW,
  }

  if (cache.size > CACHE_LIMIT) cache.clear()
  cache.set(key, box)
  return box
}

export function clearMeasureCache() {
  cache.clear()
}