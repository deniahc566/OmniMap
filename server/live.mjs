/**
 * Live state shared between browsers and Claude.
 *
 * - Events: every open tab holds one Server-Sent Events stream and hears each
 *   save, delete and restore, with who made it ("Claude", or a tab's id).
 * - Presence: each tab reports the map it has open and the topics selected,
 *   so Claude can ask "what is the user looking at?" over MCP.
 */

const KEEPALIVE_MS = 25_000
const PRESENCE_TTL_MS = 15 * 60 * 1000
const CLIENT_RE = /^[A-Za-z0-9_-]{8,64}$/

export function clientIdOf(req) {
  const value = String(req.headers['x-omnimap-client'] ?? '')
  return CLIENT_RE.test(value) ? value : null
}

export class Live {
  constructor(storage) {
    this.streams = new Set()
    /** clientId -> { mapId, selection, at } */
    this.presence = new Map()
    this.lastAgentEdit = new Map()

    storage.on('change', (event) => {
      this.broadcast(event)
      if (event.by && event.type === 'saved') this.lastAgentEdit.set(event.id, Date.now())
    })

    this.timer = setInterval(() => {
      for (const res of this.streams) res.write(': keepalive\n\n')
      const cutoff = Date.now() - PRESENCE_TTL_MS
      for (const [id, p] of this.presence) if (p.at < cutoff) this.presence.delete(id)
    }, KEEPALIVE_MS)
    this.timer.unref?.()
  }

  /** GET /api/events: one long-lived stream per tab. */
  open(req, res, headers) {
    res.writeHead(200, {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      // nginx buffers responses by default; this header turns that off here.
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 3000\n\n')
    this.streams.add(res)
    const close = () => this.streams.delete(res)
    req.on('close', close)
    res.on('error', close)
  }

  broadcast(event) {
    const line = `data: ${JSON.stringify(event)}\n\n`
    for (const res of this.streams) res.write(line)
  }

  setPresence(clientId, { mapId, selection }) {
    if (!clientId) return
    if (!mapId) {
      this.presence.delete(clientId)
      return
    }
    this.presence.set(clientId, {
      mapId: String(mapId),
      selection: Array.isArray(selection) ? selection.filter((s) => typeof s === 'string').slice(0, 50) : [],
      at: Date.now(),
    })
  }

  /** The most recent tab that has a map open, or null. */
  latestPresence() {
    let best = null
    for (const p of this.presence.values()) if (!best || p.at > best.at) best = p
    return best
  }

  close() {
    clearInterval(this.timer)
    for (const res of this.streams) res.end()
    this.streams.clear()
  }
}
