/**
 * The outline: the same document as the canvas, as an editable list.
 *
 * It behaves like an outliner: Enter adds the next topic, Tab and Shift+Tab
 * indent and outdent, arrows move between rows, Backspace on an empty row
 * removes it. Only the rows in view are rendered, and each row redraws only
 * when its own topic changes, so a 2,000-topic outline scrolls smoothly.
 */

import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, X, ChevronsDownUp, ChevronsUpDown } from 'lucide-react'
import { getLayout } from '../core/layout.js'
import { useStore } from '../store/useStore.js'

const ROW = 32
const OVERSCAN = 8

const OutlineRow = memo(function OutlineRow({ node, depth, color, selected, top, isRoot, onRowKeyDown }) {
  const store = useStore.getState
  const hasKids = node.childIds.length > 0

  return (
    <div
      className={`outline__row ${selected ? 'outline__row--on' : ''}`}
      style={{ transform: `translateY(${top}px)`, paddingLeft: 8 + depth * 16 }}
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={hasKids ? !node.collapsed : undefined}
      aria-selected={selected}
    >
      {hasKids ? (
        <button
          type="button"
          className={`outline__twist ${node.collapsed ? '' : 'outline__twist--open'}`}
          onClick={() => store().toggleCollapse(node.id)}
          aria-label={node.collapsed ? 'Expand' : 'Collapse'}
          tabIndex={-1}
        >
          <ChevronRight size={14} />
        </button>
      ) : (
        <span className="outline__twist" />
      )}
      <span className="outline__dot" style={{ background: color }} />
      <input
        className={`outline__text ${isRoot ? 'outline__text--root' : ''}`}
        data-id={node.id}
        value={node.text}
        placeholder="Untitled"
        aria-label={`Topic, level ${depth + 1}`}
        onChange={(e) => store().setText(node.id, e.target.value)}
        onFocus={() => {
          const s = store()
          if (s.selection.length !== 1 || s.selection[0] !== node.id) s.select([node.id])
          s.revealNode(node.id)
        }}
        onKeyDown={(e) => onRowKeyDown(e, node.id)}
        spellCheck={false}
      />
      {node.collapsed && hasKids && <span className="outline__count mono">{node.childIds.length}</span>}
    </div>
  )
})

export default function OutlinePanel({ onClose }) {
  const doc = useStore((s) => s.doc)
  const layoutTick = useStore((s) => s.layoutTick)
  const selection = useStore((s) => s.selection)

  const scrollRef = useRef(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(600)
  const focusRef = useRef(null)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => getLayout(doc), [doc, layoutTick])

  const rows = useMemo(() => {
    const out = []
    const visit = (id, depth) => {
      const node = doc.nodes[id]
      if (!node) return
      out.push({ id, depth })
      if (!node.collapsed) for (const c of node.childIds) visit(c, depth + 1)
    }
    visit(doc.rootId, 0)
    return out
  }, [doc])

  const indexOf = useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows])
  const selected = useMemo(() => new Set(selection), [selection])

  useLayoutEffect(() => {
    const el = scrollRef.current
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  /** Focus a row's input once it exists, scrolling it into the window first. */
  const focusRow = useCallback((id) => {
    focusRef.current = id
    const index = indexOf.get(id)
    const el = scrollRef.current
    if (index == null || !el) return
    const y = index * ROW
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + ROW > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW - el.clientHeight
    setScrollTop(el.scrollTop)
  }, [indexOf])

  useEffect(() => {
    const id = focusRef.current
    if (!id) return
    const input = scrollRef.current?.querySelector(`input[data-id="${id}"]`)
    if (input) {
      focusRef.current = null
      input.focus({ preventScroll: true })
      const end = input.value.length
      input.setSelectionRange(end, end)
    }
  })

  // Rows get one stable handler, so a keystroke in one row does not redraw the rest.
  const keyHandler = useRef(null)
  const onRowKeyDown = useCallback((e, id) => keyHandler.current(e, id), [])

  keyHandler.current = (e, id) => {
    e.stopPropagation()
    const s = useStore.getState()
    const at = indexOf.get(id)
    switch (e.key) {
      case 'Enter': {
        e.preventDefault()
        if (e.nativeEvent.isComposing) return
        if (id === s.doc.rootId) s.addChild(id)
        else s.addSibling(id)
        s.stopEdit()
        focusRow(useStore.getState().primary())
        return
      }
      case 'Tab':
        e.preventDefault()
        if (e.shiftKey) s.outdent()
        else s.indent()
        focusRow(id)
        return
      case 'ArrowUp':
        if (e.altKey) { e.preventDefault(); s.reorder(-1); focusRow(id); return }
        if (at > 0) { e.preventDefault(); focusRow(rows[at - 1].id) }
        return
      case 'ArrowDown':
        if (e.altKey) { e.preventDefault(); s.reorder(1); focusRow(id); return }
        if (at < rows.length - 1) { e.preventDefault(); focusRow(rows[at + 1].id) }
        return
      case 'Backspace': {
        const node = s.doc.nodes[id]
        if (node && !node.text && !node.childIds.length && id !== s.doc.rootId) {
          e.preventDefault()
          const prev = rows[at - 1]?.id
          s.select([id])
          s.deleteSelection()
          if (prev) { s.select([prev]); focusRow(prev) }
        }
        return
      }
      case 'Escape':
        e.currentTarget.blur()
        return
      default:
    }
  }

  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN)
  const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN)
  const store = useStore.getState

  return (
    <aside className="panel panel--left" aria-label="Outline">
      <div className="panel__head">
        <h2 className="panel__title">Outline</h2>
        <span className="panel__meta mono">{Object.keys(doc.nodes).length}</span>
        <span className="panel__spacer" />
        <button type="button" className="btn btn--icon btn--ghost" onClick={() => store().collapseAll(true)} aria-label="Collapse all" data-tip="Collapse all">
          <ChevronsDownUp size={15} />
        </button>
        <button type="button" className="btn btn--icon btn--ghost" onClick={() => store().collapseAll(false)} aria-label="Expand all" data-tip="Expand all">
          <ChevronsUpDown size={15} />
        </button>
        <button type="button" className="btn btn--icon btn--ghost" onClick={onClose} aria-label="Close outline">
          <X size={16} />
        </button>
      </div>
      <div
        ref={scrollRef}
        className="outline scroll"
        role="tree"
        aria-label="Topics"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div style={{ height: rows.length * ROW, position: 'relative' }}>
          {rows.slice(first, last).map((row, i) => {
            const node = doc.nodes[row.id]
            return (
              <OutlineRow
                key={row.id}
                node={node}
                depth={row.depth}
                color={layout.items[row.id]?.color ?? '#999'}
                selected={selected.has(row.id)}
                top={(first + i) * ROW}
                isRoot={row.id === doc.rootId}
                onRowKeyDown={onRowKeyDown}
              />
            )
          })}
        </div>
      </div>
      <p className="panel__foot">
        <kbd>Enter</kbd> next <kbd>Tab</kbd> indent <kbd>⇧Tab</kbd> outdent
      </p>
    </aside>
  )
}
