/**
 * Miniature previews: layout diagrams and theme swatches. Small enough to sit
 * in a menu row, legible enough to pick from without reading the label.
 */

import React from 'react'

const NODE = { rx: 1.6, fill: 'currentColor' }

/** A 22×16 sketch of each layout's shape. */
export function LayoutGlyph({ layout, size = 17 }) {
  const common = {
    width: size * 1.35,
    height: size,
    viewBox: '0 0 22 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 0.9,
    'aria-hidden': true,
    style: { flex: 'none', opacity: 0.85 },
  }

  switch (layout) {
    case 'logic-right':
      return (
        <svg {...common}>
          <rect x="1" y="6" width="6" height="4" {...NODE} />
          <rect x="14" y="1" width="7" height="3" {...NODE} />
          <rect x="14" y="6.5" width="7" height="3" {...NODE} />
          <rect x="14" y="12" width="7" height="3" {...NODE} />
          <path d="M7 8h4M11 2.5v11M11 2.5h3M11 8h3M11 13.5h3" />
        </svg>
      )

    case 'org':
      return (
        <svg {...common}>
          <rect x="8" y="1" width="6" height="3.4" {...NODE} />
          <rect x="1" y="11" width="6" height="3.4" {...NODE} />
          <rect x="8" y="11" width="6" height="3.4" {...NODE} />
          <rect x="15" y="11" width="6" height="3.4" {...NODE} />
          <path d="M11 4.4v3.2M4 11V7.6h14V11M11 7.6v3.4" />
        </svg>
      )

    case 'timeline':
      return (
        <svg {...common}>
          <path d="M1 8h20" strokeWidth="1.2" />
          <rect x="4" y="1.5" width="5" height="3.2" {...NODE} />
          <rect x="11" y="11.3" width="5" height="3.2" {...NODE} />
          <rect x="17" y="1.5" width="4" height="3.2" {...NODE} />
          <path d="M6.5 4.7V8M13.5 11.3V8M19 4.7V8" />
        </svg>
      )

    case 'fishbone':
      return (
        <svg {...common}>
          <path d="M1 8h17" strokeWidth="1.2" />
          <path d="M4 2.5L8 8M11 2.5L15 8M7 13.5L11 8" />
          <rect x="18" y="6" width="3.5" height="4" {...NODE} />
          <circle cx="4" cy="2.5" r="1.4" fill="currentColor" />
          <circle cx="11" cy="2.5" r="1.4" fill="currentColor" />
          <circle cx="7" cy="13.5" r="1.4" fill="currentColor" />
        </svg>
      )

    case 'mindmap':
    default:
      return (
        <svg {...common}>
          <rect x="8" y="6" width="6" height="4" {...NODE} />
          <rect x="17.5" y="1.5" width="4" height="2.8" {...NODE} />
          <rect x="17.5" y="11.7" width="4" height="2.8" {...NODE} />
          <rect x="0.5" y="1.5" width="4" height="2.8" {...NODE} />
          <rect x="0.5" y="11.7" width="4" height="2.8" {...NODE} />
          <path d="M14 7.4c2.5 0 1 -4.5 3.5 -4.5M14 8.6c2.5 0 1 4.5 3.5 4.5M8 7.4c-2.5 0-1-4.5-3.5-4.5M8 8.6c-2.5 0-1 4.5-3.5 4.5" />
        </svg>
      )
  }
}

/** Root colour plus the first branch colours of a theme. */
export function ThemeSwatch({ theme, size = 17 }) {
  const colors = [theme.root.fill, ...theme.branches.slice(0, 3)]
  return (
    <svg
      width={size * 1.35}
      height={size}
      viewBox="0 0 22 16"
      aria-hidden="true"
      style={{ flex: 'none', borderRadius: 3, overflow: 'hidden' }}
    >
      <rect x="0" y="0" width="22" height="16" fill={theme.canvas} />
      {colors.map((color, i) => (
        <rect key={i} x={1.5 + i * 5} y={4} width={4} height={8} rx={1.4} fill={color} />
      ))}
    </svg>
  )
}

/** Larger theme card preview for the inspector. */
export function ThemeCard({ theme }) {
  return (
    <svg viewBox="0 0 100 46" preserveAspectRatio="none" aria-hidden="true">
      <rect x="0" y="0" width="100" height="46" fill={theme.canvas} />
      <path
        d="M42 23 C52 23 54 12 64 12 M42 23 C52 23 54 34 64 34"
        fill="none"
        stroke={theme.connector.color}
        strokeWidth="1.6"
      />
      <rect x="16" y="16" width="26" height="14" rx="4" fill={theme.root.fill} stroke={theme.root.stroke ?? "none"} strokeWidth={theme.root.strokeWidth ? 1.2 : 0} />
      <rect x="64" y="6" width="22" height="12" rx="4" fill={theme.branches[0]} />
      <rect x="64" y="28" width="22" height="12" rx="4" fill={theme.branches[1]} />
    </svg>
  )
}