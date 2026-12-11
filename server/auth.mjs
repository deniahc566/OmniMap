/**
 * Single-owner password sign-in.
 *
 * The session cookie holds an expiry and an HMAC over it, keyed by a server
 * secret and the password itself: changing OMNIMAP_PASSWORD signs everyone out.
 * No session table, nothing to clean up.
 */

import { createHmac, createHash, timingSafeEqual, randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export const COOKIE = 'omnimap_session'
const SESSION_DAYS = 30

const sha256 = (value) => createHash('sha256').update(value).digest()

/** Load OMNIMAP_SECRET, or create and keep a random one in the data folder. */
export async function loadSecret(dataDir, fromEnv) {
  if (fromEnv) return fromEnv
  const file = path.join(dataDir, '.secret')
  try {
    const existing = (await fs.readFile(file, 'utf8')).trim()
    if (existing.length >= 32) return existing
  } catch { /* first run */ }
  const secret = randomBytes(32).toString('hex')
  await fs.writeFile(file, secret, { mode: 0o600 })
  return secret
}

export function parseCookies(header = '') {
  const out = {}
  for (const part of header.split(';')) {
    const at = part.indexOf('=')
    if (at < 0) continue
    const key = part.slice(0, at).trim()
    if (key) out[key] = decodeURIComponent(part.slice(at + 1).trim())
  }
  return out
}

export class Auth {
  constructor({ password, secret, secureCookies }) {
    this.enabled = Boolean(password)
    this.passwordHash = password ? sha256(password) : null
    this.key = secret + ':' + (password ? sha256(password).toString('hex') : '')
    this.secureCookies = secureCookies
    /** ip -> { count, until } */
    this.attempts = new Map()
  }

  sign(expires) {
    return createHmac('sha256', this.key).update(String(expires)).digest('base64url')
  }

  checkPassword(candidate) {
    if (!this.enabled || typeof candidate !== 'string') return false
    return timingSafeEqual(sha256(candidate), this.passwordHash)
  }

  issue() {
    const expires = Date.now() + SESSION_DAYS * 864e5
    return `${expires}.${this.sign(expires)}`
  }

  isValid(token) {
    if (!this.enabled) return true
    if (!token || typeof token !== 'string') return false
    const [expires, mac] = token.split('.')
    if (!expires || !mac || Number(expires) < Date.now()) return false
    const expected = Buffer.from(this.sign(expires))
    const given = Buffer.from(mac)
    return expected.length === given.length && timingSafeEqual(expected, given)
  }

  isAuthed(req) {
    return this.isValid(parseCookies(req.headers.cookie)[COOKIE])
  }

  cookie(value, { secure, clear = false } = {}) {
    const parts = [
      `${COOKIE}=${clear ? '' : encodeURIComponent(value)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      clear ? 'Max-Age=0' : `Max-Age=${SESSION_DAYS * 86400}`,
    ]
    if (secure) parts.push('Secure')
    return parts.join('; ')
  }

  /** Five wrong passwords from one address locks it out for ten minutes. */
  isLockedOut(ip) {
    const entry = this.attempts.get(ip)
    if (!entry) return false
    if (entry.until && entry.until > Date.now()) return true
    if (entry.until && entry.until <= Date.now()) this.attempts.delete(ip)
    return false
  }

  recordFailure(ip) {
    const entry = this.attempts.get(ip) ?? { count: 0, first: Date.now(), until: 0 }
    if (Date.now() - entry.first > 10 * 60 * 1000) { entry.count = 0; entry.first = Date.now() }
    entry.count += 1
    if (entry.count >= 5) entry.until = Date.now() + 10 * 60 * 1000
    this.attempts.set(ip, entry)
    // Keep the table from growing without bound under a spray of addresses.
    if (this.attempts.size > 5000) this.attempts.delete(this.attempts.keys().next().value)
  }

  recordSuccess(ip) {
    this.attempts.delete(ip)
  }
}
