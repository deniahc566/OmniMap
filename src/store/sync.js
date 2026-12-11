/**
 * Autosave for the open map.
 *
 * Every change goes to an on-device draft within a third of a second, then to
 * the server once typing pauses. The server answers each save with a new
 * revision; a save names the revision it was based on.
 *
 * Working together: the server announces every save over a live stream. When
 * Claude (over MCP) or another tab saves the open map, this tab takes the new
 * version in at once, rings what changed, and offers Undo. If this tab has
 * unsaved changes of its own, the two are merged three ways (core/merge.js)
 * and saved; the same happens when a save is refused (409) because the map
 * moved on. Only if that fails does the user choose a version by hand.
 *
 * Status shown in the top bar: saving, saved, offline (kept on this device),
 * conflict, signed-out, error.
 */

import { useStore } from './useStore.js'
import { repo } from '../io/repo.js'
import { local } from '../io/local.js'
import { sanitizeDoc } from '../core/model.js'
import { getLayout } from '../core/layout.js'
import { silhouetteFromLayout } from '../core/silhouette.js'
import { thumbs } from '../io/thumbs.js'
import { api, CLIENT_ID } from '../io/api.js'
import { onServerEvent } from '../io/live.js'
import { mergeDocs, diffTopics, describeDiff } from '../core/merge.js'

const DRAFT_DELAY = 300
const SAVE_DELAY = 900
const SAVE_MAX_WAIT = 4000
const THUMB_EVERY = 20_000
const KEEPALIVE_LIMIT = 60_000

let unsubscribe = null
let draftTimer = null
let saveTimer = null
let retryTimer = null
let firstPendingAt = 0
let inFlight = null
let lastSavedDoc = null
let lastThumbAt = 0
let thumbStale = false
let retryDelay = 2000
let onSignedOut = null
let unsubscribeEvents = null
let unsubscribePresence = null
let presenceTimer = null
let presenceBeat = null
let pulling = null

const S = () => useStore.getState()

export function setSignedOutHandler(fn) {
  onSignedOut = fn
}

function thumbFor(doc) {
  try {
    return silhouetteFromLayout(getLayout(doc), { maxNodes: 300 })
  } catch {
    return null
  }
}

function clearTimers() {
  clearTimeout(draftTimer)
  clearTimeout(saveTimer)
  clearTimeout(retryTimer)
  draftTimer = saveTimer = retryTimer = null
}

function schedule() {
  const now = Date.now()
  if (!firstPendingAt) firstPendingAt = now
  clearTimeout(saveTimer)
  const wait = Math.max(0, Math.min(SAVE_DELAY, SAVE_MAX_WAIT - (now - firstPendingAt)))
  saveTimer = setTimeout(() => save(), wait)

  if (repo.mode === 'server') {
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      const { doc, sync } = S()
      local.saveDraft(doc, sync.rev).catch(() => {})
    }, DRAFT_DELAY)
  }
}

/**
 * Send the current doc. Saves never overlap: a change made while one is in
 * flight is picked up by the next.
 */
export async function save({ force = false, withThumb = false } = {}) {
  const state = S()
  const doc = state.doc
  if (!doc || doc === lastSavedDoc) return
  if (state.sync.status === 'conflict' && !force) return
  if (inFlight) {
    await inFlight.catch(() => {})
    return save({ force, withThumb })
  }

  clearTimeout(saveTimer)
  firstPendingAt = 0
  const thumbDue = withThumb || Date.now() - lastThumbAt > THUMB_EVERY
  const payload = { doc, baseRev: state.sync.rev, thumb: thumbDue ? thumbFor(doc) : undefined, force }

  state.setSync({ status: 'saving', message: '' })
  inFlight = repo.save(doc.id, payload)
  try {
    const entry = await inFlight
    lastSavedDoc = doc
    if (thumbDue) { lastThumbAt = Date.now(); thumbStale = false } else thumbStale = true
    retryDelay = 2000
    const current = S()
    current.setSync({ status: 'saved', rev: entry.rev, savedAt: Date.now(), message: '' })
    if (current.doc === doc) {
      current.markClean()
      if (repo.mode === 'server') local.clearDraft(doc.id).catch(() => {})
    } else {
      schedule()
    }
  } catch (error) {
    handleError(error)
  } finally {
    inFlight = null
  }
}

function handleError(error) {
  const status = error?.status ?? 0
  const state = S()
  if (status === 409) {
    // The map moved on since this tab loaded it: merge, then save again.
    pullRemote()
      .then((result) => {
        if (!result) throw new Error('nothing to merge')
        announce(result, null)
      })
      .catch(() => {
        S().setSync({ status: 'conflict', message: 'This map changed in another tab or device.' })
        S().setUi({ dialog: 'conflict' })
      })
    return
  }
  if (status === 401) {
    state.setSync({ status: 'signed-out', message: 'Sign in again to keep saving.' })
    onSignedOut?.()
    return
  }
  if (status === 0 || status >= 500) {
    state.setSync({ status: 'offline', message: 'Kept on this device. Retrying…' })
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => save(), retryDelay)
    retryDelay = Math.min(retryDelay * 2, 30_000)
    return
  }
  state.setSync({ status: 'error', message: error?.message || 'The map could not be saved' })
}

function onChange(state, prev) {
  if (state.doc === prev.doc || !state.dirty) return
  schedule()
}

function onOnline() {
  if (S().sync.status === 'offline') {
    retryDelay = 2000
    save()
  }
}

/** Last chance before the tab goes away: a small map rides a keepalive request. */
function onHide() {
  if (document.visibilityState !== 'hidden') return
  const { doc, sync, dirty } = S()
  if (!dirty || doc === lastSavedDoc || sync.status === 'conflict' || repo.mode !== 'server') return
  const body = JSON.stringify({ doc, baseRev: sync.rev })
  if (body.length < KEEPALIVE_LIMIT) {
    fetch(`/api/maps/${encodeURIComponent(doc.id)}`, {
      method: 'PUT',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-OmniMap-Client': CLIENT_ID },
      body,
    }).then((res) => {
      if (res.ok) return res.json().then((entry) => {
        lastSavedDoc = doc
        S().setSync({ status: 'saved', rev: entry.rev, savedAt: Date.now() })
        local.clearDraft(doc.id).catch(() => {})
      })
    }).catch(() => {})
  }
}

/* ── Working together ──────────────────────────────────────────── */

/**
 * Bring in the server's newer version of the open map: taken as is when this
 * tab has nothing unsaved, merged with this tab's changes when it has.
 * Resolves to { diff, merged } or null when there was nothing newer.
 */
export function pullRemote() {
  if (pulling) return pulling
  pulling = (async () => {
    if (inFlight) await inFlight.catch(() => {})
    const before = S()
    const id = before.doc?.id
    if (!id) return null
    const record = await repo.load(id)
    if (record.rev <= S().sync.rev) return null
    const theirs = sanitizeDoc(record.doc)
    const current = S().doc
    if (current.id !== id) return null
    const clean = current === lastSavedDoc || !lastSavedDoc
    const next = clean ? theirs : mergeDocs(lastSavedDoc, current, theirs)
    const diff = diffTopics(current, next)
    S().applyRemote(next, { dirty: !clean, flashIds: [...diff.added, ...diff.changed] })
    // Keep the whole map in view unless the person has panned or zoomed themselves.
    if (!S().viewTouched) S().fitToScreen()
    lastSavedDoc = theirs
    thumbStale = true
    S().setSync({ status: clean ? 'saved' : 'saving', rev: record.rev, savedAt: Date.now(), message: '' })
    if (!clean) save()
    return { diff, merged: !clean }
  })().finally(() => { pulling = null })
  return pulling
}

function announce({ diff, merged }, by) {
  const what = describeDiff(diff)
  if (!what) return
  const state = S()
  if (merged) state.notify(`${by ? `${by} ${what}` : `Updated elsewhere: ${what}`}. Merged with your edits.`)
  else if (by) state.notify(`${by} ${what}`, 'info', { label: 'Undo', run: () => S().undo() })
  else state.notify(`Updated elsewhere: ${what}`, 'info', { label: 'Undo', run: () => S().undo() })
}

function onEvent(event) {
  const state = S()
  if (event.type === 'resync') {
    pullRemote().then((r) => r && announce(r, null)).catch(() => {})
    return
  }
  if (!state.doc || event.id !== state.doc.id) return
  if (event.client && event.client === CLIENT_ID) return // our own save
  if (event.type === 'saved' && event.rev > state.sync.rev) {
    pullRemote().then((r) => r && announce(r, event.by)).catch(() => {})
  } else if (event.type === 'deleted') {
    state.notify(`${event.by ?? 'Someone'} moved this map to the trash`, 'error', {
      label: 'Restore',
      run: () => repo.restore(event.id).catch(() => {}),
    }, 15_000)
  }
}

/** Tell the server which map and topics this tab has in front of it, for Claude. */
function sendPresence() {
  if (repo.mode !== 'server' || document.visibilityState === 'hidden') return
  const { doc, selection } = S()
  if (doc) api.presence(doc.id, selection)
}

function onVisible() {
  if (document.visibilityState === 'visible') {
    sendPresence()
    // Events may have been missed while the tab slept.
    pullRemote().then((r) => r && announce(r, null)).catch(() => {})
  }
}

function attach() {
  detach()
  unsubscribe = useStore.subscribe(onChange)
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onHide)
  if (repo.mode === 'server') {
    unsubscribeEvents = onServerEvent(onEvent)
    unsubscribePresence = useStore.subscribe((s, prev) => {
      if (s.selection === prev.selection) return
      clearTimeout(presenceTimer)
      presenceTimer = setTimeout(sendPresence, 500)
    })
    document.addEventListener('visibilitychange', onVisible)
    presenceBeat = setInterval(sendPresence, 4 * 60 * 1000)
    sendPresence()
  }
}

function detach() {
  unsubscribe?.()
  unsubscribe = null
  unsubscribeEvents?.()
  unsubscribeEvents = null
  unsubscribePresence?.()
  unsubscribePresence = null
  clearTimeout(presenceTimer)
  clearInterval(presenceBeat)
  window.removeEventListener('online', onOnline)
  document.removeEventListener('visibilitychange', onHide)
  document.removeEventListener('visibilitychange', onVisible)
}

/**
 * Open a map by id. Resolves to { draftConflict } when this device holds
 * unsaved edits made on top of an older server version.
 */
export async function openMap(id) {
  clearTimers()
  detach()
  lastSavedDoc = null
  inFlight = null
  const record = await repo.load(id)
  const doc = sanitizeDoc(record.doc)
  const state = S()

  let draft = null
  if (repo.mode === 'server') {
    try { draft = await local.loadDraft(id) } catch { draft = null }
  }

  state.setSync({ status: 'saved', rev: record.rev, savedAt: record.savedAt ?? 0, message: '' })

  if (draft && draft.doc && draft.baseRev === record.rev) {
    // Edits this device never got to send, on top of the latest version: just carry on.
    state.loadDoc(sanitizeDoc(draft.doc), { dirty: true })
    // The server's copy is what the draft was based on: the base for any merge.
    lastSavedDoc = doc
    lastThumbAt = 0
    thumbStale = true
    attach()
    save()
    return { restoredDraft: true }
  }

  state.loadDoc(doc)
  lastSavedDoc = S().doc
  lastThumbAt = 0
  // A map imported from Mindmap Studio has no picture yet: draw one on close.
  thumbStale = !(await repo.thumb(id).catch(() => null))
  attach()

  if (draft && draft.doc) {
    return { draftConflict: { doc: sanitizeDoc(draft.doc), at: draft.at } }
  }
  return {}
}

/** Create a map on the server (or in this browser) and return its id. */
export async function createMap(doc) {
  const thumb = thumbFor(doc)
  await repo.save(doc.id, { doc, baseRev: 0, thumb })
  return doc.id
}

let closing = Promise.resolve()

/** Resolves once the last map closed has finished its final save. */
export const afterClose = () => closing

/** Flush and stop autosaving: leaving the editor. */
export function closeMap() {
  clearTimers()
  detach()
  if (repo.mode === 'server') api.presence(null, [])
  closing = (async () => {
    const { doc, sync } = S()
    if (!doc || sync.status === 'conflict') return
    if (doc !== lastSavedDoc) {
      await save({ withThumb: true }).catch(() => {})
    } else if (thumbStale) {
      thumbStale = false
      await repo.saveThumb(doc.id, thumbFor(doc)).catch(() => {})
    }
    thumbs.drop(doc.id)
  })()
  return closing
}

/** The user chose in the conflict dialog. */
export async function resolveConflict(choice) {
  const state = S()
  state.setUi({ dialog: null })
  if (choice === 'mine') {
    state.setSync({ status: 'saving' })
    lastSavedDoc = null
    await save({ force: true, withThumb: true })
    return
  }
  // Theirs: reload the server's version and drop this device's edits.
  const id = state.doc.id
  if (repo.mode === 'server') await local.clearDraft(id).catch(() => {})
  await openMap(id)
  S().notify('Loaded the latest saved version')
}

/** Use the draft this device kept instead of the server copy. */
export function adoptDraft(doc) {
  const state = S()
  state.replaceDoc(doc)
  save({ force: true, withThumb: true })
}

export function discardDraft(id) {
  return local.clearDraft(id).catch(() => {})
}
