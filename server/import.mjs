#!/usr/bin/env node
/**
 * Bulk import of map files into the data folder.
 *
 *   node server/import.mjs ~/Documents/maps/*.json
 *   DATA_DIR=/srv/omnimap node server/import.mjs backup/*.json
 *
 * Takes the .json files Mindmap Studio saved, and OmniMap's own exports. The
 * client repairs and migrates each map the first time it opens, so this only
 * checks the shape and gives every map a fresh id when its own is taken.
 * Markdown and OPML import through the library's Import button.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { randomInt } from 'node:crypto'
import { Storage, ID_RE } from './storage.mjs'
import { readConfig } from './server.mjs'

const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyz'
const newId = () => Array.from({ length: 14 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

const files = process.argv.slice(2)
if (!files.length) {
  console.log('Usage: node server/import.mjs <map.json> [more.json ...]')
  process.exit(1)
}

const { dataDir } = readConfig()
const storage = new Storage(dataDir)
await storage.init()

let imported = 0
for (const file of files) {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'))
    // An OmniMap record on disk wraps the doc; an export is the doc itself.
    const doc = raw && raw.doc && raw.rev ? raw.doc : raw
    if (!doc || typeof doc !== 'object' || !doc.nodes || !doc.rootId || !doc.nodes[doc.rootId]) {
      console.warn(`skip  ${file}: not a mind map`)
      continue
    }
    if (typeof doc.id !== 'string' || !ID_RE.test(doc.id) || storage.index.has(doc.id)) doc.id = newId()
    if (typeof doc.title !== 'string' || !doc.title.trim()) doc.title = path.basename(file).replace(/\.(mind\.)?json$/i, '')
    doc.updatedAt = Number(doc.updatedAt) || Date.now()
    await storage.save(doc.id, { doc, baseRev: 0 })
    imported += 1
    console.log(`ok    ${file} -> ${doc.title} (${doc.id})`)
  } catch (error) {
    console.warn(`skip  ${file}: ${error.message}`)
  }
}

console.log(`Imported ${imported} of ${files.length} file(s) into ${dataDir}`)
console.log('A running server picks them up after a restart.')
