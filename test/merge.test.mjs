import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as M from '../src/core/model.js'
import { mergeDocs, diffTopics, describeDiff } from '../src/core/merge.js'

function base() {
  return M.docFromTree({ text: 'Root', children: [{ text: 'A', children: [{ text: 'A1' }] }, { text: 'B' }] })
}
const kids = (doc, id = doc.rootId) => doc.nodes[id].childIds.map((c) => doc.nodes[c].text)
const find = (doc, text) => Object.values(doc.nodes).find((n) => n.text === text)

test('my edit and Claude\'s additions both survive', () => {
  const b = base()
  const a = find(b, 'A').id
  const mine = M.updateNode(b, a, { text: 'A renamed' })
  const theirs = M.addChild(M.addChild(b, b.rootId, 'C').doc, a, 'A2').doc
  const merged = mergeDocs(b, mine, theirs)
  assert.deepEqual(kids(merged), ['A renamed', 'B', 'C'])
  assert.deepEqual(kids(merged, a), ['A1', 'A2'])
})

test('both sides add children to the same topic: all kept, mine after my neighbour', () => {
  const b = base()
  const mine = M.addChild(b, b.rootId, 'Mine', 1).doc // between A and B
  const theirs = M.addChild(b, b.rootId, 'Theirs').doc
  assert.deepEqual(kids(mergeDocs(b, mine, theirs)), ['A', 'Mine', 'B', 'Theirs'])
})

test('the same field changed on both sides: this tab wins; other fields merge', () => {
  const b = base()
  const a = find(b, 'A').id
  const mine = M.updateNode(b, a, { text: 'Mine' })
  const theirs = M.updateNode(M.updateNode(b, a, { text: 'Theirs' }), a, { note: 'from Claude' })
  const merged = mergeDocs(b, mine, theirs)
  assert.equal(merged.nodes[a].text, 'Mine')
  assert.equal(merged.nodes[a].note, 'from Claude')
})

test('a deletion on either side wins, and nothing is left orphaned', () => {
  const b = base()
  const a = find(b, 'A').id
  const a1 = find(b, 'A1').id
  const mine = M.removeNodes(b, [a]).doc
  const theirs = M.updateNode(b, a1, { text: 'edited under a deleted branch' })
  const merged = mergeDocs(b, mine, theirs)
  assert.equal(merged.nodes[a], undefined)
  assert.equal(merged.nodes[a1], undefined)
  assert.deepEqual(kids(merged), ['B'])
})

test('a move on my side and an edit on theirs combine', () => {
  const b = base()
  const bId = find(b, 'B').id
  const a = find(b, 'A').id
  const mine = M.moveNode(b, bId, a)
  const theirs = M.updateNode(b, bId, { icons: ['✅'] })
  const merged = mergeDocs(b, mine, theirs)
  assert.deepEqual(kids(merged), ['A'])
  assert.deepEqual(kids(merged, a), ['A1', 'B'])
  assert.deepEqual(merged.nodes[bId].icons, ['✅'])
})

test('map settings: mine wins only where I changed them', () => {
  const b = base()
  const mine = M.setDocMeta(b, { title: 'My title' })
  const theirs = M.setDocMeta(b, { themeId: 'midnight' })
  const merged = mergeDocs(b, mine, theirs)
  assert.equal(merged.title, 'My title')
  assert.equal(merged.themeId, 'midnight')
})

test('diffTopics feeds a short description', () => {
  const b = base()
  const after = M.addChild(M.updateNode(b, find(b, 'B').id, { text: 'B2' }), b.rootId, 'C').doc
  const d = diffTopics(b, after)
  assert.equal(d.added.length, 1)
  assert.equal(describeDiff(d), 'added 1 topic, edited 1 topic')
})
