/**
 * One Server-Sent Events stream per tab: every save, delete and restore on the
 * server, from any tab, device or Claude. Listeners get { type, id, rev,
 * title, by, client }, and { type: 'resync' } after a dropped connection
 * comes back, since events sent while it was down are lost.
 */

import { repo } from './repo.js'

const listeners = new Set()
let source = null
let wasOpen = false

function connect() {
  if (source || repo.mode !== 'server' || typeof EventSource === 'undefined') return
  source = new EventSource('/api/events')
  source.onopen = () => {
    if (wasOpen) for (const fn of listeners) fn({ type: 'resync' })
    wasOpen = true
  }
  source.onmessage = (message) => {
    let event
    try { event = JSON.parse(message.data) } catch { return }
    for (const fn of listeners) fn(event)
  }
}

export function onServerEvent(fn) {
  listeners.add(fn)
  connect()
  return () => listeners.delete(fn)
}

export function closeEvents() {
  source?.close()
  source = null
  wasOpen = false
}
