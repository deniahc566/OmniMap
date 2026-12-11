/**
 * Editor shortcuts and the clipboard.
 *
 * The inline editor and panel fields stop their own keys, so anything that
 * arrives here is a canvas command. Copy, cut and paste use the real clipboard
 * events: a copied branch goes out as a Markdown outline (for other apps) and
 * as OmniMap data (for another map or tab), and pasted plain text becomes
 * topics.
 */

import { useEffect } from 'react'
import { useStore, CLIP_MIME } from '../store/useStore.js'
import { editorCommands } from '../app/commands.js'

function isTyping(el) {
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

const isPrintable = (e) => e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey

function run(id) {
  editorCommands().find((c) => c.id === id)?.run?.()
}

/** A branch as an indented Markdown list, the way other outliners paste it. */
function clipAsText(clip) {
  const lines = []
  const visit = (id, depth) => {
    const node = clip.nodes[id]
    if (!node) return
    const icons = node.icons?.length ? `${node.icons.join('')} ` : ''
    const text = (node.text || 'Untitled').replace(/\n/g, ' ')
    lines.push(`${'  '.repeat(depth)}- ${icons}${node.link ? `[${text}](${node.link})` : text}`)
    for (const child of node.childIds ?? []) visit(child, depth + 1)
  }
  visit(clip.rootId, 0)
  return lines.join('\n')
}

export function useEditorKeyboard() {
  useEffect(() => {
    const onKeyDown = (e) => {
      const store = useStore.getState()
      if (store.editing || store.ui.dialog) return
      if (isTyping(e.target)) return
      if (e.target.closest?.('[role="menu"], [role="dialog"], .ctxbar')) return

      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const has = store.selection.length > 0

      if (mod && !e.altKey) {
        const map = {
          z: e.shiftKey ? 'redo' : 'undo', y: 'redo', a: 'all', d: 'duplicate', b: 'bold', i: 'italic',
          f: 'search', k: 'palette', s: 'save', o: 'library', e: 'png', p: 'pdf', 0: 'fit', '=': 'zoomin', '+': 'zoomin', '-': 'zoomout',
        }
        const id = map[key]
        if (id) {
          e.preventDefault()
          run(id)
        }
        return
      }

      if (e.altKey) {
        const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'indent', ArrowLeft: 'outdent' }
        if (map[e.key]) {
          e.preventDefault()
          run(map[e.key])
        }
        return
      }

      switch (e.key) {
        case 'Tab': e.preventDefault(); store.addChild(); return
        case 'Enter': e.preventDefault(); if (has) store.addSibling(); return
        case 'F2': e.preventDefault(); store.startEdit(); return
        case 'Delete':
        case 'Backspace': e.preventDefault(); store.deleteSelection(); return
        case '/': e.preventDefault(); store.toggleCollapse(); return
        case '?': e.preventDefault(); run('shortcuts'); return
        case 'Escape':
          e.preventDefault()
          if (store.ui.popover) store.setUi({ popover: null })
          else if (store.ui.searchOpen) store.setUi({ searchOpen: false, query: '' })
          else store.clearSelection()
          return
        case 'ArrowUp': e.preventDefault(); store.navigate('up'); return
        case 'ArrowDown': e.preventDefault(); store.navigate('down'); return
        case 'ArrowLeft': e.preventDefault(); store.navigate('left'); return
        case 'ArrowRight': e.preventDefault(); store.navigate('right'); return
        case ' ': return // held to pan; the canvas handles it
        default:
          // Typing on a selected topic starts an edit seeded with that key.
          if (isPrintable(e) && has) {
            e.preventDefault()
            store.startEdit(store.primary(), e.key)
          }
      }
    }

    const canUseClipboard = (e) => {
      const store = useStore.getState()
      return !store.editing && !store.ui.dialog && !isTyping(e.target) && !isTyping(document.activeElement)
    }

    const onCopy = (e) => {
      if (!canUseClipboard(e)) return
      const clip = useStore.getState().copy()
      if (!clip || !e.clipboardData) return
      e.preventDefault()
      e.clipboardData.setData('text/plain', clipAsText(clip))
      e.clipboardData.setData(CLIP_MIME, JSON.stringify(clip))
    }

    const onCut = (e) => {
      if (!canUseClipboard(e)) return
      const clip = useStore.getState().cut()
      if (!clip || !e.clipboardData) return
      e.preventDefault()
      e.clipboardData.setData('text/plain', clipAsText(clip))
      e.clipboardData.setData(CLIP_MIME, JSON.stringify(clip))
    }

    const onPaste = (e) => {
      if (!canUseClipboard(e)) return
      const store = useStore.getState()
      const data = e.clipboardData
      e.preventDefault()
      const own = data?.getData(CLIP_MIME)
      if (own) {
        try {
          return store.paste(JSON.parse(own))
        } catch { /* fall through to text */ }
      }
      const text = data?.getData('text/plain')
      if (text) return store.pasteText(text)
      if (store.clipboard) store.paste()
    }

    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('copy', onCopy)
    document.addEventListener('cut', onCut)
    document.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('cut', onCut)
      document.removeEventListener('paste', onPaste)
    }
  }, [])
}
