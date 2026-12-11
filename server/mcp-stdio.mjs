#!/usr/bin/env node
/**
 * Stdio bridge to OmniMap's /mcp endpoint, for MCP clients that start a local
 * process (Claude Desktop's config file) and for servers that only your own
 * network can reach (a VPN, Tailscale, a LAN). Needs Node 20+, nothing else.
 *
 *   OMNIMAP_URL=https://maps.example.com OMNIMAP_MCP_TOKEN=... node server/mcp-stdio.mjs
 *
 * Reads one JSON-RPC message per line on stdin, posts it, writes the answer
 * as one line on stdout. Logs go to stderr, so they never corrupt the stream.
 */

import readline from 'node:readline'

const base = (process.env.OMNIMAP_URL || 'http://127.0.0.1:8085').replace(/\/+$/, '')
const token = process.env.OMNIMAP_MCP_TOKEN || ''
const endpoint = `${base}/mcp`

let protocolVersion = null
let queue = Promise.resolve()

const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)

async function forward(message) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (protocolVersion) headers['MCP-Protocol-Version'] = protocolVersion

  let res
  try {
    res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(message) })
  } catch (error) {
    return fail(message, `OmniMap at ${base} could not be reached: ${error.message}`)
  }
  if (res.status === 202) return
  if (res.status === 401) return fail(message, 'OmniMap refused the token. Set OMNIMAP_MCP_TOKEN to the value configured on the server.')

  let body
  try {
    body = await res.json()
  } catch {
    return fail(message, `OmniMap answered ${res.status} without JSON`)
  }
  for (const reply of Array.isArray(body) ? body : [body]) {
    if (reply?.result?.protocolVersion) protocolVersion = reply.result.protocolVersion
    write(reply)
  }
}

function fail(message, text) {
  console.error(`[omnimap] ${text}`)
  const requests = (Array.isArray(message) ? message : [message]).filter((m) => m && m.id !== undefined && m.id !== null && m.method)
  for (const m of requests) write({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: text } })
}

const lines = readline.createInterface({ input: process.stdin })
lines.on('line', (line) => {
  if (!line.trim()) return
  let message
  try {
    message = JSON.parse(line)
  } catch {
    write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }
  // Keep answers in order, as a stdio client expects.
  queue = queue.then(() => forward(message))
})
lines.on('close', () => { queue.then(() => process.exit(0)) })

console.error(`[omnimap] bridging stdio to ${endpoint}`)
