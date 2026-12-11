import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createApp, readConfig } from '../server/server.mjs'

let server
let base
let dataDir
let cookie = ''

const doc = (id, title = 'Test map') => ({
  id,
  title,
  rootId: 'root000001',
  nodes: { root000001: { id: 'root000001', text: 'Root', childIds: [], parentId: null } },
  updatedAt: Date.now(),
})

async function req(method, url, body, headers = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not json */ }
  return { status: res.status, json, headers: res.headers }
}

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omnimap-test-'))
  const config = { ...readConfig({}), dataDir, distDir: path.join(dataDir, 'no-dist'), password: 'correct horse' }
  const app = await createApp(config)
  server = http.createServer(app.handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  server.close()
  await fs.rm(dataDir, { recursive: true, force: true })
})

test('health reports that sign-in is needed', async () => {
  const { status, json } = await req('GET', '/api/health')
  assert.equal(status, 200)
  assert.equal(json.mode, 'server')
  assert.equal(json.auth, true)
  assert.equal(json.authed, false)
})

test('maps are refused before sign-in', async () => {
  const { status } = await req('GET', '/api/maps')
  assert.equal(status, 401)
})

test('a wrong password is refused, the right one sets a cookie', async () => {
  const wrong = await req('POST', '/api/session', { password: 'nope' })
  assert.equal(wrong.status, 401)
  const right = await req('POST', '/api/session', { password: 'correct horse' })
  assert.equal(right.status, 200)
  const set = right.headers.get('set-cookie')
  assert.match(set, /omnimap_session=/)
  assert.match(set, /HttpOnly/)
  cookie = set.split(';')[0]
})

test('writes must be JSON and same-origin', async () => {
  const form = await req('PUT', '/api/maps/abcdef123456', undefined, { 'Content-Type': 'text/plain' })
  assert.equal(form.status, 415)
  const cross = await req('PUT', '/api/maps/abcdef123456', { doc: doc('abcdef123456'), baseRev: 0 }, { Origin: 'https://evil.example' })
  assert.equal(cross.status, 403)
})

test('create, read, update with revisions, conflict on a stale revision', async () => {
  const id = 'map0000000001'
  const created = await req('PUT', `/api/maps/${id}`, { doc: doc(id), baseRev: 0 })
  assert.equal(created.status, 200)
  assert.equal(created.json.rev, 1)

  const read = await req('GET', `/api/maps/${id}`)
  assert.equal(read.json.rev, 1)
  assert.equal(read.json.doc.title, 'Test map')

  const updated = await req('PUT', `/api/maps/${id}`, { doc: doc(id, 'Renamed'), baseRev: 1 })
  assert.equal(updated.json.rev, 2)

  const stale = await req('PUT', `/api/maps/${id}`, { doc: doc(id, 'Stale'), baseRev: 1 })
  assert.equal(stale.status, 409)
  assert.equal(stale.json.current.rev, 2)

  const forced = await req('PUT', `/api/maps/${id}`, { doc: doc(id, 'Mine'), baseRev: 1, force: true })
  assert.equal(forced.json.rev, 3)

  const list = await req('GET', '/api/maps')
  assert.equal(list.json.maps.length, 1)
  assert.equal(list.json.maps[0].title, 'Mine')
})

test('the id in the body must match the address', async () => {
  const bad = await req('PUT', '/api/maps/map0000000002', { doc: doc('map0000000099'), baseRev: 0 })
  assert.equal(bad.status, 400)
})

test('thumbs accept only the silhouette shape', async () => {
  const id = 'map0000000003'
  const thumb = { v: 1, box: [0, 0, 100, 50], bg: '#ffffff', deco: [], edges: [['M0,0 L10,10', '#cccccc', 2]], nodes: [[0, 0, 40, 20, 8, '#111111', '', '#ffffff', 20, 14, 1]] }
  await req('PUT', `/api/maps/${id}`, { doc: doc(id), baseRev: 0, thumb })
  const got = await req('GET', `/api/maps/${id}/thumb`)
  assert.equal(got.status, 200)
  assert.deepEqual(got.json, thumb)

  const evil = { ...thumb, edges: [['M0,0"/><script>', '#ccc', 2]] }
  const refused = await req('PUT', `/api/maps/${id}/thumb`, { thumb: evil })
  assert.equal(refused.status, 400)
})

test('delete moves to trash and restore brings it back', async () => {
  const id = 'map0000000004'
  await req('PUT', `/api/maps/${id}`, { doc: doc(id, 'Doomed'), baseRev: 0 })
  assert.equal((await req('DELETE', `/api/maps/${id}`)).status, 200)
  assert.equal((await req('GET', `/api/maps/${id}`)).status, 404)
  await fs.access(path.join(dataDir, 'trash', `${id}.json`))
  const restored = await req('POST', `/api/maps/${id}/restore`)
  assert.equal(restored.json.title, 'Doomed')
  assert.equal((await req('GET', `/api/maps/${id}`)).status, 200)
})

test('saving keeps an earlier version', async () => {
  const id = 'map0000000005'
  await req('PUT', `/api/maps/${id}`, { doc: doc(id, 'v1'), baseRev: 0 })
  await req('PUT', `/api/maps/${id}`, { doc: doc(id, 'v2'), baseRev: 1 })
  const { json } = await req('GET', `/api/maps/${id}/history`)
  assert.equal(json.versions.length, 1)
  const old = await req('GET', `/api/maps/${id}/history/${json.versions[0].version}`)
  assert.equal(old.json.doc.title, 'v1')
})

test('bad ids and paths are refused', async () => {
  assert.equal((await req('GET', '/api/maps/..%2F..%2Fetc')).status, 404)
  assert.equal((await req('GET', '/api/maps/UPPER')).status, 404)
})

test('five wrong passwords lock the address out', async () => {
  for (let i = 0; i < 5; i++) await req('POST', '/api/session', { password: 'wrong' })
  const locked = await req('POST', '/api/session', { password: 'correct horse' })
  assert.equal(locked.status, 429)
})
