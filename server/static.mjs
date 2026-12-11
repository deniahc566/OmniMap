/**
 * Static file serving for the built client.
 *
 * The whole of dist/ is a couple of megabytes, so it is read and compressed
 * once at start-up (brotli and gzip) and served from memory. Hashed assets are
 * cached for a year; index.html is revalidated every time so a deploy shows up
 * on the next load.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import { createHash } from 'node:crypto'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.webmanifest', '.txt'])

async function walk(dir, base = dir, out = []) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(full, base, out)
    else out.push(full)
  }
  return out
}

export async function loadStatic(distDir) {
  const files = new Map()
  let list
  try {
    list = await walk(distDir)
  } catch {
    return null
  }

  for (const full of list) {
    const rel = '/' + path.relative(distDir, full).split(path.sep).join('/')
    const ext = path.extname(full).toLowerCase()
    const body = await fs.readFile(full)
    const entry = {
      body,
      type: MIME[ext] ?? 'application/octet-stream',
      etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`,
      immutable: rel.startsWith('/assets/'),
    }
    if (COMPRESSIBLE.has(ext) && body.length > 1024) {
      entry.br = zlib.brotliCompressSync(body, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length },
      })
      entry.gzip = zlib.gzipSync(body, { level: 9 })
    }
    files.set(rel, entry)
  }

  if (!files.has('/index.html')) return null
  return files
}

/** Serve one file from the in-memory table. Returns false if there is nothing to serve. */
export function serveStatic(files, req, res, pathname, headers) {
  let entry = files.get(pathname)
  // Client-side routes (/, /m/<id>) all get the app shell.
  if (!entry && !pathname.startsWith('/assets/') && !path.extname(pathname)) entry = files.get('/index.html')
  if (!entry) return false

  const out = {
    ...headers,
    'Content-Type': entry.type,
    ETag: entry.etag,
    'Cache-Control': entry.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    Vary: 'Accept-Encoding',
  }

  if (req.headers['if-none-match'] === entry.etag) {
    res.writeHead(304, out)
    res.end()
    return true
  }

  const accept = String(req.headers['accept-encoding'] ?? '')
  let body = entry.body
  if (entry.br && /\bbr\b/.test(accept)) { body = entry.br; out['Content-Encoding'] = 'br' }
  else if (entry.gzip && /\bgzip\b/.test(accept)) { body = entry.gzip; out['Content-Encoding'] = 'gzip' }

  out['Content-Length'] = body.length
  res.writeHead(200, out)
  res.end(req.method === 'HEAD' ? undefined : body)
  return true
}
