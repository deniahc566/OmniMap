/**
 * The map renderer.
 *
 * Deliberately pure and handler-free: the canvas mounts it inside a live <svg>,
 * and the exporters run the very same component through renderToStaticMarkup.
 * That is what keeps a PNG, SVG or PDF identical to what is on screen.
 *
 * Every topic and edge is memoized on its layout object. The layout hands back
 * the previous object for anything that did not change, so typing in one topic
 * redraws that topic and whatever it pushed aside, not the whole map.
 *
 * Interaction is delegated: topics carry `data-node-id`, collapse toggles
 * `data-toggle-id`, canvas notes `data-canvas-note-id`.
 */

import React, { memo } from 'react'
import { MAP_FONT } from '../core/measure.js'

const SELECT_COLOR = '#1a4be0'
const MATCH_COLOR = '#f2a900'
const NOTE_TOP_GAP = 6

/* ── Node shape ────────────────────────────────────────────────── */

function NodeShape({ x, y, w, h, style }) {
  const fill = style.fill === 'none' ? 'none' : style.fill
  const stroke = style.strokeWidth > 0 ? style.stroke : 'none'
  const common = { fill, stroke, strokeWidth: style.strokeWidth || 0 }

  switch (style.shape) {
    case 'none':
      return null
    case 'underline':
      return (
        <line
          x1={x + 4} y1={y + h - 1} x2={x + w - 4} y2={y + h - 1}
          stroke={style.branchColor ?? style.textColor} strokeWidth={2.5} strokeLinecap="round"
        />
      )
    case 'ellipse':
      return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...common} />
    case 'diamond':
      return <polygon points={`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`} {...common} />
    case 'pill':
      return <rect x={x} y={y} width={w} height={h} rx={h / 2} {...common} />
    case 'rect':
      return <rect x={x} y={y} width={w} height={h} rx={2} {...common} />
    case 'round':
    default:
      return <rect x={x} y={y} width={w} height={h} rx={8} {...common} />
  }
}

/* ── Badges for notes and links ────────────────────────────────── */

function NoteBadge({ x, y, size, color }) {
  const s = size
  return (
    <g transform={`translate(${x},${y - s / 2})`} opacity={0.72} fill="none" stroke={color} strokeWidth={1.3} strokeLinecap="round">
      <rect x={0.5} y={0.5} width={s - 1} height={s - 1} rx={2.5} />
      <line x1={s * 0.27} y1={s * 0.38} x2={s * 0.73} y2={s * 0.38} />
      <line x1={s * 0.27} y1={s * 0.62} x2={s * 0.58} y2={s * 0.62} />
    </g>
  )
}

function LinkBadge({ x, y, size, color }) {
  const s = size
  return (
    <g transform={`translate(${x},${y - s / 2})`} opacity={0.72} fill="none" stroke={color} strokeWidth={1.4} strokeLinecap="round">
      <path d={`M${s * 0.42},${s * 0.58} L${s * 0.58},${s * 0.42}`} />
      <path d={`M${s * 0.34},${s * 0.72} a${s * 0.2},${s * 0.2} 0 0 1 0,${-s * 0.28} L${s * 0.5},${s * 0.3}`} />
      <path d={`M${s * 0.66},${s * 0.28} a${s * 0.2},${s * 0.2} 0 0 1 0,${s * 0.28} L${s * 0.5},${s * 0.7}`} />
    </g>
  )
}

/* ── Collapse toggle ───────────────────────────────────────────── */

function CollapseToggle({ id, box, count, collapsed, color, ground }) {
  const r = 8
  const gap = r + 4
  let cx = box.x + box.w / 2
  let cy = box.y + box.h / 2
  switch (box.side) {
    case 'l': cx = box.x - gap; break
    case 't': cy = box.y - gap; break
    case 'b': cy = box.y + box.h + gap; break
    case 'r':
    default: cx = box.x + box.w + gap; break
  }

  return (
    <g data-toggle-id={id} className={collapsed ? 'node-toggle node-toggle--closed' : 'node-toggle node-toggle--open'}>
      <circle cx={cx} cy={cy} r={r + 5} fill="transparent" />
      <circle cx={cx} cy={cy} r={r} fill={collapsed ? color : ground} stroke={color} strokeWidth={1.5} />
      {collapsed ? (
        <text
          x={cx} y={cy} textAnchor="middle" dominantBaseline="central"
          fontSize={count > 9 ? 8.5 : 9.5} fontWeight={650} fill="#ffffff" fontFamily={MAP_FONT}
          style={{ pointerEvents: 'none' }}
        >
          {count > 99 ? '99+' : count}
        </text>
      ) : (
        <line x1={cx - 4} y1={cy} x2={cx + 4} y2={cy} stroke={color} strokeWidth={1.8} strokeLinecap="round" style={{ pointerEvents: 'none' }} />
      )}
    </g>
  )
}

/* ── One topic ─────────────────────────────────────────────────── */

const MapNode = memo(function MapNode({ box, selected, matched, dimmed, showToggle, interactive, ground, flashed }) {
  const { item } = box
  const { node, style, metrics } = item

  const hasInlineNote = metrics.noteH > 0 && metrics.noteLines?.length
  const shapeH = hasInlineNote ? box.h - metrics.noteH - NOTE_TOP_GAP : box.h
  const cy = box.y + shapeH / 2

  // Icons, then text, then badges — the whole run centred in the shape region.
  const contentLeft = box.x + (box.w - metrics.contentW) / 2
  const textCentre = contentLeft + metrics.iconsW + metrics.textW / 2
  const firstBaseline = cy - ((metrics.lines.length - 1) * metrics.lineHeight) / 2

  const badgeStart = contentLeft + metrics.iconsW + metrics.textW + 3
  const showNoteBadge = Boolean(node.note) && !hasInlineNote
  const linkBadgeX = badgeStart + (showNoteBadge ? 16 : 0)
  const noteTop = box.y + shapeH + NOTE_TOP_GAP

  return (
    <g data-node-id={node.id} opacity={dimmed ? 0.25 : 1} className={interactive ? 'node' : undefined}>
      {matched && (
        <rect x={box.x - 5} y={box.y - 5} width={box.w + 10} height={box.h + 10} rx={12} fill="none" stroke={MATCH_COLOR} strokeWidth={2.5} />
      )}

      {flashed && (
        <rect className="node-flash" x={box.x - 6} y={box.y - 6} width={box.w + 12} height={shapeH + 12} rx={13} fill="none" />
      )}

      {interactive && (
        <rect className="node-hover" x={box.x - 3} y={box.y - 3} width={box.w + 6} height={shapeH + 6} rx={10} fill="none" />
      )}

      <NodeShape x={box.x} y={box.y} w={box.w} h={shapeH} style={style} />

      {/* Hit area, so shape "none" stays clickable. Canvas only, and with an
          explicit fill: an exported SVG carries no stylesheet, and an SVG rect
          with no fill defaults to black. */}
      {interactive && <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="transparent" />}

      {node.icons.map((icon, i) => {
        let offset = 0
        for (let j = 0; j < i; j++) offset += (metrics.iconWidths?.[j] ?? metrics.iconSize) + 4
        return (
          <text key={i} x={contentLeft + offset} y={cy} fontSize={metrics.iconSize} dominantBaseline="central" className="node-text">
            {icon}
          </text>
        )
      })}

      <text
        x={textCentre}
        y={firstBaseline}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily={MAP_FONT}
        fontSize={style.fontSize}
        fontWeight={style.bold ? 650 : 400}
        fontStyle={style.italic ? 'italic' : 'normal'}
        textDecoration={style.underline ? 'underline' : undefined}
        fill={style.textColor}
        className="node-text"
      >
        {metrics.lines.map((line, i) => (
          <tspan key={i} x={textCentre} dy={i === 0 ? 0 : metrics.lineHeight}>
            {line || ' '}
          </tspan>
        ))}
      </text>

      {showNoteBadge && <NoteBadge x={badgeStart} y={cy} size={13} color={style.textColor} />}
      {node.link && <LinkBadge x={linkBadgeX} y={cy} size={13} color={style.textColor} />}

      {hasInlineNote && (
        <>
          <line
            x1={box.x + box.w * 0.15} y1={box.y + shapeH + NOTE_TOP_GAP / 2}
            x2={box.x + box.w * 0.85} y2={box.y + shapeH + NOTE_TOP_GAP / 2}
            stroke={style.branchColor ?? style.textColor} strokeOpacity={0.35} strokeWidth={1}
          />
          <text
            x={box.x + box.w / 2}
            y={noteTop + metrics.noteLineHeight * 0.75}
            textAnchor="middle"
            fontFamily={MAP_FONT}
            fontSize={metrics.noteFontSize}
            fill={style.textColor === '#ffffff' ? style.branchColor : style.textColor}
            fillOpacity={0.8}
            className="node-note"
          >
            {metrics.noteLines.map((line, i) => (
              <tspan key={i} x={box.x + box.w / 2} dy={i === 0 ? 0 : metrics.noteLineHeight}>
                {line || ' '}
              </tspan>
            ))}
          </text>
        </>
      )}

      {selected && (
        <rect
          x={box.x - 4} y={box.y - 4} width={box.w + 8} height={shapeH + 8}
          rx={11} fill="none" stroke={SELECT_COLOR} strokeWidth={2} className="node-sel"
          style={{ pointerEvents: 'none' }}
        />
      )}

      {showToggle && node.childIds.length > 0 && (
        <CollapseToggle
          id={node.id}
          box={box}
          count={node.childIds.length}
          collapsed={node.collapsed}
          color={style.branchColor ?? '#94a3b8'}
          ground={ground}
        />
      )}
    </g>
  )
})

/* ── Edges ─────────────────────────────────────────────────────── */

const Edge = memo(function Edge({ edge, dimmed }) {
  return (
    <path d={edge.d} fill="none" stroke={edge.color} strokeWidth={edge.width} strokeLinecap="round" opacity={dimmed ? 0.25 : 1} />
  )
})

/* ── Free-floating canvas note ─────────────────────────────────── */

const CanvasNote = memo(function CanvasNote({ note, selected, editing, interactive }) {
  const padX = 10
  const padY = 8
  const fontSize = note.style?.fontSize ?? 13
  const lineHeight = Math.round(fontSize * 1.4)
  const fill = note.style?.fill ?? '#fff4c2'
  const stroke = note.style?.stroke ?? '#ead27a'
  const textColor = note.style?.textColor ?? '#3d3622'

  // A character estimate is enough here: the layout does not reflow around notes.
  const maxChars = Math.max(4, Math.floor((note.w - padX * 2) / (fontSize * 0.55)))
  const lines = []
  for (const paragraph of String(note.text || '').split('\n')) {
    if (!paragraph) { lines.push(''); continue }
    let line = ''
    for (const word of paragraph.split(/(\s+)/)) {
      const candidate = line + word
      if (line && candidate.length > maxChars) { lines.push(line.trimEnd()); line = word.trimStart() }
      else line = candidate
    }
    if (line) lines.push(line.trimEnd())
  }

  return (
    <g data-canvas-note-id={note.id} opacity={editing ? 0.5 : 1} className={interactive ? 'canvas-note' : undefined}>
      <rect x={note.x} y={note.y} width={note.w} height={note.h} rx={8} fill={fill} stroke={selected ? SELECT_COLOR : stroke} strokeWidth={selected ? 2 : 1} />
      <text x={note.x + padX} y={note.y + padY + fontSize} fontFamily={MAP_FONT} fontSize={fontSize} fill={textColor}>
        {(lines.length ? lines : ['']).map((line, i) => (
          <tspan key={i} x={note.x + padX} dy={i === 0 ? 0 : lineHeight}>
            {line || ' '}
          </tspan>
        ))}
      </text>
    </g>
  )
})

/* ── Scene ─────────────────────────────────────────────────────── */

/**
 * @param ids      optional subset of topic ids to draw (the canvas culls to the viewport)
 * @param matches  optional Set of search hits; everything else is dimmed
 * @param flash    optional Set of topics just changed elsewhere, ringed briefly
 */
export default function MapScene({
  layout,
  ids = null,
  selection = null,
  matches = null,
  interactive = true,
  editingId = null,
  selectedNoteId = null,
  editingNoteId = null,
  flash = null,
}) {
  const { boxes, edges, decorations, theme, order, canvasNotes = [] } = layout
  const selected = selection instanceof Set ? selection : new Set(selection ?? [])
  const drawn = ids ?? order
  const drawnSet = ids ? new Set(ids) : null

  return (
    <g>
      {decorations?.map((decoration, i) => (
        <path
          key={`dec-${i}`}
          d={decoration.d}
          fill="none"
          stroke={theme.connector.color}
          strokeWidth={theme.connector.width * 2.2}
          strokeLinecap="round"
        />
      ))}

      {edges.map((edge) => (drawnSet && !drawnSet.has(edge.to) && !drawnSet.has(edge.from) ? null : (
        <Edge key={edge.id} edge={edge} dimmed={matches ? !matches.has(edge.to) : false} />
      )))}

      {canvasNotes.map((note) => (
        <CanvasNote
          key={note.id}
          note={note}
          selected={selectedNoteId === note.id}
          editing={editingNoteId === note.id}
          interactive={interactive}
        />
      ))}

      {drawn.map((id) => {
        const box = boxes[id]
        if (!box) return null
        return (
          <MapNode
            key={id}
            box={box}
            selected={selected.has(id)}
            matched={matches ? matches.has(id) : false}
            dimmed={matches ? !matches.has(id) : false}
            interactive={interactive}
            showToggle={interactive && id !== editingId}
            ground={theme.canvas}
            flashed={flash ? flash.has(id) : false}
          />
        )
      })}
    </g>
  )
}
