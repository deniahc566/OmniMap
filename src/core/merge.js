/**
 * Three-way merge of two edits of one map, for when Claude (or another tab)
 * saves while this tab has changes of its own.
 *
 * `base` is the version both sides started from, `mine` this tab's, `theirs`
 * the server's. Each topic merges field by field: a field one side changed
 * takes that side's value; when both changed it, this tab wins (the person
 * at the keyboard). Topics added on either side are kept, a deletion on either
 * side wins, and child order keeps the server's order with this tab's own
 * insertions and removals applied. sanitizeDoc then repairs the tree.
 */

import { sanitizeDoc } from './model.js'

const FIELDS = ['text', 'note', 'link', 'icons', 'collapsed', 'style', 'showNoteInline']
const DOC_FIELDS = ['title', 'layout', 'themeId', 'connector', 'showAllNotes']

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** Order of `theirs`, with the items `mine` added or removed since `base`. */
function mergeList(base = [], mine = [], theirs = []) {
  if (same(mine, base)) return theirs
  if (same(theirs, base)) return mine
  const removedByMe = new Set(base.filter((x) => !mine.includes(x)))
  const out = theirs.filter((x) => !removedByMe.has(x))
  mine.forEach((x, i) => {
    if (base.includes(x) || out.includes(x)) return
    // Put each of my new items after the nearest earlier item still present.
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(mine[j])
      if (k >= 0) { at = k + 1; break }
    }
    out.splice(at, 0, x)
  })
  return out
}

function mergeNode(b, m, t) {
  const out = { ...t }
  for (const field of FIELDS) {
    if (!same(m[field], b[field])) out[field] = m[field]
  }
  out.childIds = mergeList(b.childIds, m.childIds, t.childIds)
  return out
}

function mergeRecords(base = {}, mine = {}, theirs = {}, mergeOne) {
  const out = {}
  const ids = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])
  for (const id of ids) {
    const b = base[id]
    const m = mine[id]
    const t = theirs[id]
    if (!b) {
      // New on one side (or both, which only an id collision could cause).
      if (m && t) out[id] = mergeOne({ ...t, childIds: [] }, m, t)
      else out[id] = m ?? t
      continue
    }
    if (!m || !t) continue // deleted on a side: deletion wins
    out[id] = mergeOne(b, m, t)
  }
  return out
}

export function mergeDocs(base, mine, theirs) {
  const out = { ...theirs }
  for (const field of DOC_FIELDS) {
    if (!same(mine[field], base[field])) out[field] = mine[field]
  }
  out.nodes = mergeRecords(base.nodes, mine.nodes, theirs.nodes, mergeNode)
  out.canvasNotes = mergeRecords(base.canvasNotes, mine.canvasNotes, theirs.canvasNotes, (b, m, t) => {
    const note = { ...t }
    for (const key of ['text', 'x', 'y', 'w', 'h', 'style']) if (!same(m[key], b[key])) note[key] = m[key]
    return note
  })
  out.updatedAt = Math.max(Number(mine.updatedAt) || 0, Number(theirs.updatedAt) || 0)
  return sanitizeDoc(out)
}

/** Which topics a change added, edited or removed: for the highlight and the toast. */
export function diffTopics(before, after) {
  const added = []
  const changed = []
  let removed = 0
  for (const [id, node] of Object.entries(after.nodes)) {
    const old = before.nodes[id]
    if (!old) added.push(id)
    else if (FIELDS.some((f) => !same(old[f], node[f])) || old.parentId !== node.parentId) changed.push(id)
  }
  for (const id of Object.keys(before.nodes)) if (!after.nodes[id]) removed += 1
  const meta = DOC_FIELDS.some((f) => !same(before[f], after[f]))
  return { added, changed, removed, meta }
}

export function describeDiff({ added, changed, removed, meta }) {
  const n = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`
  const parts = []
  if (added.length) parts.push(`added ${n(added.length, 'topic')}`)
  if (changed.length) parts.push(`edited ${n(changed.length, 'topic')}`)
  if (removed) parts.push(`removed ${n(removed, 'topic')}`)
  if (meta && !parts.length) parts.push('changed the map settings')
  return parts.join(', ')
}
