/**
 * Text interchange: Markdown and OPML, both directions.
 *
 * Both formats collapse to the same nested `{text, children}` shape that
 * `docFromTree` / `treeFromDoc` speak, so each format only has to deal with its
 * own syntax.
 */

import { docFromTree, treeFromDoc, sanitizeDoc } from '../core/model.js'

/* ── Markdown ──────────────────────────────────────────────────── */

/**
 * Headings carry the first levels, then nested bullets. Notes become
 * blockquotes and links are written as inline Markdown links.
 */
export function toMarkdown(doc) {
  const lines = []

  // Doc-level flags survive as a leading HTML-comment metadata block; markdown
  // renderers hide it and re-import parses it back out.
  const meta = { showAllNotes: !!doc.showAllNotes }
  lines.push('<!-- mindmap-meta ' + JSON.stringify(meta) + ' -->', '')

  const emit = (spec, depth) => {
    const label = spec.link ? `[${spec.text || 'Untitled'}](${spec.link})` : (spec.text || 'Untitled')
    const icons = spec.icons?.length ? `${spec.icons.join('')} ` : ''
    const inlineFlag = spec.showNoteInline ? ' <!-- @inline-note -->' : ''

    if (depth < 3) {
      lines.push(`${'#'.repeat(depth + 1)} ${icons}${label}${inlineFlag}`, '')
    } else {
      lines.push(`${'  '.repeat(depth - 3)}- ${icons}${label}${inlineFlag}`)
    }

    if (spec.note) {
      const indent = depth < 3 ? '' : '  '.repeat(depth - 3) + '  '
      for (const line of spec.note.split('\n')) lines.push(`${indent}> ${line}`)
      if (depth >= 3) lines.push('')
    }

    for (const child of spec.children ?? []) emit(child, depth + 1)
    if (depth < 3) lines.push('')
  }

  emit(treeFromDoc(doc), 0)

  const canvasNotes = Object.values(doc.canvasNotes ?? {})
  if (canvasNotes.length) {
    lines.push('', '<!-- mindmap-canvas-notes')
    lines.push(JSON.stringify({ notes: canvasNotes }, null, 2))
    lines.push('-->')
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

const LINK_RE = /^\[([^\]]*)\]\(([^)]*)\)$/

// Emoji written by `toMarkdown` as a prefix — including keycaps like 1️⃣.
const LEADING_ICONS = /^(?:(?:\p{Extended_Pictographic}|[0-9#*]️?⃣)[️‍\p{Extended_Pictographic}]*\s*)+/u

/** Lift a leading emoji run back out of the label and into `icons`. */
function extractIcons(text) {
  const match = text.match(LEADING_ICONS)
  if (!match) return { icons: [], rest: text }

  const run = match[0]
  const icons = typeof Intl !== 'undefined' && Intl.Segmenter
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(run)]
        .map((s) => s.segment.trim())
        .filter(Boolean)
    : run.trim().split(/\s+/).filter(Boolean)

  return { icons, rest: text.slice(run.length).trim() }
}

function splitLabel(raw) {
  const trimmed = raw.trim()
  const match = trimmed.match(LINK_RE)
  const link = match ? match[2].trim() : ''
  const { icons, rest } = extractIcons(match ? match[1].trim() : trimmed)
  return { text: rest, link, icons }
}

/**
 * Parse Markdown headings and bullet lists into a tree.
 *
 * Indentation is measured in whatever unit the file actually uses, so both
 * 2-space and 4-space (and tab) bullets nest correctly.
 */
const INLINE_NOTE_TAG = /\s*<!--\s*@inline-note\s*-->\s*$/

export function fromMarkdown(text, title = 'Imported map') {
  let source = String(text)

  // Lift out the canvas-notes payload and any doc-level metadata.
  let extractedCanvasNotes = []
  let extractedMeta = null

  source = source.replace(/<!--\s*mindmap-canvas-notes\s*([\s\S]*?)-->/, (_, body) => {
    try {
      const parsed = JSON.parse(body.trim())
      if (parsed && Array.isArray(parsed.notes)) extractedCanvasNotes = parsed.notes
    } catch { /* ignore, notes are lost */ }
    return ''
  })

  source = source.replace(/<!--\s*mindmap-meta\s+([\s\S]*?)-->/, (_, body) => {
    try { extractedMeta = JSON.parse(body.trim()) } catch { /* ignore */ }
    return ''
  })

  const root = { text: title, children: [], note: '', link: '', showNoteInline: false }
  const stack = [{ depth: -1, node: root, kind: 'root' }]
  let sawHeading = false

  const attach = (depth, node) => {
    while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop()
    stack[stack.length - 1].node.children.push(node)
    stack.push({ depth, node })
  }

  const stripInline = (raw) => {
    const m = raw.match(INLINE_NOTE_TAG)
    return { raw: raw.replace(INLINE_NOTE_TAG, ''), inline: !!m }
  }

  for (const rawLineOrig of source.split(/\r?\n/)) {
    if (!rawLineOrig.trim()) continue

    const heading = rawLineOrig.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      const stripped = stripInline(heading[2])
      const { text: label, link, icons } = splitLabel(stripped.raw)

      if (!sawHeading && level === 1) {
        sawHeading = true
        root.text = label
        root.link = link
        root.icons = icons
        root.showNoteInline = stripped.inline
        continue
      }
      sawHeading = true
      const node = { text: label, link, icons, note: '', showNoteInline: stripped.inline, children: [] }
      attach(level, node)
      continue
    }

    const bullet = rawLineOrig.match(/^(\s*)[-*+]\s+(.*)$/)
    if (bullet) {
      const indent = bullet[1].replace(/\t/g, '  ').length
      const stripped = stripInline(bullet[2])
      const { text: label, link, icons } = splitLabel(stripped.raw)
      const node = { text: label, link, icons, note: '', showNoteInline: stripped.inline, children: [] }
      attach(100 + indent, node)
      continue
    }

    const quote = rawLineOrig.match(/^\s*>\s?(.*)$/)
    if (quote) {
      const current = stack[stack.length - 1].node
      current.note = current.note ? `${current.note}\n${quote[1]}` : quote[1]
      continue
    }

    const stripped = stripInline(rawLineOrig)
    const { text: label, link, icons } = splitLabel(stripped.raw)
    if (label) attach(200, { text: label, link, icons, note: '', showNoteInline: stripped.inline, children: [] })
  }

  const doc = docFromTree(root, { title: root.text })

  if (extractedMeta && typeof extractedMeta.showAllNotes === 'boolean') {
    doc.showAllNotes = extractedMeta.showAllNotes
  }
  if (extractedCanvasNotes.length) {
    const canvasNotes = {}
    for (const note of extractedCanvasNotes) {
      if (!note || typeof note !== 'object' || typeof note.id !== 'string') continue
      canvasNotes[note.id] = { ...note }
    }
    doc.canvasNotes = canvasNotes
  }

  return doc
}

/* ── OPML ──────────────────────────────────────────────────────── */

const escapeXml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

export function toOpml(doc) {
  const emit = (spec, depth) => {
    const pad = '  '.repeat(depth + 2)
    const attrs = [
      `text="${escapeXml(spec.text)}"`,
      spec.note ? `_note="${escapeXml(spec.note)}"` : '',
      spec.link ? `url="${escapeXml(spec.link)}"` : '',
      spec.icons?.length ? `_icons="${escapeXml(spec.icons.join(' '))}"` : '',
      spec.showNoteInline ? `_showNoteInline="1"` : '',
    ].filter(Boolean).join(' ')

    if (!spec.children?.length) return `${pad}<outline ${attrs} />`
    return [
      `${pad}<outline ${attrs}>`,
      ...spec.children.map((child) => emit(child, depth + 1)),
      `${pad}</outline>`,
    ].join('\n')
  }

  const headExtras = []
  if (doc.showAllNotes) headExtras.push(`    <_showAllNotes>1</_showAllNotes>`)
  const canvasNotes = Object.values(doc.canvasNotes ?? {})
  if (canvasNotes.length) {
    headExtras.push(`    <_canvasNotes>${escapeXml(JSON.stringify(canvasNotes))}</_canvasNotes>`)
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXml(doc.title)}</title>`,
    `    <dateModified>${new Date(doc.updatedAt).toUTCString()}</dateModified>`,
    ...headExtras,
    '  </head>',
    '  <body>',
    emit(treeFromDoc(doc), 0),
    '  </body>',
    '</opml>',
    '',
  ].join('\n')
}

export function fromOpml(xml, fallbackTitle = 'Imported map') {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml')
  if (parsed.querySelector('parsererror')) throw new Error('That OPML file could not be parsed')

  const body = parsed.querySelector('body')
  if (!body) throw new Error('That OPML file has no body')

  const title = parsed.querySelector('head > title')?.textContent?.trim() || fallbackTitle

  const convert = (element) => ({
    text: element.getAttribute('text') ?? element.getAttribute('title') ?? '',
    note: element.getAttribute('_note') ?? '',
    link: element.getAttribute('url') ?? '',
    icons: (element.getAttribute('_icons') ?? '').split(/\s+/).filter(Boolean),
    showNoteInline: element.getAttribute('_showNoteInline') === '1',
    children: [...element.children]
      .filter((child) => child.tagName.toLowerCase() === 'outline')
      .map(convert),
  })

  const top = [...body.children].filter((el) => el.tagName.toLowerCase() === 'outline')
  if (!top.length) throw new Error('That OPML file has no topics')

  const tree = top.length === 1
    ? convert(top[0])
    : { text: title, note: '', link: '', children: top.map(convert) }

  const doc = docFromTree(tree, { title: tree.text || title })

  const head = parsed.querySelector('head')
  if (head) {
    const showAllEl = head.querySelector('_showAllNotes')
    if (showAllEl?.textContent?.trim() === '1') doc.showAllNotes = true

    const notesEl = head.querySelector('_canvasNotes')
    if (notesEl?.textContent) {
      try {
        const arr = JSON.parse(notesEl.textContent)
        if (Array.isArray(arr)) {
          const canvasNotes = {}
          for (const n of arr) {
            if (n && typeof n === 'object' && typeof n.id === 'string') canvasNotes[n.id] = { ...n }
          }
          doc.canvasNotes = canvasNotes
        }
      } catch { /* ignore malformed */ }
    }
  }

  return doc
}

/* ── Dispatch on file extension ────────────────────────────────── */

export function importByFilename(name, text) {
  const lower = name.toLowerCase()
  const base = name.replace(/\.[^.]+$/, '')

  if (lower.endsWith('.opml') || lower.endsWith('.xml')) return fromOpml(text, base)
  // Handled by files.js too, but accepted here so drag-and-drop is forgiving.
  if (lower.endsWith('.json')) return sanitizeDoc(JSON.parse(text))
  return fromMarkdown(text, base)
}