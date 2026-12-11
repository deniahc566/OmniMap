/**
 * The tools Claude sees. Each returns plain text written for a model to act
 * on: ids in brackets, a link the user can open, and a clear next step when
 * something is refused.
 */

import { sanitizeDoc, createDoc, walk } from '../../src/core/model.js'
import { fromMarkdown, toMarkdown, toOpml } from '../../src/io/markdown.js'
import { THEMES } from '../../src/core/themes.js'
import { fold } from '../../src/core/text.js'
import { ConflictError, NotFoundError } from '../storage.mjs'
import { applyOperations, describeCounts, OpError, LIMITS } from './ops.mjs'
import { renderOutline, mapHeader, mapUrl, pathText, layoutName } from './outline.mjs'

export const SERVER_INSTRUCTIONS = `OmniMap holds the user's mind maps on their own server, and the user may have one open in their browser while you work: your edits appear there live, with the changed topics highlighted and an Undo.

How to work well here:
- Start with get_user_context when the user says "this map", "here" or "the selected topic": it tells you which map they have open and what they selected.
- Every topic has an id in brackets, like [k3m9x2b7qd]. Use read_map to get them; never guess ids.
- Make related changes in one edit_map call with several operations. Give new topics a "ref" when later operations in the same call need them.
- To add a whole branch at once, use an "add" operation with nested "children", or "add_outline" with a Markdown list.
- Keep topic text short (a few words); put detail in "note".
- Deleting a topic deletes everything under it. Deleting a map moves it to the trash, and restore_map brings it back.
- After a change, give the user the map link from the tool result.`

const ok = (text) => ({ content: [{ type: 'text', text }] })
const fail = (text) => ({ content: [{ type: 'text', text }], isError: true })

const THEME_IDS = THEMES.map((t) => t.id)
const LAYOUT_ENUM = ['mindmap', 'logic-right', 'org', 'timeline', 'fishbone']

function since(ms) {
  const s = Math.round((Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} days ago`
}

const childSchema = {
  type: 'object',
  properties: {
    text: { type: 'string', description: 'Topic text, a few words.' },
    note: { type: 'string', description: 'Longer detail shown in the topic\'s note.' },
    link: { type: 'string', description: 'A URL (http, https or mailto).' },
    icons: { type: 'array', items: { type: 'string' }, description: 'Emoji tags, such as ["✅"] or ["🔥", "⭐"].' },
    ref: { type: 'string', description: 'A name for this new topic that later operations in the same call can use as an id.' },
    children: { type: 'array', items: { type: 'object' }, description: 'Subtopics, same shape, nested as deep as needed.' },
  },
  required: ['text'],
}

export function createTools({ storage, live }) {
  async function loadDoc(id) {
    try {
      const record = await storage.read(id)
      return { record, doc: sanitizeDoc(record.doc) }
    } catch (error) {
      if (error instanceof NotFoundError) throw new OpError(`No map with map_id "${id}". Use list_maps to find it.`)
      throw error
    }
  }

  const tools = [
    {
      name: 'get_user_context',
      title: 'What the user is looking at',
      description: 'The map the user has open in OmniMap right now, the topics they have selected, and that map as an outline with topic ids. Call this first when the user refers to "this map", "here" or "the selected topic".',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run(_args, ctx) {
        const p = live.latestPresence()
        if (!p) return ok('The user has no map open in OmniMap right now. Use list_maps to see their maps, or ask which one they mean.')
        let loaded
        try {
          loaded = await loadDoc(p.mapId)
        } catch {
          return ok('The map the user had open no longer exists. Use list_maps.')
        }
        const { doc, record } = loaded
        const selected = p.selection.filter((id) => doc.nodes[id])
        const lines = [
          `The user has this map open (active ${since(p.at)}):`,
          mapHeader(doc, { rev: record.rev, baseUrl: ctx.baseUrl }),
          '',
          selected.length
            ? `Selected topic${selected.length === 1 ? '' : 's'}:\n${selected.map((id) => `- ${pathText(doc, id)} [${id}]`).join('\n')}`
            : 'Nothing is selected.',
          '',
          renderOutline(doc, { maxTopics: 300 }),
        ]
        return ok(lines.join('\n'))
      },
    },

    {
      name: 'list_maps',
      title: 'List maps',
      description: 'Every map in the library, newest first, with its map_id. Filter by words in the title (accents are ignored).',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to look for in map titles.' },
          limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run({ query = '', limit = 50 }, ctx) {
        const q = fold(String(query).trim())
        const all = storage.list()
        const maps = (q ? all.filter((m) => fold(m.title).includes(q)) : all).slice(0, limit)
        if (!maps.length) return ok(all.length ? `No map titles match "${query}". There are ${all.length} maps in all.` : 'The library is empty. Use create_map to start one.')
        const lines = maps.map((m) => `- ${m.title} [${m.id}] · ${m.nodeCount} topics · ${layoutName(m.layout)} · edited ${since(m.updatedAt)} · ${mapUrl(ctx.baseUrl, m.id)}`)
        return ok(`${maps.length} of ${all.length} maps:\n${lines.join('\n')}`)
      },
    },

    {
      name: 'read_map',
      title: 'Read a map',
      description: 'A map as an indented outline with each topic\'s id in brackets, notes and links under their topics. Read one branch of a large map with topic_id and depth.',
      inputSchema: {
        type: 'object',
        properties: {
          map_id: { type: 'string' },
          topic_id: { type: 'string', description: 'Start at this topic instead of the central topic.' },
          depth: { type: 'integer', minimum: 0, maximum: 50, description: 'Levels to include below the start. Default: all.' },
          max_topics: { type: 'integer', minimum: 10, maximum: 2000, default: 500 },
        },
        required: ['map_id'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run({ map_id, topic_id, depth, max_topics = 500 }, ctx) {
        const { doc, record } = await loadDoc(map_id)
        if (topic_id && !doc.nodes[topic_id]) return fail(`No topic [${topic_id}] in this map. Call read_map without topic_id to see the ids.`)
        return ok(`${mapHeader(doc, { rev: record.rev, baseUrl: ctx.baseUrl })}\n\n${renderOutline(doc, { fromId: topic_id || doc.rootId, depth: depth ?? Infinity, maxTopics: max_topics })}`)
      },
    },

    {
      name: 'search_topics',
      title: 'Search topics',
      description: 'Find topics whose text or note contains the words, in one map or across all maps. Accents are ignored, so "tieng viet" finds "Tiếng Việt".',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          map_id: { type: 'string', description: 'Search only this map.' },
          limit: { type: 'integer', minimum: 1, maximum: 200, default: 40 },
        },
        required: ['query'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run({ query, map_id, limit = 40 }) {
        const q = fold(String(query).trim())
        if (!q) return fail('query is empty')
        const ids = map_id ? [map_id] : storage.list().map((m) => m.id)
        const hits = []
        for (const id of ids) {
          if (hits.length >= limit) break
          let doc
          try { doc = (await loadDoc(id)).doc } catch (error) { if (map_id) throw error; continue }
          walk(doc, doc.rootId, (node) => {
            if (hits.length >= limit) return false
            if (fold(node.text).includes(q) || fold(node.note).includes(q)) {
              hits.push(`- ${doc.title} [map ${doc.id}] › ${pathText(doc, node.id)} [${node.id}]`)
            }
          })
        }
        return ok(hits.length ? `${hits.length} match${hits.length === 1 ? '' : 'es'}:\n${hits.join('\n')}` : `No topics match "${query}".`)
      },
    },

    {
      name: 'create_map',
      title: 'Create a map',
      description: 'Start a new map. Give an outline in Markdown ("- " bullets, indented two spaces per level) to fill it in one go; the title becomes the central topic.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'The map\'s title and central topic.' },
          outline: { type: 'string', description: 'Optional Markdown list of the branches, e.g. "- Research\\n  - Interviews\\n- Design".' },
          layout: { type: 'string', enum: LAYOUT_ENUM, default: 'mindmap' },
          theme: { type: 'string', enum: THEME_IDS, default: 'ink' },
        },
        required: ['title'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      async run({ title, outline, layout = 'mindmap', theme = 'ink' }, ctx) {
        const name = String(title).trim().slice(0, 200) || 'Untitled map'
        let doc = outline ? fromMarkdown(String(outline), name) : createDoc({ title: name, rootText: name })
        if (!LAYOUT_ENUM.includes(layout)) return fail(`layout must be one of ${LAYOUT_ENUM.join(', ')}`)
        if (!THEME_IDS.includes(theme)) return fail(`theme must be one of ${THEME_IDS.join(', ')}`)
        doc = sanitizeDoc({ ...doc, title: name, layout, themeId: theme, updatedAt: Date.now(), createdAt: Date.now() })
        if (Object.keys(doc.nodes).length > LIMITS.topics) return fail(`A map holds at most ${LIMITS.topics} topics.`)
        const entry = await storage.save(doc.id, { doc, baseRev: 0, by: ctx.agent })
        return ok(`Created.\n${mapHeader(doc, { rev: entry.rev, baseUrl: ctx.baseUrl })}\n\n${renderOutline(doc, { maxTopics: 300 })}`)
      },
    },

    {
      name: 'edit_map',
      title: 'Edit a map',
      description: [
        'Change a map with a list of operations, applied in order, all or nothing, on the latest saved version. The user sees the change live.',
        'Operations (topic and parent take a topic id from read_map, or a ref given to a topic added earlier in the same call):',
        '- {"op":"add","parent":ID,"text":"…","note?":"…","link?":"…","icons?":["✅"],"index?":0,"ref?":"r1","children?":[{"text":"…","children":[…]}]}',
        '- {"op":"add_outline","parent":ID,"markdown":"- A\\n  - A1\\n- B"}',
        '- {"op":"update","topic":ID,"text?":"…","note?":"…","link?":"…","icons?":[…],"collapsed?":true,"show_note?":true}',
        '- {"op":"style","topic":ID,"color?":"#1a4be0" (recolours the whole branch),"fill?":"#…"|"none","text_color?":"#…","shape?":"round|rect|pill|ellipse|diamond|underline|none","bold?":true,"italic?":true,"font_size?":16,"reset?":true}',
        '- {"op":"move","topic":ID,"parent":ID,"index?":0}',
        '- {"op":"delete","topic":ID} (removes the topic and everything under it)',
        '- {"op":"set_map","title?":"…","layout?":"mindmap|logic-right|org|timeline|fishbone","theme?":"ink|blueprint|clay|forest|midnight|paper","show_all_notes?":true}',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          map_id: { type: 'string' },
          operations: {
            type: 'array',
            minItems: 1,
            maxItems: LIMITS.ops,
            items: {
              type: 'object',
              properties: {
                op: { type: 'string', enum: ['add', 'add_outline', 'update', 'style', 'move', 'delete', 'set_map'] },
                topic: { type: 'string' },
                parent: { type: 'string' },
                index: { type: 'integer', minimum: 0 },
                ref: { type: 'string' },
                text: { type: 'string' },
                note: { type: 'string' },
                link: { type: 'string' },
                icons: { type: 'array', items: { type: 'string' } },
                children: { type: 'array', items: childSchema },
                markdown: { type: 'string' },
                collapsed: { type: 'boolean' },
                show_note: { type: 'boolean' },
                color: { type: ['string', 'null'] },
                fill: { type: ['string', 'null'] },
                text_color: { type: ['string', 'null'] },
                shape: { type: 'string' },
                bold: { type: 'boolean' },
                italic: { type: 'boolean' },
                underline: { type: 'boolean' },
                font_size: { type: 'number' },
                reset: { type: 'boolean' },
                title: { type: 'string' },
                layout: { type: 'string' },
                theme: { type: 'string' },
                show_all_notes: { type: 'boolean' },
              },
              required: ['op'],
            },
          },
        },
        required: ['map_id', 'operations'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      async run({ map_id, operations }, ctx) {
        // Operations are relative to topics, not to a version, so a save that
        // raced another one is simply re-applied on top of the newer version.
        for (let attempt = 0; attempt < 4; attempt++) {
          const { doc, record } = await loadDoc(map_id)
          const result = applyOperations(doc, operations)
          const next = sanitizeDoc({ ...result.doc, updatedAt: Date.now() })
          try {
            const entry = await storage.save(map_id, { doc: next, baseRev: record.rev, by: ctx.agent })
            const lines = [`Done: ${describeCounts(result.counts)} in “${next.title}” (rev ${entry.rev}).`]
            const refs = Object.entries(result.refs)
            if (refs.length) lines.push(`New topic ids: ${refs.map(([ref, id]) => `${ref} → [${id}]`).join(', ')}`)
            lines.push(`Open: ${mapUrl(ctx.baseUrl, map_id)}`)
            const changed = result.touched.slice(0, 40)
            if (changed.length) lines.push('', 'Changed topics:', ...changed.map((id) => `- ${pathText(next, id)} [${id}]`))
            return ok(lines.join('\n'))
          } catch (error) {
            if (!(error instanceof ConflictError)) throw error
          }
        }
        return fail('The map kept changing while saving. Read it again and retry.')
      },
    },

    {
      name: 'export_map',
      title: 'Export a map as text',
      description: 'A map as Markdown (headings and bullets), OPML or OmniMap JSON, for pasting elsewhere.',
      inputSchema: {
        type: 'object',
        properties: {
          map_id: { type: 'string' },
          format: { type: 'string', enum: ['markdown', 'opml', 'json'], default: 'markdown' },
        },
        required: ['map_id'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run({ map_id, format = 'markdown' }) {
        const { doc } = await loadDoc(map_id)
        if (format === 'opml') return ok(toOpml(doc))
        if (format === 'json') return ok(JSON.stringify(doc, null, 2))
        return ok(toMarkdown(doc).replace(/<!--[\s\S]*?-->\n*/g, ''))
      },
    },

    {
      name: 'delete_map',
      title: 'Move a map to the trash',
      description: 'Move a map to the trash. It can be brought back with restore_map. Confirm with the user before calling this.',
      inputSchema: { type: 'object', properties: { map_id: { type: 'string' } }, required: ['map_id'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      async run({ map_id }, ctx) {
        const title = storage.index.get(map_id)?.title
        try {
          await storage.remove(map_id, { by: ctx.agent })
        } catch (error) {
          if (error instanceof NotFoundError) return fail(`No map with map_id "${map_id}".`)
          throw error
        }
        return ok(`Moved “${title ?? map_id}” to the trash. restore_map with map_id ${map_id} brings it back.`)
      },
    },

    {
      name: 'restore_map',
      title: 'Restore a map from the trash',
      description: 'Bring back a map that was moved to the trash.',
      inputSchema: { type: 'object', properties: { map_id: { type: 'string' } }, required: ['map_id'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      async run({ map_id }, ctx) {
        try {
          const entry = await storage.restore(map_id, { by: ctx.agent })
          return ok(`Restored “${entry.title}”. ${mapUrl(ctx.baseUrl, map_id)}`)
        } catch (error) {
          if (error instanceof NotFoundError) return fail(`No map with map_id "${map_id}" in the trash.`)
          throw error
        }
      },
    },
  ]

  return tools
}

/** Run a tool by name, turning refusals into tool errors Claude can read. */
export async function callTool(tools, name, args, ctx) {
  const tool = tools.find((t) => t.name === name)
  if (!tool) return fail(`Unknown tool "${name}".`)
  try {
    return await tool.run(args && typeof args === 'object' ? args : {}, ctx)
  } catch (error) {
    if (error instanceof OpError) return fail(error.message)
    console.error(`MCP tool ${name} failed`, error)
    return fail(`${name} failed: ${error.message}`)
  }
}
