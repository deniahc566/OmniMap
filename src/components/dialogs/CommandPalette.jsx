/**
 * Command palette (Ctrl/⌘ K). Type to filter every command, with its
 * shortcut beside it so the palette teaches the keys; topics matching the text
 * are listed too, and Enter jumps to one.
 */

import React, { useMemo, useRef, useState } from 'react'
import { Search, CornerDownLeft, CircleDot } from 'lucide-react'
import { Dialog } from '../ui/Dialog.jsx'
import { editorCommands } from '../../app/commands.js'
import { useStore } from '../../store/useStore.js'
import { fold } from '../../core/text.js'
import { getPath } from '../../core/model.js'

function Keys({ keys }) {
  if (!keys?.length) return null
  return <span className="palette__keys">{keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
}

export default function CommandPalette({ onClose }) {
  const doc = useStore((s) => s.doc)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef(null)

  const items = useMemo(() => {
    const q = fold(query.trim())
    const commands = editorCommands().filter((c) => c.run && (!c.when || c.when()))
    const matched = q
      ? commands.filter((c) => fold(`${c.group} ${c.label}`).includes(q))
      : commands
    const out = matched.slice(0, q ? 40 : 60).map((c) => ({ kind: 'command', id: c.id, label: c.label, group: c.group, keys: c.keys, run: c.run }))
    if (q) {
      const topics = []
      for (const node of Object.values(doc.nodes)) {
        if (fold(node.text).includes(q)) topics.push(node)
        if (topics.length >= 8) break
      }
      for (const node of topics) {
        out.push({
          kind: 'topic',
          id: `topic-${node.id}`,
          label: node.text || 'Untitled',
          group: 'Go to topic',
          run: () => {
            const s = useStore.getState()
            const path = getPath(s.doc, node.id).slice(0, -1)
            if (path.some((p) => s.doc.nodes[p].collapsed)) {
              s.commit((d) => {
                const nodes = { ...d.nodes }
                for (const p of path) if (nodes[p].collapsed) nodes[p] = { ...nodes[p], collapsed: false }
                return { ...d, nodes }
              })
            }
            s.select([node.id])
            requestAnimationFrame(() => useStore.getState().centerOn(node.id))
          },
        })
      }
    }
    return out
  }, [query, doc])

  const runItem = (item) => {
    onClose()
    // Let the dialog close (and focus return) before the command acts.
    requestAnimationFrame(() => item.run())
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, active + 1) : Math.max(0, active - 1)
      setActive(next)
      listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = items[active]
      if (item) runItem(item)
    }
  }

  let lastGroup = null

  return (
    <Dialog title="Commands" onClose={onClose} top hideTitle className="palette">
      <div className="palette__search">
        <Search size={17} aria-hidden="true" />
        <input
          data-autofocus
          className="palette__input"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0) }}
          onKeyDown={onKeyDown}
          placeholder="Type a command or a topic"
          aria-label="Search commands and topics"
          aria-controls="palette-list"
          aria-activedescendant={items[active] ? `pal-${items[active].id}` : undefined}
          role="combobox"
          aria-expanded="true"
          spellCheck={false}
        />
        <kbd>Esc</kbd>
      </div>
      <div className="palette__list scroll" id="palette-list" role="listbox" ref={listRef} aria-label="Results">
        {items.length === 0 && <p className="palette__empty">Nothing matches “{query}”.</p>}
        {items.map((item, index) => {
          const head = item.group !== lastGroup ? item.group : null
          lastGroup = item.group
          return (
            <React.Fragment key={item.id}>
              {head && <div className="palette__group">{head}</div>}
              <div
                id={`pal-${item.id}`}
                data-index={index}
                role="option"
                aria-selected={index === active}
                className={`palette__item ${index === active ? 'palette__item--on' : ''}`}
                onPointerMove={() => setActive(index)}
                onClick={() => runItem(item)}
              >
                {item.kind === 'topic' && <CircleDot size={14} className="palette__topic" aria-hidden="true" />}
                <span className={`palette__label ${item.kind === 'topic' ? 'palette__label--content' : ''}`}>{item.label}</span>
                {index === active && !item.keys?.length && <CornerDownLeft size={14} className="muted" aria-hidden="true" />}
                <Keys keys={item.keys} />
              </div>
            </React.Fragment>
          )
        })}
      </div>
    </Dialog>
  )
}
