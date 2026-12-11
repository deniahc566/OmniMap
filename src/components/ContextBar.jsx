/**
 * The topic toolbar: the actions people reach for most, floating just above
 * the selected topic so they sit where the eye already is. It follows the
 * topic while the view moves, flips below when there is no room above, and
 * steps aside during drags, pans and edits.
 */

import React, { useLayoutEffect, useRef, useState } from 'react'
import { Plus, CornerDownLeft, Palette, Smile, StickyNote, ChevronsDownUp, ChevronsUpDown, Trash2 } from 'lucide-react'
import { getLayout } from '../core/layout.js'
import { useStore } from '../store/useStore.js'
import ColorPicker from './ColorPicker.jsx'
import IconPicker from './IconPicker.jsx'

const BAR_GAP = 12

export default function ContextBar() {
  const doc = useStore((s) => s.doc)
  const layoutTick = useStore((s) => s.layoutTick)
  const view = useStore((s) => s.view)
  const viewport = useStore((s) => s.viewport)
  const selection = useStore((s) => s.selection)
  const editing = useStore((s) => s.editing)
  const interacting = useStore((s) => s.interacting)
  const popover = useStore((s) => s.ui.popover)

  const ref = useRef(null)
  const [size, setSize] = useState({ w: 280, h: 40 })

  useLayoutEffect(() => {
    const el = ref.current
    if (el) setSize((prev) => (prev.w === el.offsetWidth && prev.h === el.offsetHeight ? prev : { w: el.offsetWidth, h: el.offsetHeight }))
  })

  void layoutTick
  const id = selection.length ? selection[selection.length - 1] : null
  const node = id ? doc.nodes[id] : null
  const box = id ? getLayout(doc).boxes[id] : null
  if (!node || !box || editing || interacting) return null

  const { k, tx, ty } = view
  const shapeH = box.item.metrics.noteH > 0 ? box.h - box.item.metrics.noteH - 6 : box.h
  const left = box.x * k + tx
  const top = box.y * k + ty
  const right = left + box.w * k
  const bottom = top + shapeH * k

  // Off screen: nothing to point at.
  if (right < 0 || left > viewport.w || bottom < 0 || top > viewport.h) return null

  const above = top - BAR_GAP - size.h >= 8
  const y = above ? top - BAR_GAP - size.h : bottom + BAR_GAP
  const x = Math.min(Math.max(8, (left + right) / 2 - size.w / 2), Math.max(8, viewport.w - size.w - 8))
  // Pickers open away from the topic when there is room, so it stays in view,
  // and slide sideways rather than past the edge of the canvas.
  const popClass = above && y > 200 ? 'ctxbar__pop ctxbar__pop--up' : 'ctxbar__pop'
  const popW = Math.min(300, viewport.w - 16)
  const popLeft = Math.min(Math.max(8, x + size.w / 2 - popW / 2), viewport.w - popW - 8) - x

  const store = useStore.getState
  const isRoot = id === doc.rootId
  const many = selection.length > 1
  const setPopover = (name) => store().setUi({ popover: popover === name ? null : name })
  const branchColour = node.style?.color ?? null

  const openNote = () => {
    store().setUi({ inspectorOpen: true, inspectorTab: 'node', popover: null })
    requestAnimationFrame(() => document.getElementById('topic-note')?.focus())
  }

  return (
    <div
      ref={ref}
      className={`ctxbar ${above ? '' : 'ctxbar--below'}`}
      style={{ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` }}
      role="toolbar"
      aria-label={many ? `${selection.length} topics` : 'Topic'}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && popover) {
          e.stopPropagation()
          store().setUi({ popover: null })
          e.currentTarget.querySelector('[aria-expanded="true"]')?.focus()
        }
      }}
    >
      {!many && (
        <button type="button" className="btn btn--icon btn--ghost" data-tip="Add subtopic · Tab" aria-label="Add subtopic" onClick={() => store().addChild(id)}>
          <Plus size={17} />
        </button>
      )}
      {!many && !isRoot && (
        <button type="button" className="btn btn--icon btn--ghost" data-tip="Add topic after · Enter" aria-label="Add topic after" onClick={() => store().addSibling(id)}>
          <CornerDownLeft size={16} />
        </button>
      )}
      {!many && <span className="ctxbar__sep" />}
      <button
        type="button"
        className={`btn btn--icon btn--ghost ${popover === 'color' ? 'btn--on' : ''}`}
        data-tip="Colour"
        aria-label="Colour"
        aria-expanded={popover === 'color'}
        onClick={() => setPopover('color')}
      >
        <Palette size={16} />
        {branchColour && <span className="ctxbar__dot" style={{ background: branchColour }} />}
      </button>
      {!many && (
        <button
          type="button"
          className={`btn btn--icon btn--ghost ${popover === 'icon' ? 'btn--on' : ''}`}
          data-tip="Icon"
          aria-label="Icon"
          aria-expanded={popover === 'icon'}
          onClick={() => setPopover('icon')}
        >
          <Smile size={16} />
        </button>
      )}
      {!many && (
        <button type="button" className={`btn btn--icon btn--ghost ${node.note ? 'btn--on' : ''}`} data-tip={node.note ? 'Edit note' : 'Add note'} aria-label={node.note ? 'Edit note' : 'Add note'} onClick={openNote}>
          <StickyNote size={16} />
        </button>
      )}
      {!many && node.childIds.length > 0 && (
        <button
          type="button"
          className="btn btn--icon btn--ghost"
          data-tip={node.collapsed ? 'Expand · /' : 'Collapse · /'}
          aria-label={node.collapsed ? 'Expand branch' : 'Collapse branch'}
          onClick={() => store().toggleCollapse(id)}
        >
          {node.collapsed ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />}
        </button>
      )}
      {!isRoot && (
        <>
          <span className="ctxbar__sep" />
          <button type="button" className="btn btn--icon btn--ghost btn--danger" data-tip="Delete · Del" aria-label="Delete" onClick={() => store().deleteSelection()}>
            <Trash2 size={16} />
          </button>
        </>
      )}

      {popover === 'color' && (
        <div className={popClass} style={{ left: popLeft, width: popW }} role="dialog" aria-label="Colour">
          <p className="ctxbar__pop-title">{isRoot ? 'Central topic colour' : 'Branch colour'}</p>
          <ColorPicker
            label="Colour"
            value={isRoot ? node.style?.fill : branchColour}
            onPick={(color) => store().styleSelection(isRoot ? { fill: color } : { color })}
            onReset={() => store().styleSelection(isRoot ? { fill: null } : { color: null })}
          />
        </div>
      )}
      {popover === 'icon' && (
        <div className={popClass} style={{ left: popLeft, width: popW }} role="dialog" aria-label="Icon">
          <IconPicker active={node.icons} onPick={(icon) => store().toggleIcon(id, icon)} />
        </div>
      )}
    </div>
  )
}
