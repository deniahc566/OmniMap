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
 *   GET    /api/events                      live changes (Server-Sent Events)
 *   PUT    /api/presence                    which map and topics this tab has open
 *
 *   POST   /mcp                             Model Context Protocol, for Claude
 *   /.well-known/oauth-*, /oauth/*          OAuth 2.1 for MCP clients
 */

import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, timingSafeEqual } from 'node:crypto'
import { Storage, ConflictError, NotFoundError, ValidationError } from './storage.mjs'
import { Auth, loadSecret } from './auth.mjs'
import { loadStatic, serveStatic } from './static.mjs'
import { Live, clientIdOf } from './live.mjs'
import { OAuth, agentName } from './oauth.mjs'
import { createTools, SERVER_INSTRUCTIONS } from './mcp/tools.mjs'
import { createMcp, PROTOCOL_VERSIONS } from './mcp/protocol.mjs'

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
    // A fixed bearer token for MCP clients that take a header (Claude Code, scripts).
    mcpToken: env.OMNIMAP_MCP_TOKEN || '',
    // The address people reach OmniMap at, e.g. https://maps.example.com. Used in
    // OAuth metadata and map links; worked out from each request when unset.
    publicUrl: (env.OMNIMAP_PUBLIC_URL || '').replace(/\/+$/, ''),
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && timingSafeEqual(x, y)
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function readText(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError(413, 'Request too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** A form post or a JSON body, as a plain object of strings. */
async function readForm(req) {
  const type = String(req.headers['content-type'] ?? '')
  const raw = await readText(req)
  if (type.startsWith('application/json')) {
    try { return JSON.parse(raw || '{}') } catch { throw new HttpError(400, 'The request is not valid JSON') }
  }
  return Object.fromEntries(new URLSearchParams(raw))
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
  const live = new Live(storage)
  const oauth = new OAuth({ dataDir: config.dataDir, auth })
  await oauth.init()
  const tools = createTools({ storage, live })
  const mcp = createMcp({ tools, version: VERSION, instructions: SERVER_INSTRUCTIONS })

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

  const baseUrl = (req) => config.publicUrl || `${isHttps(req) ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`

  /** Who is calling /mcp: { agent } for a valid token, or null. Never a cookie: no CSRF here. */
  const mcpCaller = (req) => {
    const header = String(req.headers.authorization ?? '')
    const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
    if (token) {
      if (config.mcpToken && safeEqual(token, config.mcpToken)) return { agent: 'Claude' }
      const who = oauth.verify(token, 'oma')
      return who ? { agent: agentName(who.name) } : null
    }
    // A server with no password and no token is open to anyone; so is its MCP.
    if (!auth.enabled && !config.mcpToken) return { agent: 'Claude' }
    return null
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

    if (parts[1] === 'events' && parts.length === 2 && method === 'GET') {
      return live.open(req, res, SECURITY_HEADERS)
    }

    if (parts[1] === 'presence' && parts.length === 2 && method === 'PUT') {
      const body = await readJson(req)
      live.setPresence(clientIdOf(req), body ?? {})
      res.writeHead(204, SECURITY_HEADERS)
      return res.end()
    }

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
        const entry = await storage.save(id, { doc: body.doc, baseRev, thumb: body.thumb, force: body.force === true, client: clientIdOf(req) })
        return send(res, 200, entry)
      }
      if (method === 'DELETE') {
        await storage.remove(id, { client: clientIdOf(req) })
        return send(res, 200, { ok: true })
      }
      throw new HttpError(405, 'Method not allowed')
    }

    const action = parts[3]

    if (action === 'restore' && parts.length === 4 && method === 'POST') {
      return send(res, 200, await storage.restore(id, { client: clientIdOf(req) }))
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

  const sendJson = (res, status, body, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS, ...extra })
    res.end(body === undefined ? '' : JSON.stringify(body))
  }

  /** /mcp, OAuth metadata and the OAuth endpoints. */
  async function agentRoutes(req, res, url) {
    const p = url.pathname
    const method = req.method
    const base = baseUrl(req)

    if (method === 'OPTIONS') {
      res.writeHead(204, CORS)
      return res.end()
    }

    if (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp') {
      return sendJson(res, 200, oauth.resourceMetadata(base))
    }
    if (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/oauth-authorization-server/mcp') {
      return sendJson(res, 200, oauth.serverMetadata(base))
    }

    if (p === '/oauth/register' && method === 'POST') {
      const body = await readForm(req)
      const out = await oauth.register(body)
      return sendJson(res, out.status, out.body)
    }

    if (p === '/oauth/authorize' && (method === 'GET' || method === 'POST')) {
      const params = method === 'GET' ? Object.fromEntries(url.searchParams) : await readForm(req)
      const checked = oauth.check(params)
      const page = (status, html, csp) => {
        res.writeHead(status, {
          ...SECURITY_HEADERS,
          'Content-Security-Policy': csp ?? "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        res.end(html)
      }
      if (checked.error) return page(400, `<!doctype html><meta charset="utf-8"><title>OmniMap</title><p style="font:15px system-ui;margin:40px">${checked.error}</p>`)
      if (checked.redirect) {
        res.writeHead(302, { Location: checked.redirect, 'Cache-Control': 'no-store' })
        return res.end()
      }
      if (method === 'GET') return page(200, oauth.consentPage(checked.client, params), oauth.consentCsp(params))

      if (params.decision !== 'allow') {
        res.writeHead(302, { Location: oauth.redirectWith(params.redirect_uri, { error: 'access_denied', state: params.state }) })
        return res.end()
      }
      if (auth.enabled) {
        const ip = clientIp(req)
        if (auth.isLockedOut(ip)) {
          return page(429, oauth.consentPage(checked.client, params, { error: 'Too many wrong passwords. Wait ten minutes, then try again.' }), oauth.consentCsp(params))
        }
        if (!auth.checkPassword(params.password)) {
          auth.recordFailure(ip)
          return page(401, oauth.consentPage(checked.client, params, { error: 'Wrong password.' }), oauth.consentCsp(params))
        }
        auth.recordSuccess(ip)
      }
      res.writeHead(302, { Location: oauth.issueCode(checked.client, params), 'Cache-Control': 'no-store' })
      return res.end()
    }

    if (p === '/oauth/token' && method === 'POST') {
      const out = oauth.exchange(await readForm(req))
      return sendJson(res, out.status, out.body)
    }

    if (p === '/mcp') {
      if (method !== 'POST') return sendJson(res, 405, { error: 'Use POST' }, { Allow: 'POST, OPTIONS' })
      const caller = mcpCaller(req)
      if (!caller) {
        const presented = /^bearer /i.test(String(req.headers.authorization ?? ''))
        return sendJson(res, 401, { error: 'unauthorized' }, {
          'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"${presented ? ', error="invalid_token"' : ''}`,
        })
      }
      const version = req.headers['mcp-protocol-version']
      if (version && !PROTOCOL_VERSIONS.includes(version)) {
        return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: `Unsupported MCP protocol version ${version}` } })
      }
      let body
      try {
        body = await readJson(req)
      } catch (error) {
        if (error instanceof HttpError && error.status === 400) {
          return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
        }
        throw error
      }
      const out = await mcp.handleBody(body, { agent: caller.agent, baseUrl: base })
      if (out.status === 202) {
        res.writeHead(202, CORS)
        return res.end()
      }
      return sendJson(res, out.status, out.body)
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
      if (url.pathname === '/mcp' || url.pathname.startsWith('/.well-known/oauth') || url.pathname.startsWith('/oauth/')) {
        return await agentRoutes(req, res, url)
      }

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

  return { handler, storage, auth, live, oauth, stats, hasClient: Boolean(files), close: () => live.close() }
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
    console.log(`MCP for Claude: ${config.publicUrl || `http://${shown}:${config.port}`}/mcp (${config.mcpToken ? 'OAuth or OMNIMAP_MCP_TOKEN' : app.auth.enabled ? 'OAuth with the password' : 'open'})`)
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
