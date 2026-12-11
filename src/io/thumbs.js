/**
 * Library card pictures, cached for the session. The editor drops a map's
 * entry when it closes, so the library shows the picture it just saved.
 */

const cache = new Map()

export const thumbs = {
  get: (id) => cache.get(id),
  has: (id) => cache.has(id),
  set: (id, value) => { if (value) cache.set(id, value) },
  drop: (id) => cache.delete(id),
}
