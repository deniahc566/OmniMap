/** The floating dock: add things, and pick the map's layout and theme. */

import React from 'react'
import { Plus, StickyNote, ChevronUp, MessageSquareText } from 'lucide-react'
import { useStore } from '../store/useStore.js'
import { LAYOUTS } from '../core/layout.js'
import { THEMES, getTheme } from '../core/themes.js'
import { Popover, MenuItem, MenuHead } from './ui/Popover.jsx'
import { LayoutGlyph, ThemeSwatch } from './Previews.jsx'

export default function Dock() {
  const layoutId = useStore((s) => s.doc.layout)
  const themeId = useStore((s) => s.doc.themeId)
  const showAllNotes = useStore((s) => s.doc.showAllNotes)
  const interacting = useStore((s) => s.interacting)
  const store = useStore.getState

  const layout = LAYOUTS.find((l) => l.id === layoutId) ?? LAYOUTS[0]
  const theme = getTheme(themeId)

  const addNote = () => {
    const s = store()
    s.addCanvasNote((s.viewport.w / 2 - s.view.tx) / s.view.k, (s.viewport.h / 2 - s.view.ty) / s.view.k)
  }

  return (
    <div className={`dock ${interacting ? 'dock--quiet' : ''}`} role="toolbar" aria-label="Map tools">
      <button type="button" className="btn btn--ghost dock__btn" onClick={() => store().addChild()} data-tip="Add subtopic · Tab" data-tip-pos="top">
        <Plus size={17} />
        <span className="dock__label">Topic</span>
      </button>
      <button type="button" className="btn btn--ghost dock__btn" onClick={addNote} data-tip="Sticky note · double-click canvas" data-tip-pos="top">
        <StickyNote size={16} />
        <span className="dock__label">Note</span>
      </button>
      <span className="dock__sep" />
      <Popover
        placement="top"
        align="center"
        width={220}
        label="Layout"
        trigger={({ toggle, props }) => (
          <button type="button" className="btn btn--ghost dock__btn" onClick={toggle} aria-label={`Layout: ${layout.name}`} {...props}>
            <LayoutGlyph layout={layout.id} size={15} />
            <span className="dock__label">{layout.name}</span>
            <ChevronUp size={14} className="dock__chev" />
          </button>
        )}
      >
        <MenuHead>Layout</MenuHead>
        {LAYOUTS.map((l) => (
          <MenuItem key={l.id} icon={<LayoutGlyph layout={l.id} />} label={l.name} checked={l.id === layoutId} onClick={() => store().setLayout(l.id)} />
        ))}
      </Popover>
      <Popover
        placement="top"
        align="center"
        width={220}
        label="Theme"
        trigger={({ toggle, props }) => (
          <button type="button" className="btn btn--ghost dock__btn" onClick={toggle} aria-label={`Theme: ${theme.name}`} {...props}>
            <ThemeSwatch theme={theme} size={14} />
            <span className="dock__label">{theme.name}</span>
            <ChevronUp size={14} className="dock__chev" />
          </button>
        )}
      >
        <MenuHead>Theme</MenuHead>
        {THEMES.map((t) => (
          <MenuItem key={t.id} icon={<ThemeSwatch theme={t} />} label={t.name} checked={t.id === theme.id} onClick={() => store().setTheme(t.id)} />
        ))}
      </Popover>
      <span className="dock__sep" />
      <button
        type="button"
        className={`btn btn--icon btn--ghost ${showAllNotes ? 'btn--on' : ''}`}
        onClick={() => store().setShowAllNotes(!showAllNotes)}
        aria-pressed={showAllNotes}
        aria-label="Show notes under topics"
        data-tip={showAllNotes ? 'Hide notes' : 'Show notes'}
        data-tip-pos="top"
      >
        <MessageSquareText size={16} />
      </button>
    </div>
  )
}
