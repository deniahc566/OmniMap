import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeLayout } from '../src/core/layout.js'
import { silhouetteFromLayout } from '../src/core/silhouette.js'
import { sanitizeDoc, docFromTree, LAYOUT_IDS } from '../src/core/model.js'
import { THEMES } from '../src/core/themes.js'
import { createSampleDoc } from '../src/core/sample.js'
import { docFromTemplate, TEMPLATES } from '../src/core/templates.js'
import { toMarkdown, fromMarkdown, toOpml, fromOpml } from '../src/io/markdown.js'
import { fold } from '../src/core/text.js'
import { validateThumb } from '../server/storage.mjs'

test('every layout and theme produces a picture the server accepts', () => {
  for (const layout of LAYOUT_IDS) {
    for (const theme of THEMES) {
      const doc = { ...createSampleDoc(), layout, themeId: theme.id }
      const thumb = silhouetteFromLayout(computeLayout(doc))
      assert.ok(validateThumb(JSON.parse(JSON.stringify(thumb))), `${layout} / ${theme.id}`)
    }
  }
})

test('user styling (no fill, custom colours, borders) still passes thumb validation', () => {
  const doc = createSampleDoc()
  const ids = Object.keys(doc.nodes)
  doc.nodes[ids[1]] = { ...doc.nodes[ids[1]], style: { fill: 'none', strokeWidth: 3, color: '#abcdef', shape: 'underline' } }
  doc.nodes[ids[2]] = { ...doc.nodes[ids[2]], style: { shape: 'ellipse', textColor: '#123456' } }
  doc.nodes[doc.rootId] = { ...doc.nodes[doc.rootId], style: { strokeWidth: 2 } }
  assert.ok(validateThumb(JSON.parse(JSON.stringify(silhouetteFromLayout(computeLayout(doc))))))
})

test('Mindmap Studio files migrate: old theme names map to new ones', () => {
  const raw = { ...createSampleDoc(), themeId: 'indigo', layout: 'nonsense', schema: 2 }
  const doc = sanitizeDoc(raw)
  assert.equal(doc.themeId, 'ink')
  assert.equal(doc.layout, 'mindmap')
  assert.equal(sanitizeDoc({ ...raw, themeId: 'sunset' }).themeId, 'clay')
})

test('sanitizeDoc drops orphans and breaks cycles', () => {
  const doc = docFromTree({ text: 'Root', children: [{ text: 'A' }, { text: 'B' }] })
  const [a, b] = doc.nodes[doc.rootId].childIds
  doc.nodes[a].childIds = [doc.rootId] // a cycle back to the root
  doc.nodes.orphan = { id: 'orphan', text: 'lost', childIds: [] }
  const clean = sanitizeDoc(doc)
  assert.equal(clean.nodes.orphan, undefined)
  assert.deepEqual(clean.nodes[a].childIds, [])
  assert.ok(clean.nodes[b])
})

// OPML parsing needs the browser's DOMParser; Markdown runs anywhere.
test('Markdown round-trips text, notes, links and icons', () => {
  const doc = docFromTree({
    text: 'Kế hoạch',
    children: [
      { text: 'Nghiên cứu', icons: ['⭐'], note: 'Ghi chú', children: [{ text: 'Phỏng vấn', link: 'https://example.com' }] },
      { text: 'Xây dựng' },
    ],
  })
  const formats = [[toMarkdown, (t) => fromMarkdown(t, 'x')]]
  if (typeof DOMParser !== 'undefined') formats.push([toOpml, (t) => fromOpml(t, 'x')])
  for (const [write, read] of formats) {
    const back = read(write(doc))
    const root = back.nodes[back.rootId]
    const first = back.nodes[root.childIds[0]]
    assert.equal(first.text, 'Nghiên cứu')
    assert.deepEqual(first.icons, ['⭐'])
    assert.equal(first.note, 'Ghi chú')
    assert.equal(back.nodes[first.childIds[0]].link, 'https://example.com')
  }
})

test('every template opens as a valid map in its own layout', () => {
  for (const t of TEMPLATES) {
    const doc = sanitizeDoc(docFromTemplate(t.id))
    assert.equal(doc.layout, t.id)
    assert.ok(doc.nodes[doc.rootId])
  }
})

test('search folding ignores Vietnamese accents', () => {
  assert.equal(fold('Tiếng Việt Đà Nẵng'), 'tieng viet da nang')
})
