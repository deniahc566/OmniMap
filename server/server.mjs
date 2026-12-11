/**
 * OmniMap server.
 *
 * Serves the built client and a small JSON API over the maps on disk. No npm
 * dependencies: node:http, node:fs and node:crypto are all it needs, so the
 * container is Node and two folders.
 *
 *   GET    /api/health                      mode, whether sign-in is needed
 *   POST   /api/session                     sign in   { password }
 *   DELETE /api/session                     sign out
 *   GET    /api/maps                        library list
 *   GET    /api/maps/:id                    { rev, doc }
 *   PUT    /api/maps/:id                    { doc, baseRev, thumb?, force? } -> { rev, ... } | 409
 *   DELETE /api/maps/:id                    move to trash
 *   POST   /api/maps/:id/restore            back from the trash
 *   GET    /api/maps/:id/thumb              silhouette JSON for the library card
 *   PUT    /api/maps/:id/thumb              replace the silhouette { thumb }
 *   GET    /api/maps/:id/history            earlier versions
 *   GET    /api/maps/:id/history/:version   one earlier version
 */

import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { Storage, ConflictError, NotFoundError, ValidationError } from './storage.mjs'
import { Auth, loadSecret } from './auth.mjs'
import { loadStatic, serveStatic } from './static.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VERSION = '2.0.0'
const MAX_BODY = 16 * 1024 * 1024

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    // React writes positions as style attributes.
    "style-src 'self' 'unsafe-inline'",
    // Exports rasterise an SVG data URI with the map font embedded.
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; '),
}

export function readConfig(env = process.env) {
  return {
    port: Number(env.PORT) || 8080,
    host: env.HOST || '0.0.0.0',
    dataDir: path.resolve(env.DATA_DIR || path.join(HERE, '..', 'data')),
    distDir: path.resolve(env.DIST_DIR || path.join(HERE, '..', 'dist')),
    password: env.OMNIMAP_PASSWORD || '',
    secret: env.OMNIMAP_SECRET || '',
    trustProxy: ['1', 'true', 'yes'].includes(String(env.TRUST_PROXY).toLowerCase()),
    secureCookie: String(env.OMNIMAP_SECURE_COOKIE || 'auto').toLowerCase(),
  }
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] ?? '')
    // Requiring JSON also blocks cross-site form posts: a browser cannot send
    // this content type to another origin without a CORS preflight we never grant.
    if (!type.startsWith('application/json')) return reject(new HttpError(415, 'Send JSON'))
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'The map is larger than 16 MB'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch {
        reject(new HttpError(400, 'The request is not valid JSON'))
      }
    })
    req.on('error', reject)
  })
}

export async function createApp(config = readConfig()) {
  const storage = new Storage(config.dataDir)
  const stats = await storage.init()
  const secret = await loadSecret(config.dataDir, config.secret)
  const auth = new Auth({ password: config.password, secret, secureCookies: config.secureCookie })
  const files = await loadStatic(config.distDir)

  const clientIp = (req) => {
    if (config.trustProxy) {
      const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()
      if (forwarded) return forwarded
    }
    return req.socket.remoteAddress ?? 'unknown'
  }

  const isHttps = (req) => {
    if (config.secureCookie === '1' || config.secureCookie === 'true') return true
    if (config.secureCookie === '0' || config.secureCookie === 'false') return false
    if (req.socket.encrypted) return true
    return config.trustProxy && String(req.headers['x-forwarded-proto'] ?? '').startsWith('https')
  }

  const send = (res, status, body, extra = {}) => {
    const json = body === undefined ? '' : JSON.stringify(body)
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra,
    })
    res.end(json)
  }

  /** Same-origin check for writes, on top of SameSite cookies and the JSON-only rule. */
  const sameOrigin = (req) => {
    const origin = req.headers.origin
    if (!origin) return true
    try {
      return new URL(origin).host === req.headers.host
    } catch {
      return false
    }
  }

  async function api(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean) // ['api', ...]
    const method = req.method

    if (method !== 'GET' && method !== 'HEAD' && !sameOrigin(req)) throw new HttpError(403, 'Cross-origin request refused')

    if (parts[1] === 'health' && parts.length === 2) {
      return send(res, 200, {
        ok: true,
        version: VERSION,
        mode: 'server',
        auth: auth.enabled,
        authed: auth.isAuthed(req),
      })
    }

    if (parts[1] === 'session' && parts.length === 2) {
      if (method === 'POST') {
        if (!auth.enabled) return send(res, 200, { ok: true })
        const ip = clientIp(req)
        if (auth.isLockedOut(ip)) throw new HttpError(429, 'Too many wrong passwords. Wait ten minutes, then try again.')
        const { password } = await readJson(req)
        if (!auth.checkPassword(password)) {
          auth.recordFailure(ip)
          throw new HttpError(401, 'Wrong password')
        }
        auth.recordSuccess(ip)
        return send(res, 200, { ok: true }, { 'Set-Cookie': auth.cookie(auth.issue(), { secure: isHttps(req) }) })
      }
      if (method === 'DELETE') {
        return send(res, 200, { ok: true }, { 'Set-Cookie': auth.cookie('', { secure: isHttps(req), clear: true }) })
      }
      throw new HttpError(405, 'Method not allowed')
    }

    if (!auth.isAuthed(req)) throw new HttpError(401, 'Sign in first')

    if (parts[1] !== 'maps') throw new HttpError(404, 'No such endpoint')

    // /api/maps
    if (parts.length === 2) {
      if (method !== 'GET') throw new HttpError(405, 'Method not allowed')
      return send(res, 200, { maps: storage.list() })
    }

    const id = parts[2]

    // /api/maps/:id
    if (parts.length === 3) {
      if (method === 'GET') {
        const record = await storage.read(id)
        return send(res, 200, { rev: record.rev, savedAt: record.savedAt, doc: record.doc })
      }
      if (method === 'PUT') {
        const body = await readJson(req)
        const baseRev = Number.isInteger(body.baseRev) ? body.baseRev : 0
        const entry = await storage.save(id, { doc: body.doc, baseRev, thumb: body.thumb, force: body.force === true })
        return send(res, 200, entry)
      }
      if (method === 'DELETE') {
        await storage.remove(id)
        return send(res, 200, { ok: true })
      }
      throw new HttpError(405, 'Method not allowed')
    }

    const action = parts[3]

    if (action === 'restore' && parts.length === 4 && method === 'POST') {
      return send(res, 200, await storage.restore(id))
    }

    if (action === 'thumb' && parts.length === 4 && method === 'PUT') {
      const { thumb } = await readJson(req)
      await storage.saveThumb(id, thumb)
      return send(res, 200, { ok: true })
    }

    if (action === 'thumb' && parts.length === 4 && method === 'GET') {
      const thumb = await storage.readThumb(id)
      const etag = `"${createHash('sha1').update(thumb).digest('base64url').slice(0, 16)}"`
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...SECURITY_HEADERS, ETag: etag, 'Cache-Control': 'private, no-cache' })
        return res.end()
      }
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-cache',
        ETag: etag,
      })
      return res.end(thumb)
    }

    if (action === 'history' && method === 'GET') {
      if (parts.length === 4) return send(res, 200, { versions: await storage.history(id) })
      if (parts.length === 5) {
        const record = await storage.readVersion(id, parts[4])
        return send(res, 200, { rev: record.rev, savedAt: record.savedAt, doc: record.doc })
      }
    }

    throw new HttpError(404, 'No such endpoint')
  }

  const handler = async (req, res) => {
    let url
    try {
      url = new URL(req.url ?? '/', 'http://local')
    } catch {
      return send(res, 400, { error: 'Bad address' })
    }

    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await api(req, res, url)

      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' })
      if (!files) {
        res.writeHead(503, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
        return res.end('OmniMap has not been built yet. Run "npm run build", then restart the server.')
      }
      let pathname
      try {
        pathname = decodeURIComponent(url.pathname)
      } catch {
        return send(res, 400, { error: 'Bad address' })
      }
      if (!serveStatic(files, req, res, pathname, SECURITY_HEADERS)) {
        res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not found')
      }
    } catch (error) {
      if (error instanceof HttpError) return send(res, error.status, { error: error.message })
      if (error instanceof NotFoundError) return send(res, 404, { error: 'No map with that id' })
      if (error instanceof ValidationError) return send(res, 400, { error: error.message })
      if (error instanceof ConflictError) return send(res, 409, { error: 'conflict', current: error.current })
      console.error(error)
      if (!res.headersSent) send(res, 500, { error: 'The server could not finish that request' })
      else res.destroy()
    }
  }

  return { handler, storage, auth, stats, hasClient: Boolean(files) }
}

async function main() {
  const config = readConfig()
  const app = await createApp(config)
  const server = http.createServer(app.handler)
  server.keepAliveTimeout = 65_000
  server.requestTimeout = 60_000

  server.listen(config.port, config.host, () => {
    const shown = config.host === '0.0.0.0' ? 'localhost' : config.host
    console.log(`OmniMap ${VERSION} on http://${shown}:${config.port}`)
    console.log(`Data: ${config.dataDir} (${app.stats.maps} maps${app.stats.skipped ? `, ${app.stats.skipped} unreadable` : ''})`)
    if (!app.hasClient) console.warn('No client build found in dist/. Run "npm run build".')
    if (!app.auth.enabled) {
      console.warn('OMNIMAP_PASSWORD is not set: anyone who can reach this port can read and change your maps.')
    }
  })

  let closing = false
  const shutdown = async (signal) => {
    if (closing) return
    closing = true
    console.log(`${signal}: finishing writes`)
    server.close()
    server.closeIdleConnections?.()
    await app.storage.drain()
    process.exit(0)
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
