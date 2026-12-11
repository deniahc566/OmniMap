/**
 * A map as text Claude can read and act on: an indented outline with each
 * topic's id in brackets, notes and links under their topic.
 */

import { getPath } from '../../src/core/model.js'
import { getTheme } from '../../src/core/themes.js'

const LAYOUT_NAMES = {
  mindmap: 'mind map',
  'logic-right': 'logic chart',
  org: 'org chart',
  timeline: 'timeline',
  fishbone: 'fishbone',
}

export const layoutName = (id) => LAYOUT_NAMES[id] ?? id

export function mapUrl(baseUrl, id) {
  return baseUrl ? `${baseUrl}/m/${id}` : `/m/${id}`
}

export function mapHeader(doc, { rev, baseUrl } = {}) {
  const count = Object.keys(doc.nodes).length
  const updated = new Date(Number(doc.updatedAt) || Date.now()).toISOString().replace('T', ' ').slice(0, 16)
  return [
    `Map “${doc.title}” (map_id: ${doc.id}${rev ? `, rev ${rev}` : ''})`,
    `Layout: ${layoutName(doc.layout)} · Theme: ${getTheme(doc.themeId).name} · ${count} topic${count === 1 ? '' : 's'} · Updated ${updated} UTC`,
    `Open in OmniMap: ${mapUrl(baseUrl, doc.id)}`,
  ].join('\n')
}

/**
 * @param fromId   start at this topic (default: the central topic)
 * @param depth    levels below the start to include
 * @param maxTopics stop after this many lines and say how many were left out
 */
export function renderOutline(doc, { fromId = doc.rootId, depth = Infinity, maxTopics = 500 } = {}) {
  const lines = []
  let shown = 0
  let hidden = 0

  const visit = (id, level) => {
    const node = doc.nodes[id]
    if (!node) return
    if (shown >= maxTopics) {
      hidden += 1
      for (const child of node.childIds) visit(child, level + 1)
      return
    }
    shown += 1
    const pad = '  '.repeat(level)
    const icons = node.icons?.length ? `${node.icons.join('')} ` : ''
    const flags = []
    if (id === doc.rootId) flags.push('central topic')
    if (node.collapsed && node.childIds.length) flags.push('collapsed')
    if (node.style?.color) flags.push(`colour ${node.style.color}`)
    const text = (node.text || '(empty)').replace(/\n/g, ' / ')
    lines.push(`${pad}- ${icons}${text} [${id}]${flags.length ? ` (${flags.join(', ')})` : ''}`)
    if (node.note) for (const line of node.note.split('\n')) lines.push(`${pad}  > ${line}`)
    if (node.link) lines.push(`${pad}  link: ${node.link}`)
    if (level >= depth) {
      const below = countBelow(doc, id)
      if (below) lines.push(`${pad}  … ${below} more topic${below === 1 ? '' : 's'} below (read_map with topic_id ${id})`)
      return
    }
    for (const child of node.childIds) visit(child, level + 1)
  }

  if (fromId !== doc.rootId) {
    const path = getPath(doc, fromId).slice(0, -1).map((p) => doc.nodes[p]?.text || '(empty)')
    if (path.length) lines.push(`Path: ${path.join(' › ')}`)
  }
  visit(fromId, 0)
  if (hidden) lines.push(`… ${hidden} more topics not shown. Use read_map with topic_id to read one branch.`)

  const notes = Object.values(doc.canvasNotes ?? {})
  if (notes.length && fromId === doc.rootId) {
    lines.push('', 'Sticky notes on the canvas:')
    for (const note of notes) lines.push(`- ${note.text.replace(/\n/g, ' / ') || '(empty)'}`)
  }
  return lines.join('\n')
}

function countBelow(doc, id) {
  let n = 0
  const walk = (x) => { for (const c of doc.nodes[x]?.childIds ?? []) { n += 1; walk(c) } }
  walk(id)
  return n
}

/** "Central › Branch › Topic" for a search hit. */
export function pathText(doc, id) {
  return getPath(doc, id).map((p) => doc.nodes[p]?.text || '(empty)').join(' › ')
}
