import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createApp, readConfig } from '../server/server.mjs'

const PASSWORD = 'correct horse'
const TOKEN = 'test-mcp-token-0123456789abcdef'

let server
let app
let base
let dataDir

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omnimap-mcp-'))
  app = await createApp({ ...readConfig({}), dataDir, distDir: path.join(dataDir, 'none'), password: PASSWORD, mcpToken: TOKEN })
  server = http.createServer(app.handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  app.close()
  server.closeAllConnections?.()
  server.close()
  await fs.rm(dataDir, { recursive: true, force: true })
})

async function connect(token = TOKEN) {
  const client = new Client({ name: 'omnimap-test', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  })
  await client.connect(transport)
  return client
}

const textOf = (result) => result.content.map((c) => c.text).join('\n')
const idAfter = (text, label) => text.match(new RegExp(`${label}[^\\[]*\\[([a-z0-9]+)\\]`))?.[1]

test('the official SDK client connects and sees the tools', async () => {
  const client = await connect()
  assert.equal(client.getServerVersion().name, 'omnimap')
  assert.match(client.getInstructions(), /get_user_context/)
  const { tools } = await client.listTools()
  const names = tools.map((t) => t.name).sort()
  assert.deepEqual(names, ['create_map', 'delete_map', 'edit_map', 'export_map', 'get_user_context', 'list_maps', 'read_map', 'restore_map', 'search_topics'])
  assert.equal(tools.find((t) => t.name === 'read_map').annotations.readOnlyHint, true)
  await client.close()
})

test('a request without a token is refused with a pointer to OAuth metadata', async () => {
  const res = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(res.status, 401)
  assert.match(res.headers.get('www-authenticate'), /resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp"/)
  const bad = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nope' }, body: '{}' })
  assert.equal(bad.status, 401)
  assert.match(bad.headers.get('www-authenticate'), /invalid_token/)
})

test('create, read, edit with refs and nested children, search across accents', async () => {
  const client = await connect()
  const created = textOf(await client.callTool({ name: 'create_map', arguments: { title: 'Kế hoạch ra mắt', outline: '- Nghiên cứu\n  - Phỏng vấn\n- Thiết kế', layout: 'logic-right' } }))
  const mapId = created.match(/map_id: ([a-z0-9]+)/)[1]
  assert.match(created, /logic chart/)
  const research = idAfter(created, 'Nghiên cứu')
  const root = idAfter(created, 'Kế hoạch ra mắt')
  assert.ok(research && root)

  const edited = await client.callTool({
    name: 'edit_map',
    arguments: {
      map_id: mapId,
      operations: [
        { op: 'add', parent: root, text: 'Xây dựng', ref: 'build', children: [{ text: 'API' }, { text: 'Giao diện', note: 'Dùng React' }] },
        { op: 'add', parent: 'build', text: 'Kiểm thử', icons: ['✅'] },
        { op: 'style', topic: 'build', color: '#d9480f' },
        { op: 'update', topic: research, note: 'Phỏng vấn 12 khách' },
        { op: 'set_map', theme: 'Midnight' },
      ],
    },
  })
  assert.ok(!edited.isError, textOf(edited))
  assert.match(textOf(edited), /added 4 topics/)
  assert.match(textOf(edited), /build → \[[a-z0-9]+\]/)

  const read = textOf(await client.callTool({ name: 'read_map', arguments: { map_id: mapId } }))
  assert.match(read, /Theme: Midnight/)
  assert.match(read, /- Xây dựng \[[a-z0-9]+\] \(colour #d9480f\)/)
  assert.match(read, /✅ Kiểm thử/)
  assert.match(read, /> Dùng React/)

  const found = textOf(await client.callTool({ name: 'search_topics', arguments: { query: 'giao dien' } }))
  assert.match(found, /Kế hoạch ra mắt › Xây dựng › Giao diện/)

  const md = textOf(await client.callTool({ name: 'export_map', arguments: { map_id: mapId, format: 'markdown' } }))
  assert.match(md, /^# Kế hoạch ra mắt/m)
  await client.close()
})

test('a bad operation changes nothing and says which one failed', async () => {
  const client = await connect()
  const created = textOf(await client.callTool({ name: 'create_map', arguments: { title: 'Atomic' } }))
  const mapId = created.match(/map_id: ([a-z0-9]+)/)[1]
  const root = idAfter(created, 'Atomic')
  const result = await client.callTool({
    name: 'edit_map',
    arguments: { map_id: mapId, operations: [{ op: 'add', parent: root, text: 'Kept?' }, { op: 'move', topic: 'nope', parent: root }] },
  })
  assert.equal(result.isError, true)
  assert.match(textOf(result), /Operation 2 \(move\): no topic "nope"/)
  const read = textOf(await client.callTool({ name: 'read_map', arguments: { map_id: mapId } }))
  assert.doesNotMatch(read, /Kept\?/)
  const rootDelete = await client.callTool({ name: 'edit_map', arguments: { map_id: mapId, operations: [{ op: 'delete', topic: root }] } })
  assert.equal(rootDelete.isError, true)
  await client.close()
})

test('Claude\'s saves are announced with who made them, and presence reaches get_user_context', async () => {
  const events = []
  app.storage.on('change', (e) => events.push(e))
  const client = await connect()
  const created = textOf(await client.callTool({ name: 'create_map', arguments: { title: 'Shared', outline: '- One\n- Two' } }))
  const mapId = created.match(/map_id: ([a-z0-9]+)/)[1]
  const two = idAfter(created, 'Two')
  assert.equal(events.at(-1).by, 'Claude')
  assert.equal(events.at(-1).id, mapId)

  app.live.setPresence('tab-123456789', { mapId, selection: [two] })
  const ctx = textOf(await client.callTool({ name: 'get_user_context', arguments: {} }))
  assert.match(ctx, /The user has this map open/)
  assert.match(ctx, new RegExp(`Selected topic:\\n- Shared › Two \\[${two}\\]`))
  await client.close()
})

test('delete moves to the trash and restore brings it back', async () => {
  const client = await connect()
  const created = textOf(await client.callTool({ name: 'create_map', arguments: { title: 'Doomed' } }))
  const mapId = created.match(/map_id: ([a-z0-9]+)/)[1]
  assert.match(textOf(await client.callTool({ name: 'delete_map', arguments: { map_id: mapId } })), /trash/)
  assert.equal((await client.callTool({ name: 'read_map', arguments: { map_id: mapId } })).isError, true)
  assert.match(textOf(await client.callTool({ name: 'restore_map', arguments: { map_id: mapId } })), /Restored “Doomed”/)
  await client.close()
})

test('OAuth: register, approve with the password, exchange with PKCE, refresh, use the token', async () => {
  const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json()
  assert.equal(meta.resource, `${base}/mcp`)
  const as = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()
  assert.deepEqual(as.code_challenge_methods_supported, ['S256'])

  const redirect = 'https://claude.ai/api/mcp/auth_callback'
  const reg = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect] }) })
  assert.equal(reg.status, 201)
  const { client_id } = await reg.json()

  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const params = { response_type: 'code', client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz' }

  const page = await fetch(`${base}/oauth/authorize?${new URLSearchParams(params)}`)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /Allow Claude to use OmniMap\?/)
  assert.match(page.headers.get('content-security-policy'), /form-action 'self' https:\/\/claude\.ai/)

  const wrong = await fetch(`${base}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...params, decision: 'allow', password: 'nope' }) })
  assert.equal(wrong.status, 401)

  const approve = await fetch(`${base}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...params, decision: 'allow', password: PASSWORD }) })
  assert.equal(approve.status, 302)
  const back = new URL(approve.headers.get('location'))
  assert.equal(back.origin + back.pathname, redirect)
  assert.equal(back.searchParams.get('state'), 'xyz')
  const code = back.searchParams.get('code')

  const badPkce = await fetch(as.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: 'x'.repeat(43), client_id, redirect_uri: redirect }) })
  assert.equal(badPkce.status, 400)

  // The code was single-use, so a fresh one is needed after the failed attempt.
  const again = await fetch(`${base}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...params, decision: 'allow', password: PASSWORD }) })
  const code2 = new URL(again.headers.get('location')).searchParams.get('code')
  const tokens = await (await fetch(as.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: code2, code_verifier: verifier, client_id, redirect_uri: redirect }) })).json()
  assert.equal(tokens.token_type, 'Bearer')
  assert.ok(tokens.access_token && tokens.refresh_token)

  const client = await connect(tokens.access_token)
  assert.ok((await client.listTools()).tools.length > 5)
  await client.close()

  const refreshed = await (await fetch(as.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id }) })).json()
  assert.ok(refreshed.access_token)

  const denied = await fetch(`${base}/oauth/authorize`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...params, decision: 'deny' }) })
  assert.equal(new URL(denied.headers.get('location')).searchParams.get('error'), 'access_denied')
})

test('registration refuses redirects that are not https or loopback', async () => {
  const res = await fetch(`${base}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) })
  assert.equal(res.status, 400)
})

test('the stdio bridge carries a stdio client to the server', async () => {
  const client = new Client({ name: 'omnimap-stdio-test', version: '1.0.0' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(import.meta.dirname, '..', 'server', 'mcp-stdio.mjs')],
    env: { ...process.env, OMNIMAP_URL: base, OMNIMAP_MCP_TOKEN: TOKEN },
    stderr: 'ignore',
  })
  await client.connect(transport)
  const created = textOf(await client.callTool({ name: 'create_map', arguments: { title: 'Via stdio', outline: '- One' } }))
  assert.match(created, /Created\./)
  const list = textOf(await client.callTool({ name: 'list_maps', arguments: { query: 'stdio' } }))
  assert.match(list, /Via stdio/)
  await client.close()
})
