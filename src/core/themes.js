/**
 * Themes and style resolution.
 *
 * A theme supplies defaults keyed by depth plus a branch palette; each level-1
 * subtree claims one colour and its descendants inherit tints of it. Per-node
 * overrides always win, so switching theme never discards a colour the user set
 * by hand.
 */

/* ── Colour helpers ────────────────────────────────────────────── */

function hexToRgb(hex) {
  let h = String(hex).replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const int = parseInt(h, 16)
  return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 }
}

const toHex = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')

/** Blend two hex colours; `t` is how much of `b` to take. */
export function mix(a, b, t) {
  const c1 = hexToRgb(a)
  const c2 = hexToRgb(b)
  return `#${toHex(c1.r + (c2.r - c1.r) * t)}${toHex(c1.g + (c2.g - c1.g) * t)}${toHex(c1.b + (c2.b - c1.b) * t)}`
}

/** Perceived brightness, 0–1. */
export function luminance(hex) {
  const { r, g, b } = hexToRgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

/** Pick whichever of two text colours reads better on `bg`. */
export function readableOn(bg, light = '#ffffff', dark = '#1f2430') {
  return luminance(bg) > 0.62 ? dark : light
}

/* ── Themes ────────────────────────────────────────────────────── */

const BASE_ROOT = { fontSize: 19, bold: true, shape: 'round', strokeWidth: 0, maxWidth: 260 }
const BASE_L1 = { fontSize: 15, bold: false, shape: 'round', strokeWidth: 0, maxWidth: 240 }
const BASE_LN = { fontSize: 13.5, bold: false, shape: 'round', strokeWidth: 1.5, maxWidth: 230 }

/**
 * Branch palettes stay clear of violet and lavender on purpose: the app's own
 * accent is a single ink blue, and a purple branch next to it reads as a
 * selection state rather than a colour.
 */
export const THEMES = [
  {
    id: 'ink',
    name: 'Ink',
    dark: false,
    canvas: '#ffffff',
    grid: 'rgba(17,17,17,0.07)',
    connector: { color: '#c9ccd2', width: 2.2, style: 'curve', branchColored: true },
    root: { ...BASE_ROOT, fill: '#111111', textColor: '#ffffff' },
    level1: { ...BASE_L1, textColor: '#ffffff' },
    deep: { ...BASE_LN, fillTint: 0.9, textTint: -0.42 },
    branches: ['#1a4be0', '#0c8a6a', '#d9480f', '#c2255c', '#0b7285', '#a5650f', '#4b5a6b', '#2f9e44'],
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    dark: false,
    canvas: '#f3f5f8',
    grid: 'rgba(30,41,59,0.08)',
    connector: { color: '#94a3b8', width: 1.8, style: 'rounded', branchColored: false },
    root: { ...BASE_ROOT, fill: '#1e293b', textColor: '#ffffff', shape: 'rect' },
    level1: { ...BASE_L1, textColor: '#ffffff', shape: 'rect' },
    deep: { ...BASE_LN, shape: 'rect', fillTint: 0.92, textTint: -0.4 },
    branches: ['#475569', '#64748b', '#334155', '#526581', '#3f4d63', '#5b6b85', '#414f66', '#6b7a92'],
  },
  {
    id: 'clay',
    name: 'Clay',
    dark: false,
    canvas: '#fbf7f2',
    grid: 'rgba(120,72,40,0.08)',
    connector: { color: '#e0c2ad', width: 2.4, style: 'curve', branchColored: true },
    root: { ...BASE_ROOT, fill: '#9a3412', textColor: '#ffffff', shape: 'pill' },
    level1: { ...BASE_L1, textColor: '#ffffff', shape: 'pill' },
    deep: { ...BASE_LN, shape: 'pill', fillTint: 0.88, textTint: -0.42 },
    branches: ['#c2410c', '#be123c', '#a16207', '#9f1239', '#b45309', '#c2410c', '#e11d48', '#854d0e'],
  },
  {
    id: 'forest',
    name: 'Forest',
    dark: false,
    canvas: '#f5f8f4',
    grid: 'rgba(22,101,52,0.08)',
    connector: { color: '#a7c4a7', width: 2.2, style: 'rounded', branchColored: true },
    root: { ...BASE_ROOT, fill: '#14532d', textColor: '#ffffff' },
    level1: { ...BASE_L1, textColor: '#ffffff' },
    deep: { ...BASE_LN, fillTint: 0.9, textTint: -0.42 },
    branches: ['#15803d', '#0f766e', '#4d7c0f', '#047857', '#0e7490', '#65a30d', '#115e59', '#3f6212'],
  },
  {
    id: 'midnight',
    name: 'Midnight',
    dark: true,
    canvas: '#121316',
    grid: 'rgba(255,255,255,0.06)',
    connector: { color: '#3d424c', width: 2.2, style: 'curve', branchColored: true },
    root: { ...BASE_ROOT, fill: '#f2f2f0', textColor: '#121316' },
    level1: { ...BASE_L1, textColor: '#121316' },
    deep: { ...BASE_LN, fillTint: 0.8, textTint: 0.55, tintTarget: '#121316' },
    branches: ['#7aa2ff', '#3fd0b0', '#ffa66b', '#ff7a9a', '#5cc8e0', '#f2c14e', '#a3b1c2', '#7fdc6e'],
  },
  {
    id: 'paper',
    name: 'Paper',
    dark: false,
    canvas: '#fbfaf7',
    grid: 'rgba(43,42,38,0.07)',
    connector: { color: '#c9c2b4', width: 1.8, style: 'straight', branchColored: true },
    root: { ...BASE_ROOT, fill: '#ffffff', textColor: '#2b2a26', strokeWidth: 2, stroke: '#2b2a26' },
    level1: { ...BASE_L1, fillMode: 'outline', strokeWidth: 2 },
    deep: { ...BASE_LN, fillMode: 'outline', strokeWidth: 1.5, textTint: -0.15 },
    branches: ['#b45309', '#1d4ed8', '#15803d', '#b91c1c', '#0369a1', '#0f766e', '#a16207', '#be185d'],
  },
]

/** Themes from Mindmap Studio that were renamed or retired. */
const THEME_ALIASES = { indigo: 'ink', sunset: 'clay' }

export const DEFAULT_THEME = 'ink'

export function migrateThemeId(id) {
  const mapped = THEME_ALIASES[id] ?? id
  return THEMES.some((t) => t.id === mapped) ? mapped : DEFAULT_THEME
}

export const getTheme = (id) => THEMES.find((t) => t.id === (THEME_ALIASES[id] ?? id)) ?? THEMES[0]

/** The colour owned by a level-1 branch (by its index among the root's children). */
export function branchColor(theme, branchIndex) {
  if (branchIndex < 0) return theme.root.fill
  return theme.branches[branchIndex % theme.branches.length]
}

/**
 * Merge theme defaults with the node's own overrides.
 *
 * @param node     model node
 * @param depth    0 for the root
 * @param color    this node's branch colour
 * @param theme    theme object
 */
export function resolveStyle(node, depth, color, theme) {
  let base

  if (depth === 0) {
    base = { ...theme.root }
  } else if (depth === 1) {
    const spec = theme.level1
    base = spec.fillMode === 'outline'
      ? { ...spec, fill: theme.canvas, stroke: color, textColor: color }
      : { ...spec, fill: color, stroke: color, textColor: spec.textColor ?? readableOn(color) }
  } else {
    const spec = theme.deep
    if (spec.fillMode === 'outline') {
      base = { ...spec, fill: 'none', stroke: color, textColor: mix(color, '#1f2430', spec.textTint ?? 0) }
    } else {
      const target = spec.tintTarget ?? '#ffffff'
      const fill = mix(color, target, spec.fillTint ?? 0.88)
      const textColor = spec.textTint >= 0
        ? mix(color, '#ffffff', spec.textTint)
        : mix(color, '#1a1f2b', Math.abs(spec.textTint ?? 0.4))
      base = { ...spec, fill, stroke: mix(color, target, (spec.fillTint ?? 0.88) - 0.25), textColor }
    }
  }

  return {
    fill: '#ffffff',
    stroke: 'transparent',
    strokeWidth: 0,
    textColor: '#1f2430',
    fontSize: 14,
    bold: false,
    italic: false,
    shape: 'round',
    maxWidth: 240,
    ...base,
    ...node.style, // per-node overrides always win
    branchColor: color,
  }
}

/** Connector colour for the edge leading into `node`. */
export function connectorColor(theme, color, depth) {
  if (!theme.connector.branchColored || depth < 1) return theme.connector.color
  return depth === 1 ? color : mix(color, theme.canvas, 0.3)
}

export const SHAPES = [
  { id: 'round', name: 'Rounded' },
  { id: 'rect', name: 'Rectangle' },
  { id: 'pill', name: 'Pill' },
  { id: 'ellipse', name: 'Ellipse' },
  { id: 'diamond', name: 'Diamond' },
  { id: 'underline', name: 'Underline' },
  { id: 'none', name: 'No box' },
]

/** Swatch palette offered in the format panel; a custom colour input sits beside it. */
export const PALETTE = [
  '#111111', '#4b5a6b', '#94a3b8', '#ffffff',
  '#c92a2a', '#d9480f', '#e8590c', '#b7791f',
  '#2f9e44', '#0c8a6a', '#0b7285', '#1971c2',
  '#1a4be0', '#c2255c', '#e64980', '#fab005',
]
