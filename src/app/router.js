/**
 * A two-route router: the library at "/", a map at "/m/<id>". History API
 * only; the server answers every non-file path with the app shell.
 */

import { useSyncExternalStore } from 'react'

/** A map created from the library opens with its central topic ready to type into. */
export const EDIT_ROOT_KEY = 'omnimap:edit-root'

const listeners = new Set()

function emit() {
  for (const fn of listeners) fn()
}

if (typeof window !== 'undefined') window.addEventListener('popstate', emit)

export function navigate(path, { replace = false } = {}) {
  if (path === window.location.pathname) return
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  emit()
}

function parse(pathname) {
  const match = pathname.match(/^\/m\/([a-z0-9]{6,40})\/?$/)
  if (match) return { name: 'map', id: match[1] }
  return { name: 'library' }
}

let cachedPath = null
let cachedRoute = null

function snapshot() {
  const path = window.location.pathname
  if (path !== cachedPath) {
    cachedPath = path
    cachedRoute = parse(path)
  }
  return cachedRoute
}

export function useRoute() {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    snapshot,
  )
}
