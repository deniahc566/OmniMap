/**
 * In-map search. Rings every match and dims the rest; Enter steps forward,
 * Shift+Enter back, opening collapsed branches on the way. Accents are
 * ignored, so "tieng" finds "Tiếng".
 */

import React, { useEffect, useMemo, useRef } from 'react'
import { Search, ChevronUp, ChevronDown, X } from 'lucide-react'
import { getPath } from '../core/model.js'
import { useStore, searchMatches } from '../store/useStore.js'

export default function SearchBar() {
  const doc = useStore((s) => s.doc)
  const query = useStore((s) => s.ui.query)
  const index = useStore((s) => s.ui.searchIndex)
  const inputRef = useRef(null)

  const hits = useMemo(() => searchMatches(doc, query) ?? [], [doc, query])

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const close = () => useStore.getState().setUi({ searchOpen: false, query: '', searchIndex: 0 })

  const go = (delta) => {
    if (!hits.length) return
    const store = useStore.getState()
    const next = ((store.ui.searchIndex + delta) % hits.length + hits.length) % hits.length
    const id = hits[next]
    // Open any collapsed branch between the root and the hit.
    const path = getPath(store.doc, id).slice(0, -1)
    if (path.some((p) => store.doc.nodes[p].collapsed)) {
      store.commit((d) => {
        const nodes = { ...d.nodes }
        for (const p of path) if (nodes[p].collapsed) nodes[p] = { ...nodes[p], collapsed: false }
        return { ...d, nodes }
      })
    }
    store.setUi({ searchIndex: next })
    store.select([id])
    requestAnimationFrame(() => useStore.getState().centerOn(id))
  }

  const onKeyDown = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? -1 : 1) }
  }

  const position = hits.length
    ? index >= 0 ? `${Math.min(index, hits.length - 1) + 1} of ${hits.length}` : `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}`
    : query.trim() ? 'No matches' : ''

  return (
    <div className="searchbar" role="search">
      <Search size={15} className="searchbar__icon" aria-hidden="true" />
      <input
        ref={inputRef}
        className="searchbar__input field--content"
        value={query}
        placeholder="Find in this map"
        aria-label="Find in this map"
        onChange={(e) => useStore.getState().setUi({ query: e.target.value, searchIndex: -1 })}
        onKeyDown={onKeyDown}
        spellCheck={false}
      />
      <span className="searchbar__count mono" aria-live="polite">{position}</span>
      <button type="button" className="btn btn--icon btn--ghost" onClick={() => go(-1)} disabled={!hits.length} aria-label="Previous match">
        <ChevronUp size={16} />
      </button>
      <button type="button" className="btn btn--icon btn--ghost" onClick={() => go(1)} disabled={!hits.length} aria-label="Next match">
        <ChevronDown size={16} />
      </button>
      <button type="button" className="btn btn--icon btn--ghost" onClick={close} aria-label="Close search">
        <X size={16} />
      </button>
    </div>
  )
}
