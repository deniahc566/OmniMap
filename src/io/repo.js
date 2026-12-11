/**
 * Where maps live. Chosen once at start-up: the OmniMap server when the page
 * came from one, otherwise this browser's IndexedDB. Both speak the same
 * shape, so nothing above this file knows which it is talking to.
 */

import { api } from './api.js'
import { local } from './local.js'

let backend = local
let mode = 'local'

export function useServer() {
  backend = {
    list: api.list,
    load: api.load,
    save: (id, payload, opts) => api.save(id, payload, opts),
    remove: api.remove,
    restore: api.restore,
    thumb: (id) => api.thumb(id).catch(() => null),
    saveThumb: api.saveThumb,
    history: api.history,
    version: api.version,
  }
  mode = 'server'
}

export const repo = {
  get mode() { return mode },
  list: () => backend.list(),
  load: (id) => backend.load(id),
  save: (id, payload, opts) => backend.save(id, payload, opts),
  remove: (id) => backend.remove(id),
  restore: (id) => backend.restore(id),
  thumb: (id) => backend.thumb(id),
  saveThumb: (id, thumb) => backend.saveThumb(id, thumb),
  history: (id) => backend.history(id),
  version: (id, version) => backend.version?.(id, version),
}
