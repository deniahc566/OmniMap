/**
 * OAuth 2.1 for MCP clients, the minimum the MCP authorization spec asks for:
 * protected-resource and authorization-server metadata, dynamic client
 * registration, the authorization-code flow with PKCE (S256 only), and
 * refresh tokens.
 *
 * Approving a client takes the same password as the web app. Tokens are
 * signed, not stored: they carry their client and expiry, and are signed with
 * the session key, so changing OMNIMAP_PASSWORD revokes every one of them.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const CODE_TTL_MS = 5 * 60 * 1000
const ACCESS_TTL_S = 60 * 60
const REFRESH_TTL_S = 180 * 24 * 60 * 60
const MAX_CLIENTS = 200

const b64url = (buf) => Buffer.from(buf).toString('base64url')

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

function validRedirect(uri) {
  try {
    const url = new URL(uri)
    if (url.hash) return false
    if (url.protocol === 'https:') return true
    // Desktop and CLI clients receive the code on a loopback port.
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

/** A display name for whoever made an edit: "Claude" for any Claude client. */
export function agentName(clientName) {
  if (!clientName || /claude/i.test(clientName)) return 'Claude'
  return String(clientName).slice(0, 40)
}

export class OAuth {
  constructor({ dataDir, auth }) {
    this.file = path.join(dataDir, 'oauth-clients.json')
    this.auth = auth
    this.clients = new Map()
    this.codes = new Map()
  }

  async init() {
    try {
      const list = JSON.parse(await fs.readFile(this.file, 'utf8'))
      for (const c of list) this.clients.set(c.client_id, c)
    } catch { /* none yet */ }
  }

  async persist() {
    const tmp = `${this.file}.${randomBytes(4).toString('hex')}.tmp`
    await fs.writeFile(tmp, JSON.stringify([...this.clients.values()], null, 2), { mode: 0o600 })
    await fs.rename(tmp, this.file)
  }

  /* ── Metadata ─────────────────────────────────────────────── */

  resourceMetadata(base) {
    return {
      resource: `${base}/mcp`,
      authorization_servers: [base],
      bearer_methods_supported: ['header'],
      scopes_supported: ['maps'],
      resource_name: 'OmniMap',
    }
  }

  serverMetadata(base) {
    return {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['maps'],
    }
  }

  /* ── Registration ─────────────────────────────────────────── */

  async register(body) {
    const uris = body?.redirect_uris
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === 'string' && validRedirect(u))) {
      return { status: 400, body: { error: 'invalid_redirect_uri', error_description: 'redirect_uris must be https URLs, or http on localhost' } }
    }
    const client = {
      client_id: `omc_${b64url(randomBytes(18))}`,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: typeof body.client_name === 'string' ? body.client_name.slice(0, 80) : 'MCP client',
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }
    this.clients.set(client.client_id, client)
    // Keep the newest clients; an abandoned registration costs nothing but space.
    while (this.clients.size > MAX_CLIENTS) this.clients.delete(this.clients.keys().next().value)
    await this.persist()
    return { status: 201, body: client }
  }

  /* ── Authorization ────────────────────────────────────────── */

  /** Validate the request; returns { client, params } or { error, redirect? }. */
  check(params) {
    const client = this.clients.get(params.client_id)
    if (!client) return { error: 'This app is not registered with OmniMap. Remove the connector and add it again.' }
    if (!client.redirect_uris.includes(params.redirect_uri)) return { error: 'The return address does not match this app’s registration.' }
    const fail = (error) => ({ redirect: this.redirectWith(params.redirect_uri, { error, state: params.state }) })
    if (params.response_type !== 'code') return fail('unsupported_response_type')
    if (!params.code_challenge || params.code_challenge_method !== 'S256') return fail('invalid_request')
    return { client }
  }

  redirectWith(uri, query) {
    const url = new URL(uri)
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v)
    return url.toString()
  }

  issueCode(client, params) {
    const code = b64url(randomBytes(24))
    this.codes.set(code, {
      clientId: client.client_id,
      redirectUri: params.redirect_uri,
      challenge: params.code_challenge,
      exp: Date.now() + CODE_TTL_MS,
    })
    for (const [k, v] of this.codes) if (v.exp < Date.now()) this.codes.delete(k)
    return this.redirectWith(params.redirect_uri, { code, state: params.state })
  }

  consentPage(client, params, { error = '' } = {}) {
    const hidden = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource']
      .map((k) => `<input type="hidden" name="${k}" value="${escapeHtml(params[k] ?? '')}">`).join('')
    const host = (() => { try { return new URL(params.redirect_uri).host } catch { return '' } })()
    const password = this.auth.enabled
      ? `<label for="pw">OmniMap password</label><input id="pw" name="password" type="password" autocomplete="current-password" autofocus required${error ? ' aria-invalid="true" aria-describedby="err"' : ''}>${error ? `<p id="err" class="err" role="alert">${escapeHtml(error)}</p>` : ''}`
      : ''
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Allow ${escapeHtml(client.client_name)} · OmniMap</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f4f4f4;color:#111;font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(420px,100%);padding:28px;border-radius:12px;background:#fff;border:1px solid rgba(17,17,17,.1);box-shadow:0 16px 40px -12px rgba(17,17,17,.18)}
h1{margin:16px 0 6px;font-size:22px;font-weight:600;letter-spacing:-.02em}p{margin:0 0 14px;color:#3a3a3a}
ul{margin:0 0 18px;padding-left:18px;color:#3a3a3a}label{display:block;margin:0 0 6px;font-size:12px;font-weight:600}
input[type=password]{width:100%;height:42px;padding:0 12px;border:1px solid rgba(17,17,17,.2);border-radius:8px;font:inherit;font-size:16px}
input:focus{outline:none;border-color:#1a4be0;box-shadow:0 0 0 3px rgba(26,75,224,.12)}
.err{margin:6px 0 0;color:#c92a2a;font-size:12px}.row{display:flex;gap:8px;margin-top:20px}
button{flex:1;height:42px;border:0;border-radius:8px;font:inherit;font-weight:500;cursor:pointer}
.allow{background:#1a4be0;color:#fff}.deny{background:#ebebeb;color:#111}.small{margin:14px 0 0;font-size:12px;color:#696969}
</style></head><body><main>
<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke-width="1.8" stroke-linecap="round"><path d="M10 10.5 C13 10.5 13 5 16.5 5" stroke="#111" opacity=".55"/><path d="M10.5 12 H16.5" stroke="#111" opacity=".55"/><path d="M10 13.5 C13 13.5 13 19 16.5 19" stroke="#1a4be0"/></g><circle cx="7" cy="12" r="4.2" fill="#111"/><circle cx="19" cy="5" r="2.3" fill="#111" opacity=".55"/><circle cx="19" cy="12" r="2.3" fill="#111" opacity=".55"/><circle cx="19" cy="19" r="2.3" fill="#1a4be0"/></svg>
<h1>Allow ${escapeHtml(client.client_name)} to use OmniMap?</h1>
<p>It will be able to:</p>
<ul><li>read every map on this server</li><li>create maps and edit topics</li><li>move maps to the trash</li></ul>
<form method="post" action="/oauth/authorize">${hidden}${password}
<div class="row"><button class="deny" name="decision" value="deny" type="submit" formnovalidate>Cancel</button><button class="allow" name="decision" value="allow" type="submit">Allow</button></div>
</form>
<p class="small">After you allow it, you return to ${escapeHtml(host)}. Changing the OmniMap password signs every connected app out.</p>
</main></body></html>`
  }

  /** Per-page CSP: the form posts here, then the browser follows a redirect to the app. */
  consentCsp(params) {
    let target = ''
    try { target = new URL(params.redirect_uri).origin } catch { /* checked before */ }
    return `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${target}; frame-ancestors 'none'; base-uri 'none'`
  }

  /* ── Tokens ───────────────────────────────────────────────── */

  sign(type, clientId, ttl) {
    const payload = b64url(JSON.stringify({ c: clientId, e: Math.floor(Date.now() / 1000) + ttl, n: b64url(randomBytes(6)) }))
    const body = `${type}.${payload}`
    return `${body}.${createHmac('sha256', this.auth.key).update(body).digest('base64url')}`
  }

  verify(token, type) {
    if (typeof token !== 'string') return null
    const parts = token.split('.')
    if (parts.length !== 3 || parts[0] !== type) return null
    const expected = Buffer.from(createHmac('sha256', this.auth.key).update(`${parts[0]}.${parts[1]}`).digest('base64url'))
    const given = Buffer.from(parts[2])
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
    let data
    try { data = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) } catch { return null }
    if (!data?.c || !(data.e > Date.now() / 1000)) return null
    const client = this.clients.get(data.c)
    if (!client) return null
    return { clientId: data.c, name: client.client_name }
  }

  tokens(clientId) {
    return {
      access_token: this.sign('oma', clientId, ACCESS_TTL_S),
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_S,
      refresh_token: this.sign('omr', clientId, REFRESH_TTL_S),
      scope: 'maps',
    }
  }

  exchange(form) {
    const bad = (error, description) => ({ status: 400, body: { error, error_description: description } })
    if (form.grant_type === 'authorization_code') {
      const entry = this.codes.get(form.code)
      this.codes.delete(form.code)
      if (!entry || entry.exp < Date.now()) return bad('invalid_grant', 'The code is unknown or expired')
      if (entry.clientId !== form.client_id) return bad('invalid_grant', 'The code belongs to another client')
      if (form.redirect_uri && entry.redirectUri !== form.redirect_uri) return bad('invalid_grant', 'redirect_uri does not match')
      if (typeof form.code_verifier !== 'string' || form.code_verifier.length < 43) return bad('invalid_grant', 'code_verifier is missing')
      const challenge = createHash('sha256').update(form.code_verifier).digest('base64url')
      if (challenge !== entry.challenge) return bad('invalid_grant', 'code_verifier does not match')
      return { status: 200, body: this.tokens(entry.clientId) }
    }
    if (form.grant_type === 'refresh_token') {
      const who = this.verify(form.refresh_token, 'omr')
      if (!who || (form.client_id && form.client_id !== who.clientId)) return bad('invalid_grant', 'The refresh token is invalid or expired')
      return { status: 200, body: this.tokens(who.clientId) }
    }
    return bad('unsupported_grant_type', 'Use authorization_code or refresh_token')
  }
}
