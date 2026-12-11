/**
 * Model Context Protocol over Streamable HTTP, the transport Claude uses for
 * remote connectors. Stateless: every POST carries one JSON-RPC message (or a
 * batch) and gets a JSON answer, so no sessions or SSE streams are needed.
 *
 * Spec: https://modelcontextprotocol.io/specification/2025-06-18
 */

import { callTool } from './tools.mjs'

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result })

export function createMcp({ tools, version, instructions }) {
  const listing = tools.map(({ name, title, description, inputSchema, annotations }) => ({
    name,
    title,
    description,
    inputSchema,
    annotations: { title, ...annotations },
  }))

  /** One JSON-RPC message in, one response out (null for a notification). */
  async function handle(message, ctx) {
    if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
      return rpcError(message?.id, -32600, 'Invalid JSON-RPC message')
    }
    const { id, method, params } = message
    // A response or notification from the client needs no answer.
    if (method === undefined || id === undefined || id === null) return null

    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion
        return rpcResult(id, {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'omnimap', title: 'OmniMap', version },
          instructions,
        })
      }
      case 'ping':
        return rpcResult(id, {})
      case 'tools/list':
        return rpcResult(id, { tools: listing })
      case 'tools/call': {
        if (!params || typeof params.name !== 'string') return rpcError(id, -32602, 'tools/call needs a tool name')
        return rpcResult(id, await callTool(tools, params.name, params.arguments, ctx))
      }
      case 'resources/list':
        return rpcResult(id, { resources: [] })
      case 'prompts/list':
        return rpcResult(id, { prompts: [] })
      default:
        return rpcError(id, -32601, `Method not found: ${method}`)
    }
  }

  /**
   * @returns {Promise<{status:number, body?:object|object[]}>}
   */
  async function handleBody(body, ctx) {
    if (Array.isArray(body)) {
      if (!body.length) return { status: 400, body: rpcError(null, -32600, 'Empty batch') }
      const out = (await Promise.all(body.map((m) => handle(m, ctx)))).filter(Boolean)
      return out.length ? { status: 200, body: out } : { status: 202 }
    }
    const out = await handle(body, ctx)
    return out ? { status: 200, body: out } : { status: 202 }
  }

  return { handle, handleBody }
}
