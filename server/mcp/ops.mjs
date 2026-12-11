/**
 * Batched edits for Claude. A batch applies in order, all or nothing, using
 * the same pure model functions the editor uses. Topics added in the batch can
 * carry a `ref` that later operations use in place of an id.
 */

import * as M from '../../src/core/model.js'
import { fromMarkdown } from '../../src/io/markdown.js'
import { THEMES, SHAPES } from '../../src/core/themes.js'

export class OpError extends Error {}

export const LIMITS = { ops: 200, text: 2000, note: 20000, link: 2000, icons: 12, topics: 5000, depth: 12 }

const HEX = /^#[0-9a-fA-F]{6}$/
const SHAPE_IDS = SHAPES.map((s) => s.id)

function themeIdFrom(value) {
  const v = String(value).toLowerCase()
  const hit = THEMES.find((t) => t.id === v || t.name.toLowerCase() === v)
  if (!hit) throw new OpError(`no theme "${value}"; use one of ${THEMES.map((t) => t.id).join(', ')}`)
  return hit.id
}

const LAYOUT_ALIASES = { 'mind map': 'mindmap', 'logic chart': 'logic-right', logic: 'logic-right', 'org chart': 'org' }

function layoutIdFrom(value) {
  const v = String(value).toLowerCase()
  const id = LAYOUT_ALIASES[v] ?? v
  if (!M.LAYOUT_IDS.includes(id)) throw new OpError(`no layout "${value}"; use one of ${M.LAYOUT_IDS.join(', ')}`)
  return id
}

function text(value, label, max, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new OpError(`${label} is required`)
    return undefined
  }
  if (typeof value !== 'string') throw new OpError(`${label} must be text`)
  if (value.length > max) throw new OpError(`${label} is longer than ${max} characters`)
  return value
}

function icons(value) {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some((i) => typeof i !== 'string' || i.length > 16)) {
    throw new OpError('icons must be a list of emoji')
  }
  return value.slice(0, LIMITS.icons)
}

function link(value) {
  const v = text(value, 'link', LIMITS.link)
  if (v && !/^(https?:\/\/|mailto:)/i.test(v)) throw new OpError('link must start with http://, https:// or mailto:')
  return v
}

export function applyOperations(input, operations) {
  if (!Array.isArray(operations) || operations.length === 0) throw new OpError('operations must be a non-empty list')
  if (operations.length > LIMITS.ops) throw new OpError(`at most ${LIMITS.ops} operations per call`)

  let doc = input
  const refs = {}
  const touched = new Set()
  const counts = { added: 0, updated: 0, styled: 0, moved: 0, deleted: 0, map: 0 }

  const resolve = (value, label) => {
    if (typeof value !== 'string' || !value) throw new OpError(`${label} is required`)
    const id = refs[value] ?? value
    if (!doc.nodes[id]) throw new OpError(`no topic "${value}" in this map (${label})`)
    return id
  }

  const addTree = (parentId, spec, index, level) => {
    if (level > LIMITS.depth) throw new OpError(`children nest deeper than ${LIMITS.depth} levels`)
    if (!spec || typeof spec !== 'object') throw new OpError('each child must be an object with text')
    const label = text(spec.text, 'text', LIMITS.text, { required: true })
    const result = M.addChild(doc, parentId, label, index)
    doc = result.doc
    const patch = {}
    const note = text(spec.note, 'note', LIMITS.note)
    if (note !== undefined) patch.note = note
    const url = link(spec.link)
    if (url !== undefined) patch.link = url
    const ic = icons(spec.icons)
    if (ic !== undefined) patch.icons = ic
    if (Object.keys(patch).length) doc = M.updateNode(doc, result.id, patch)
    if (spec.ref !== undefined) {
      if (typeof spec.ref !== 'string' || !spec.ref) throw new OpError('ref must be text')
      if (refs[spec.ref]) throw new OpError(`ref "${spec.ref}" is used twice`)
      refs[spec.ref] = result.id
    }
    touched.add(result.id)
    counts.added += 1
    if (spec.children !== undefined) {
      if (!Array.isArray(spec.children)) throw new OpError('children must be a list')
      for (const child of spec.children) addTree(result.id, child, null, level + 1)
    }
    return result.id
  }

  operations.forEach((op, i) => {
    try {
      if (!op || typeof op !== 'object') throw new OpError('each operation must be an object')
      switch (op.op) {
        case 'add': {
          const parent = resolve(op.parent, 'parent')
          const index = Number.isInteger(op.index) ? Math.max(0, op.index) : null
          addTree(parent, op, index, 0)
          break
        }
        case 'add_outline': {
          const parent = resolve(op.parent, 'parent')
          const markdown = text(op.markdown, 'markdown', 200_000, { required: true })
          const imported = fromMarkdown(markdown, '')
          const root = imported.nodes[imported.rootId]
          // A leading "# Heading" becomes one branch; a plain list adds each item.
          const tops = root.text ? [imported.rootId] : root.childIds
          if (!tops.length) throw new OpError('markdown has no list items or headings')
          for (const top of tops) {
            const clip = M.cloneSubtree(imported, top)
            const pasted = M.pasteSubtree(doc, parent, clip)
            doc = pasted.doc
            for (const id of M.collectSubtree(doc, pasted.id)) touched.add(id)
            counts.added += Object.keys(clip.nodes).length
          }
          break
        }
        case 'update': {
          const id = resolve(op.topic, 'topic')
          const patch = {}
          const t = text(op.text, 'text', LIMITS.text)
          if (t !== undefined) patch.text = t
          const note = text(op.note, 'note', LIMITS.note)
          if (note !== undefined) patch.note = note
          const url = link(op.link)
          if (url !== undefined) patch.link = url
          const ic = icons(op.icons)
          if (ic !== undefined) patch.icons = ic
          if (op.collapsed !== undefined) patch.collapsed = Boolean(op.collapsed)
          if (op.show_note !== undefined) patch.showNoteInline = Boolean(op.show_note)
          if (!Object.keys(patch).length) throw new OpError('update needs at least one of text, note, link, icons, collapsed, show_note')
          doc = M.updateNode(doc, id, patch)
          touched.add(id)
          counts.updated += 1
          break
        }
        case 'style': {
          const id = resolve(op.topic, 'topic')
          if (op.reset) {
            doc = M.updateNodes(doc, [id], { style: {} })
          } else {
            const patch = {}
            for (const [key, field] of [['color', 'color'], ['fill', 'fill'], ['text_color', 'textColor']]) {
              if (op[key] === undefined) continue
              if (op[key] === null) { patch[field] = null; continue }
              if (!(HEX.test(op[key]) || (key === 'fill' && op[key] === 'none'))) throw new OpError(`${key} must be a colour like #1a4be0`)
              patch[field] = op[key].toLowerCase()
            }
            if (op.shape !== undefined) {
              if (!SHAPE_IDS.includes(op.shape)) throw new OpError(`shape must be one of ${SHAPE_IDS.join(', ')}`)
              patch.shape = op.shape
            }
            for (const key of ['bold', 'italic', 'underline']) if (op[key] !== undefined) patch[key] = Boolean(op[key])
            if (op.font_size !== undefined) {
              if (!Number.isFinite(op.font_size) || op.font_size < 9 || op.font_size > 48) throw new OpError('font_size must be between 9 and 48')
              patch.fontSize = Math.round(op.font_size)
            }
            if (!Object.keys(patch).length) throw new OpError('style needs a colour, fill, text_color, shape, bold, italic, underline, font_size or reset')
            doc = M.styleNodes(doc, [id], patch)
          }
          touched.add(id)
          counts.styled += 1
          break
        }
        case 'move': {
          const id = resolve(op.topic, 'topic')
          const parent = resolve(op.parent, 'parent')
          if (id === doc.rootId) throw new OpError('the central topic cannot move')
          if (id === parent || M.isDescendant(doc, id, parent)) throw new OpError('a topic cannot move inside itself')
          const index = Number.isInteger(op.index) ? Math.max(0, op.index) : null
          doc = M.moveNode(doc, id, parent, index)
          touched.add(id)
          counts.moved += 1
          break
        }
        case 'delete': {
          const id = resolve(op.topic, 'topic')
          if (id === doc.rootId) throw new OpError('the central topic cannot be deleted; update its text instead')
          const removed = M.collectSubtree(doc, id).length
          doc = M.removeNodes(doc, [id]).doc
          counts.deleted += removed
          break
        }
        case 'set_map': {
          const patch = {}
          const title = text(op.title, 'title', 200)
          if (title !== undefined) patch.title = title.trim() || 'Untitled map'
          if (op.layout !== undefined) patch.layout = layoutIdFrom(op.layout)
          if (op.theme !== undefined) patch.themeId = themeIdFrom(op.theme)
          if (op.show_all_notes !== undefined) patch.showAllNotes = Boolean(op.show_all_notes)
          if (!Object.keys(patch).length) throw new OpError('set_map needs title, layout, theme or show_all_notes')
          doc = M.setDocMeta(doc, patch)
          counts.map += 1
          break
        }
        default:
          throw new OpError(`unknown op "${op.op}"; use add, add_outline, update, style, move, delete or set_map`)
      }
      if (Object.keys(doc.nodes).length > LIMITS.topics) throw new OpError(`a map holds at most ${LIMITS.topics} topics`)
    } catch (error) {
      if (error instanceof OpError) throw new OpError(`Operation ${i + 1} (${op?.op ?? '?'}): ${error.message}. Nothing was changed.`)
      throw error
    }
  })

  return { doc, refs, touched: [...touched].filter((id) => doc.nodes[id]), counts }
}

export function describeCounts(counts) {
  const parts = []
  if (counts.added) parts.push(`added ${counts.added} topic${counts.added === 1 ? '' : 's'}`)
  if (counts.updated) parts.push(`updated ${counts.updated}`)
  if (counts.styled) parts.push(`restyled ${counts.styled}`)
  if (counts.moved) parts.push(`moved ${counts.moved}`)
  if (counts.deleted) parts.push(`deleted ${counts.deleted}`)
  if (counts.map) parts.push('changed the map settings')
  return parts.join(', ') || 'no changes'
}
