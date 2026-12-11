/**
 * Map storage on disk.
 *
 * Plain JSON files so any backup tool works and a map stays readable without
 * OmniMap:
 *
 *   DATA_DIR/maps/<id>.json       { rev, savedAt, doc }
 *   DATA_DIR/thumbs/<id>.json     silhouette for the library card
 *   DATA_DIR/trash/<id>.json      deleted maps, restorable
 *   DATA_DIR/history/<id>/*.json  earlier versions, newest 30 kept
 *
 * Every write goes to a temp file, is flushed, then renamed over the target, so
 * a crash or a full disk never leaves half a map. Writes to one map are queued.
 */

import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export const ID_RE = /^[a-z0-9]{6,40}$/

const SNAPSHOT_EVERY_MS = 10 * 60 * 1000
const SNAPSHOT_KEEP = 30

export class ConflictError extends Error {
  constructor(current) {
    super('The map changed since it was loaded')
    this.current = current
  }
}

export class NotFoundError extends Error {}

export class ValidationError extends Error {}

/** Shape check for an incoming doc. Deep repair happens in the client's sanitizeDoc. */
export function validateDoc(doc, id) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ValidationError('The map is not an object')
  if (doc.id !== id) throw new ValidationError('The map id does not match the address')
  if (!doc.nodes || typeof doc.nodes !== 'object' || Array.isArray(doc.nodes)) throw new ValidationError('The map has no topics')
  if (typeof doc.rootId !== 'string' || !doc.nodes[doc.rootId]) throw new ValidationError('The map has no central topic')
  if (doc.title != null && typeof doc.title !== 'string') throw new ValidationError('The title is not text')
}

/** Accept only the silhouette's plain-number shape, so a stored thumb can never carry markup. */
export function validateThumb(thumb) {
  if (thumb == null) return null
  if (typeof thumb !== 'object' || thumb.v !== 1 || !Array.isArray(thumb.box) || !Array.isArray(thumb.nodes)) return null
  const path = /^[MLCQ0-9.,\- ]*$/
  const colour = /^(#[0-9a-fA-F]{3,8}|none|transparent|)$/
  const okEdge = (e) => Array.isArray(e) && typeof e[0] === 'string' && path.test(e[0]) && colour.test(e[1] ?? '') && Number.isFinite(e[2])
  if (!(thumb.edges ?? []).every(okEdge) || !(thumb.deco ?? []).every(okEdge)) return null
  const okNode = (n) => Array.isArray(n) && n.length === 11 &&
    [0, 1, 2, 3, 4, 8, 9, 10].every((i) => Number.isFinite(n[i])) &&
    [5, 6, 7].every((i) => typeof n[i] === 'string' && colour.test(n[i]))
  if (!thumb.nodes.every(okNode) || !colour.test(thumb.bg ?? '')) return null
  return thumb
}

function summary(id, record) {
  const { doc } = record
  return {
    id,
    title: typeof doc.title === 'string' && doc.title.trim() ? doc.title : 'Untitled map',
    rev: record.rev,
    updatedAt: Number(doc.updatedAt) || record.savedAt,
    createdAt: Number(doc.createdAt) || record.savedAt,
    savedAt: record.savedAt,
    nodeCount: Object.keys(doc.nodes ?? {}).length,
    layout: doc.layout ?? 'mindmap',
    themeId: doc.themeId ?? 'ink',
  }
}

/**
 * Emits 'change' with { type: 'saved' | 'deleted' | 'restored', id, rev, title,
 * by, client } after each write lands, so open editors and the library can
 * follow edits made elsewhere (another tab, another device, Claude over MCP).
 */
export class Storage extends EventEmitter {
  constructor(dir) {
    super()
    this.dir = dir
    this.paths = {
      maps: path.join(dir, 'maps'),
      thumbs: path.join(dir, 'thumbs'),
      trash: path.join(dir, 'trash'),
      history: path.join(dir, 'history'),
    }
    /** id -> summary, so the library list never reads every file. */
    this.index = new Map()
    this.queues = new Map()
    this.lastSnapshot = new Map()
    this.pending = new Set()
  }

  async init() {
    for (const p of Object.values(this.paths)) await fs.mkdir(p, { recursive: true })
    const files = await fs.readdir(this.paths.maps)
    let skipped = 0
    for (const file of files) {
      if (file.endsWith('.tmp')) { await fs.rm(path.join(this.paths.maps, file), { force: true }); continue }
      if (!file.endsWith('.json')) continue
      const id = file.slice(0, -5)
      if (!ID_RE.test(id)) continue
      try {
        const record = JSON.parse(await fs.readFile(path.join(this.paths.maps, file), 'utf8'))
        this.index.set(id, summary(id, record))
      } catch {
        skipped += 1
      }
    }
    return { maps: this.index.size, skipped }
  }

  /** Serialise work per map id. The returned promise carries the task's own result or error. */
  queue(id, task) {
    const prev = this.queues.get(id) ?? Promise.resolve()
    const next = prev.then(task)
    const settled = next.then(() => {}, () => {})
    this.queues.set(id, settled)
    this.pending.add(settled)
    settled.then(() => {
      if (this.queues.get(id) === settled) this.queues.delete(id)
      this.pending.delete(settled)
    })
    return next
  }

  /** Resolve once every queued write has finished — used on shutdown. */
  async drain() {
    while (this.pending.size) await Promise.allSettled([...this.pending])
  }

  file(kind, id) {
    return path.join(this.paths[kind], `${id}.json`)
  }

  async writeAtomic(target, data) {
    const tmp = `${target}.${randomBytes(4).toString('hex')}.tmp`
    const handle = await fs.open(tmp, 'w', 0o600)
    try {
      await handle.writeFile(data)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await fs.rename(tmp, target)
  }

  list() {
    return [...this.index.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async read(id) {
    if (!ID_RE.test(id)) throw new NotFoundError()
    try {
      return JSON.parse(await fs.readFile(this.file('maps', id), 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') throw new NotFoundError()
      throw error
    }
  }

  async readThumb(id) {
    if (!ID_RE.test(id)) throw new NotFoundError()
    try {
      return await fs.readFile(this.file('thumbs', id), 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') throw new NotFoundError()
      throw error
    }
  }

  /**
   * Save a map.
   *
   * @param baseRev  the revision the client last loaded; 0 creates a new map
   * @param force    overwrite whatever is there (the client's "Keep mine")
   */
  save(id, { doc, baseRev, thumb, force = false, by = null, client = null }) {
    validateDoc(doc, id)
    const cleanThumb = validateThumb(thumb)

    return this.queue(id, async () => {
      const target = this.file('maps', id)
      let current = null
      try {
        current = JSON.parse(await fs.readFile(target, 'utf8'))
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }

      const currentRev = current?.rev ?? 0
      if (!force && currentRev !== baseRev) {
        throw new ConflictError(current ? summary(id, current) : { id, rev: 0 })
      }

      if (current) await this.snapshot(id, current)

      const record = { rev: currentRev + 1, savedAt: Date.now(), doc }
      await this.writeAtomic(target, JSON.stringify(record))
      if (cleanThumb) await this.writeAtomic(this.file('thumbs', id), JSON.stringify(cleanThumb))

      const entry = summary(id, record)
      this.index.set(id, entry)
      this.emit('change', { type: 'saved', id, rev: entry.rev, title: entry.title, by, client })
      return entry
    })
  }

  /** Replace only the library picture, e.g. when leaving a map whose last save went without one. */
  saveThumb(id, thumb) {
    if (!ID_RE.test(id) || !this.index.has(id)) throw new NotFoundError()
    const clean = validateThumb(thumb)
    if (!clean) throw new ValidationError('The picture is not in the expected shape')
    return this.queue(id, () => this.writeAtomic(this.file('thumbs', id), JSON.stringify(clean)))
  }

  /** Keep the version being replaced, at most one every ten minutes. */
  async snapshot(id, record) {
    const last = this.lastSnapshot.get(id) ?? 0
    if (Date.now() - last < SNAPSHOT_EVERY_MS) return
    const dir = path.join(this.paths.history, id)
    await fs.mkdir(dir, { recursive: true })
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort()
    const newest = files.at(-1)
    if (newest && Date.now() - Number(newest.split('-')[0]) < SNAPSHOT_EVERY_MS) {
      this.lastSnapshot.set(id, Number(newest.split('-')[0]))
      return
    }
    const name = `${String(record.savedAt).padStart(14, '0')}-r${record.rev}.json`
    await this.writeAtomic(path.join(dir, name), JSON.stringify(record))
    this.lastSnapshot.set(id, Date.now())
    const all = [...files, name].sort()
    for (const old of all.slice(0, Math.max(0, all.length - SNAPSHOT_KEEP))) {
      await fs.rm(path.join(dir, old), { force: true })
    }
  }

  async history(id) {
    if (!ID_RE.test(id)) throw new NotFoundError()
    const dir = path.join(this.paths.history, id)
    let files = []
    try { files = await fs.readdir(dir) } catch { return [] }
    return files
      .filter((f) => /^\d+-r\d+\.json$/.test(f))
      .sort()
      .reverse()
      .map((f) => {
        const [savedAt, rev] = f.slice(0, -5).split('-r')
        return { version: f.slice(0, -5), savedAt: Number(savedAt), rev: Number(rev) }
      })
  }

  async readVersion(id, version) {
    if (!ID_RE.test(id) || !/^\d+-r\d+$/.test(version)) throw new NotFoundError()
    try {
      return JSON.parse(await fs.readFile(path.join(this.paths.history, id, `${version}.json`), 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') throw new NotFoundError()
      throw error
    }
  }

  /** Move a map and its thumb to the trash. */
  remove(id, { by = null, client = null } = {}) {
    if (!ID_RE.test(id)) throw new NotFoundError()
    return this.queue(id, async () => {
      try {
        await fs.rename(this.file('maps', id), this.file('trash', id))
      } catch (error) {
        if (error.code === 'ENOENT') throw new NotFoundError()
        throw error
      }
      await fs.rm(this.file('thumbs', id), { force: true })
      this.index.delete(id)
      this.emit('change', { type: 'deleted', id, by, client })
    })
  }

  restore(id, { by = null, client = null } = {}) {
    if (!ID_RE.test(id)) throw new NotFoundError()
    return this.queue(id, async () => {
      const source = this.file('trash', id)
      let record
      try {
        record = JSON.parse(await fs.readFile(source, 'utf8'))
      } catch (error) {
        if (error.code === 'ENOENT') throw new NotFoundError()
        throw error
      }
      await fs.rename(source, this.file('maps', id))
      const entry = summary(id, record)
      this.index.set(id, entry)
      this.emit('change', { type: 'restored', id, rev: entry.rev, title: entry.title, by, client })
      return entry
    })
  }
}
