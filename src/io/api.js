/**
 * The server's JSON API. Every call throws an ApiError carrying the status, so
 * callers can tell "sign in" (401), "someone else saved" (409) and "offline"
 * (status 0) apart.
 */

/** Identifies this tab, so it can ignore the echo of its own saves. */
export const CLIENT_ID = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32)

export class ApiError extends Error {
  constructor(status, message, body = null) {
    super(message)
    this.status = status
    this.body = body
  }
}

async function call(method, url, body, { keepalive = false } = {}) {
  let res
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      keepalive,
      headers: {
        Accept: 'application/json',
        'X-OmniMap-Client': CLIENT_ID,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'The server could not be reached')
  }

  let data = null
  const type = res.headers.get('content-type') ?? ''
  if (type.includes('application/json')) {
    try { data = await res.json() } catch { data = null }
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data)
  return data
}

const enc = encodeURIComponent

export const api = {
  /** Resolves to null when there is no OmniMap server behind this page. */
  async health() {
    try {
      const data = await call('GET', '/api/health')
      return data?.mode === 'server' ? data : null
    } catch {
      return null
    }
  },
  signIn: (password) => call('POST', '/api/session', { password }),
  signOut: () => call('DELETE', '/api/session'),
  list: () => call('GET', '/api/maps').then((d) => d.maps),
  load: (id) => call('GET', `/api/maps/${enc(id)}`),
  save: (id, payload, opts) => call('PUT', `/api/maps/${enc(id)}`, payload, opts),
  remove: (id) => call('DELETE', `/api/maps/${enc(id)}`),
  restore: (id) => call('POST', `/api/maps/${enc(id)}/restore`),
  thumb: (id) => call('GET', `/api/maps/${enc(id)}/thumb`),
  saveThumb: (id, thumb) => call('PUT', `/api/maps/${enc(id)}/thumb`, { thumb }),
  history: (id) => call('GET', `/api/maps/${enc(id)}/history`).then((d) => d.versions),
  version: (id, version) => call('GET', `/api/maps/${enc(id)}/history/${enc(version)}`),
  presence: (mapId, selection) => call('PUT', '/api/presence', { mapId, selection }).catch(() => {}),
}
