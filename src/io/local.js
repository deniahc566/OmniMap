/**
 * Browser storage, in IndexedDB.
 *
 * Two jobs. When the app is served without the OmniMap server (a static host,
 * `npm run dev` alone), this is the whole library. With the server, it holds
 * drafts: every change lands here first, so a dropped connection or a closed
 * tab never loses an edit the server has not confirmed.
 */

import { get, set, del, createStore } from 'idb-keyval'

const store = createStore('omnimap', 'kv')

const INDEX = 'library:index'
const docKey = (id) => `library:doc:${id}`
const thumbKey = (id) => `library:thumb:${id}`
const trashKey = (id) => `library:trash:${id}`
const draftKey = (id) => `draft:${id}`

function summary(doc, rev) {
  return {
    id: doc.id,
    title: doc.title || 'Untitled map',
    rev,
    updatedAt: doc.updatedAt,
    createdAt: doc.createdAt,
    nodeCount: Object.keys(doc.nodes).length,
    layout: doc.layout,
    themeId: doc.themeId,
  }
}

export const local = {
  async list() {
    const index = (await get(INDEX, store)) ?? []
    return [...index].sort((a, b) => b.updatedAt - a.updatedAt)
  },

  async load(id) {
    const record = await get(docKey(id), store)
    if (!record) {
      const error = new Error('No map with that id')
      error.status = 404
      throw error
    }
    return record
  },

  async save(id, { doc, baseRev, thumb, force }) {
    const current = await get(docKey(id), store)
    const currentRev = current?.rev ?? 0
    if (!force && currentRev !== baseRev) {
      const error = new Error('conflict')
      error.status = 409
      error.body = { current: { rev: currentRev } }
      throw error
    }
    const rev = currentRev + 1
    await set(docKey(id), { rev, savedAt: Date.now(), doc }, store)
    if (thumb) await set(thumbKey(id), thumb, store)
    const entry = summary(doc, rev)
    const index = ((await get(INDEX, store)) ?? []).filter((e) => e.id !== id)
    index.push(entry)
    await set(INDEX, index, store)
    return entry
  },

  async remove(id) {
    const record = await get(docKey(id), store)
    if (record) await set(trashKey(id), record, store)
    await del(docKey(id), store)
    await del(thumbKey(id), store)
    const index = ((await get(INDEX, store)) ?? []).filter((e) => e.id !== id)
    await set(INDEX, index, store)
  },

  async restore(id) {
    const record = await get(trashKey(id), store)
    if (!record) return null
    await del(trashKey(id), store)
    return local.save(id, { doc: record.doc, baseRev: 0, force: true })
  },

  thumb: (id) => get(thumbKey(id), store),
  saveThumb: (id, thumb) => (thumb ? set(thumbKey(id), thumb, store) : Promise.resolve()),

  async history() {
    return []
  },

  /* ── Drafts ───────────────────────────────────────────────── */

  saveDraft: (doc, baseRev) => set(draftKey(doc.id), { doc, baseRev, at: Date.now() }, store),
  loadDraft: (id) => get(draftKey(id), store),
  clearDraft: (id) => del(draftKey(id), store),
}
