/**
 * Draws a map silhouette (see core/silhouette.js): the library's card picture
 * and the minimap. Numbers only in, SVG elements out; no markup is injected.
 */

import React, { memo } from 'react'

export const Silhouette = memo(function Silhouette({ data, padding = 40, text = true, className, children, preserve = 'xMidYMid meet' }) {
  if (!data) return null
  const [x, y, w, h] = data.box
  const viewBox = `${x - padding} ${y - padding} ${w + padding * 2} ${h + padding * 2}`

  return (
    <svg className={className} viewBox={viewBox} preserveAspectRatio={preserve} aria-hidden="true">
      {data.deco?.map(([d, color, width], i) => (
        <path key={`d${i}`} d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
      ))}
      {data.edges.map(([d, color, width], i) => (
        <path key={`e${i}`} d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
      ))}
      {data.nodes.map(([nx, ny, nw, nh, r, fill, stroke, ink, textW, fontSize, lines], i) => {
        const barH = Math.max(3, fontSize * 0.42)
        const gap = fontSize * 0.5
        const total = lines * barH + (lines - 1) * gap
        return (
          <g key={`n${i}`}>
            <rect
              x={nx} y={ny} width={nw} height={nh} rx={Math.min(r, nh / 2)}
              fill={fill || 'none'} stroke={stroke || 'none'} strokeWidth={stroke ? 1.5 : 0}
            />
            {text && textW > 0 && Array.from({ length: Math.min(lines, 3) }, (_, line) => {
              const width = line === lines - 1 && lines > 1 ? textW * 0.62 : textW
              return (
                <rect
                  key={line}
                  x={nx + (nw - width) / 2}
                  y={ny + (nh - total) / 2 + line * (barH + gap)}
                  width={width}
                  height={barH}
                  rx={barH / 2}
                  fill={ink}
                  opacity={0.42}
                />
              )
            })}
          </g>
        )
      })}
      {children}
    </svg>
  )
})
