/**
 * Export and import commands, in one place for menus, the command palette
 * and shortcuts. The heavy modules load on first use.
 */

import { useStore } from '../store/useStore.js'
import { downloadBlob, safeFilename, pickTextFiles } from './files.js'
import { toMarkdown, toOpml, importByFilename } from './markdown.js'

const notify = (...args) => useStore.getState().notify(...args)

export async function exportAs(kind, doc = useStore.getState().doc) {
  try {
    switch (kind) {
      case 'png': {
        const { exportPng } = await import('./exportImage.jsx')
        await exportPng(doc)
        break
      }
      case 'svg': {
        const { exportSvg } = await import('./exportImage.jsx')
        await exportSvg(doc)
        break
      }
      case 'markdown':
        downloadBlob(new Blob([toMarkdown(doc)], { type: 'text/markdown;charset=utf-8' }), safeFilename(doc.title, 'md'))
        break
      case 'opml':
        downloadBlob(new Blob([toOpml(doc)], { type: 'text/xml;charset=utf-8' }), safeFilename(doc.title, 'opml'))
        break
      case 'json':
        downloadBlob(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), safeFilename(doc.title, 'json'))
        break
      default:
        return
    }
    notify(`Exported ${kind === 'markdown' ? 'Markdown' : kind.toUpperCase()}`)
  } catch (error) {
    console.error('Export failed', error)
    notify(error?.message || 'Export failed', 'error')
  }
}

/** Parse picked or dropped files into docs. Bad files are reported, not thrown. */
export async function readMapFiles(files) {
  const docs = []
  const failed = []
  for (const file of files) {
    try {
      const text = typeof file.text === 'function' ? await file.text() : file.text
      docs.push(importByFilename(file.name, text))
    } catch (error) {
      failed.push(`${file.name}: ${error?.message || 'not a map'}`)
    }
  }
  return { docs, failed }
}

export async function pickMapFiles() {
  return pickTextFiles('.json,.md,.markdown,.txt,.opml,.xml')
}
