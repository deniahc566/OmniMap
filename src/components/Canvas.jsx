/**
 * The interactive viewport.
 *
 * Owns pan, zoom, pinch, hit testing, marquee selection and drag-to-reparent.
 * Drawing is delegated to <MapScene>, which the exporters share.
 *
 * Speed rules this file keeps:
 * - Pan and zoom never re-render React. The view lives in the store, and a
 *   subscription writes it onto the DOM once per frame: a pan moves a
 *   composited layer, a zoom resizes the SVG.
 * - The scene element is memoized, so pointer bookkeeping (marquee, drag
 *   ghost) re-renders only the overlay.
 * - Past CULL_FROM topics, only those near the viewport are drawn; the drawn
 *   window is recomputed only when the view leaves it.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getLayout, nodeAtPoint, nodesInRect } from '../core/layout.js'
import { collectSubtree } from '../core/model.js'
import { useStore, searchMatches } from '../store/useStore.js'
import MapScene from './MapScene.jsx'
import NodeEditor from './NodeEditor.jsx'

const DRAG_THRESHOLD = 4
const CULL_FROM = 250
const GRID = 24

function viewRect(view, viewport) {
  return { x: -view.tx / view.k, y: -view.ty / view.k, w: viewport.w / view.k, h: viewport.h / view.k }
}

function inflate(rect, by) {
  return { x: rect.x - rect.w * by, y: rect.y - rect.h * by, w: rect.w * (1 + by * 2), h: rect.h * (1 + by * 2), k: rect.k }
}

function contains(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
}

export default function Canvas() {
  const doc = useStore((s) => s.doc)
  const layoutTick = useStore((s) => s.layoutTick)
  const selection = useStore((s) => s.selection)
  const selectedNoteId = useStore((s) => s.selectedNoteId)
  const editing = useStore((s) => s.editing)
  const query = useStore((s) => s.ui.query)
  const searchOpen = useStore((s) => s.ui.searchOpen)
  const flash = useStore((s) => s.flash)

  const hostRef = useRef(null)
  const [spaceHeld, setSpaceHeld] = useState(false)
  const [marquee, setMarquee] = useState(null)
  const [drag, setDrag] = useState(null)
  const [cull, setCull] = useState(null)
  const [panning, setPanning] = useState(false)

  const gesture = useRef(null)
  const pointers = useRef(new Map())

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => getLayout(doc), [doc, layoutTick])
  const large = layout.order.length > CULL_FROM

  const matches = useMemo(() => {
    if (!searchOpen) return null
    const hits = searchMatches(doc, query)
    return hits ? new Set(hits) : null
  }, [doc, query, searchOpen])

  const selectionSet = useMemo(() => new Set(selection), [selection])

  /* ── View: applied outside React, once per frame ─────────────── */

  const cullRef = useRef(null)
  cullRef.current = cull
  const largeRef = useRef(large)
  largeRef.current = large

  const updateCull = useCallback((view, viewport, force = false) => {
    if (!largeRef.current) {
      if (cullRef.current) setCull(null)
      return
    }
    const visible = { ...viewRect(view, viewport), k: view.k }
    const current = cullRef.current
    const zoomDrift = current ? Math.max(current.k / view.k, view.k / current.k) : Infinity
    if (force || !current || zoomDrift > 1.6 || !contains(current, visible)) {
      setCull(inflate(visible, 0.6))
    }
  }, [])

  const layerRef = useRef(null)
  const svgRef = useRef(null)
  const gridRef = useRef(null)
  const boundsRef = useRef(null)
  const applied = useRef({ k: 0, bounds: null, step: 0 })

  /**
   * Write the view onto the DOM. Panning only moves a composited layer (a GPU
   * translate: no style, layout or paint); a zoom resizes the SVG so text is
   * re-rasterised crisp at the new scale. Nothing here touches CSS custom
   * properties: changing an inherited one restyles every SVG element below.
   */
  const applyView = useCallback(() => {
    const { view, viewport } = useStore.getState()
    const layer = layerRef.current
    const svg = svgRef.current
    const grid = gridRef.current
    if (!layer || !svg) return

    layer.style.transform = `translate3d(${view.tx}px, ${view.ty}px, 0)`

    const bounds = boundsRef.current
    const last = applied.current
    if (bounds && (last.k !== view.k || last.bounds !== bounds)) {
      // Room around the map for drags, notes and selection boxes made off to the side.
      const pad = Math.max(2000, Math.max(bounds.width, bounds.height))
      const x = bounds.minX - pad
      const y = bounds.minY - pad
      const w = bounds.width + pad * 2
      const h = bounds.height + pad * 2
      svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`)
      svg.setAttribute('width', String(w * view.k))
      svg.setAttribute('height', String(h * view.k))
      svg.style.transform = `translate(${x * view.k}px, ${y * view.k}px)`
      last.k = view.k
      last.bounds = bounds
    }

    if (grid) {
      let step = GRID * view.k
      while (step < 12) step *= 2
      if (step !== last.step) {
        grid.style.backgroundSize = `${step}px ${step}px`
        last.step = step
      }
      const gx = ((view.tx % step) + step) % step - step
      const gy = ((view.ty % step) + step) % step - step
      grid.style.transform = `translate3d(${gx}px, ${gy}px, 0)`
    }

    updateCull(view, viewport)
  }, [updateCull])

  useLayoutEffect(() => {
    let frame = 0
    const run = () => { frame = 0; applyView() }
    applyView()
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.view === prev.view && s.viewport === prev.viewport) return
      if (!frame) frame = requestAnimationFrame(run)
    })
    return () => {
      unsubscribe()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [applyView])

  // The map's extent changes with edits: resize the drawing surface to match.
  useLayoutEffect(() => {
    boundsRef.current = layout.bounds
    applyView()
  }, [layout, applyView])

  // A new layout can change the map's size: re-check the drawn window.
  useEffect(() => {
    const { view, viewport } = useStore.getState()
    updateCull(view, viewport, true)
  }, [large, updateCull])

  const drawnIds = useMemo(() => {
    if (!large || !cull) return null
    return nodesInRect(layout, cull)
  }, [layout, large, cull])

  /* ── Viewport size ─────────────────────────────────────────── */

  useEffect(() => {
    const host = hostRef.current
    // Re-fit on resize until the user takes control of the view; this also
    // corrects the very first fit, which runs before the canvas is measured.
    const apply = (width, height) => {
      const store = useStore.getState()
      store.setViewport(width, height)
      if (!store.viewTouched) store.fitToScreen()
    }
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) apply(width, height)
    })
    observer.observe(host)
    const rect = host.getBoundingClientRect()
    if (rect.width && rect.height) apply(rect.width, rect.height)
    return () => observer.disconnect()
  }, [])

  /* ── Space to pan ──────────────────────────────────────────── */

  useEffect(() => {
    const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
    const down = (e) => {
      if (e.code === 'Space' && !isTyping(e.target) && !e.repeat) {
        e.preventDefault()
        setSpaceHeld(true)
      }
    }
    const up = (e) => { if (e.code === 'Space') setSpaceHeld(false) }
    const blur = () => setSpaceHeld(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  /* ── Coordinates ───────────────────────────────────────────── */

  const toLocal = (e) => {
    const rect = hostRef.current.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const toMap = (point) => {
    const { view } = useStore.getState()
    return { x: (point.x - view.tx) / view.k, y: (point.y - view.ty) / view.k }
  }

  /* ── Wheel: ctrl/⌘ (and trackpad pinch) zooms, otherwise pans ─ */

  useEffect(() => {
    const host = hostRef.current
    const onWheel = (e) => {
      if (e.target.closest?.('.node-editor')) return
      e.preventDefault()
      const rect = host.getBoundingClientRect()
      const store = useStore.getState()
      if (e.ctrlKey || e.metaKey) {
        const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
        store.zoomAt(Math.exp(-delta * 0.0024), e.clientX - rect.left, e.clientY - rect.top)
      } else if (e.shiftKey && !e.deltaX) {
        store.panBy(-e.deltaY, 0)
      } else {
        const unit = e.deltaMode === 1 ? 16 : 1
        store.panBy(-e.deltaX * unit, -e.deltaY * unit)
      }
    }
    // Passive listeners cannot preventDefault, and the browser would zoom the page.
    host.addEventListener('wheel', onWheel, { passive: false })
    return () => host.removeEventListener('wheel', onWheel)
  }, [])

  /* ── Drop intent ───────────────────────────────────────────── */

  const dropIntent = useCallback((targetId, point) => {
    const box = layout.boxes[targetId]
    if (!box) return null
    if (targetId === doc.rootId) return { targetId, mode: 'child' }
    const vertical = box.side === 'b' || box.side === 't'
    const ratio = vertical ? (point.x - box.x) / box.w : (point.y - box.y) / box.h
    if (ratio < 0.28) return { targetId, mode: 'before' }
    if (ratio > 0.72) return { targetId, mode: 'after' }
    return { targetId, mode: 'child' }
  }, [layout, doc.rootId])

  /* ── Pointer interaction ───────────────────────────────────── */

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()]
    const { view } = useStore.getState()
    gesture.current = {
      kind: 'pinch',
      startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      startView: { ...view },
    }
    setMarquee(null)
    setDrag(null)
    useStore.getState().setInteracting(true)
  }

  const onPointerDown = (e) => {
    if (e.button === 2) return
    const host = hostRef.current
    const local = toLocal(e)
    pointers.current.set(e.pointerId, local)
    host.setPointerCapture?.(e.pointerId)

    if (pointers.current.size === 2 && e.pointerType === 'touch') {
      startPinch()
      return
    }
    if (pointers.current.size > 1) return

    const store = useStore.getState()
    const mapPoint = toMap(local)

    const toggleEl = e.target.closest?.('[data-toggle-id]')
    if (toggleEl) {
      store.toggleCollapse(toggleEl.getAttribute('data-toggle-id'))
      gesture.current = null
      return
    }

    if (spaceHeld || e.button === 1) {
      gesture.current = { kind: 'pan', startLocal: local, startView: { ...store.view }, moved: true }
      setPanning(true)
      store.setInteracting(true)
      return
    }

    const noteEl = e.target.closest?.('[data-canvas-note-id]')
    const noteId = noteEl?.getAttribute('data-canvas-note-id')
    if (noteId && store.doc.canvasNotes?.[noteId]) {
      const note = store.doc.canvasNotes[noteId]
      store.selectCanvasNote(noteId)
      if (store.editing && !(store.editing.kind === 'note' && store.editing.id === noteId)) store.stopEdit()
      gesture.current = { kind: 'maybe-note-drag', id: noteId, startLocal: local, startMap: mapPoint, startNote: { x: note.x, y: note.y } }
      return
    }

    const nodeEl = e.target.closest?.('[data-node-id]')
    const id = nodeEl?.getAttribute('data-node-id')
    if (id) {
      if (e.shiftKey) store.selectRange(id)
      else if (e.ctrlKey || e.metaKey) store.toggleSelect(id)
      else if (!store.selection.includes(id)) store.select([id])
      if (store.editing && store.editing.id !== id) store.stopEdit()
      store.setUi({ popover: null })
      gesture.current = { kind: 'maybe-drag', id, startLocal: local, startMap: mapPoint }
      return
    }

    // Empty canvas: drag pans; Shift, Ctrl or ⌘ drag draws a selection box.
    if (store.editing) store.stopEdit()
    store.setUi({ popover: null })
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      gesture.current = { kind: 'marquee', startMap: mapPoint, additive: e.shiftKey || e.ctrlKey || e.metaKey }
    } else {
      gesture.current = { kind: 'pan', startLocal: local, startView: { ...store.view }, moved: false }
    }
  }

  const onPointerMove = (e) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, toLocal(e))
    const g = gesture.current
    if (!g) return
    const store = useStore.getState()

    if (g.kind === 'pinch') {
      const pts = [...pointers.current.values()]
      if (pts.length < 2) return
      const [a, b] = pts
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const k = Math.min(4, Math.max(0.15, g.startView.k * (dist / g.startDist)))
      const mapMid = { x: (g.startMid.x - g.startView.tx) / g.startView.k, y: (g.startMid.y - g.startView.ty) / g.startView.k }
      store.setView({ k, tx: mid.x - mapMid.x * k, ty: mid.y - mapMid.y * k })
      return
    }

    const local = toLocal(e)
    const mapPoint = toMap(local)

    if (g.kind === 'pan') {
      const dx = local.x - g.startLocal.x
      const dy = local.y - g.startLocal.y
      if (!g.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        g.moved = true
        setPanning(true)
        store.setInteracting(true)
      }
      store.setView({ tx: g.startView.tx + dx, ty: g.startView.ty + dy })
      return
    }

    if (g.kind === 'marquee') {
      setMarquee({
        x: Math.min(g.startMap.x, mapPoint.x),
        y: Math.min(g.startMap.y, mapPoint.y),
        w: Math.abs(mapPoint.x - g.startMap.x),
        h: Math.abs(mapPoint.y - g.startMap.y),
      })
      return
    }

    if (g.kind === 'maybe-drag') {
      if (Math.hypot(local.x - g.startLocal.x, local.y - g.startLocal.y) < DRAG_THRESHOLD) return
      if (g.id === store.doc.rootId) return // the root anchors the map
      gesture.current = { ...g, kind: 'drag', skip: new Set(collectSubtree(store.doc, g.id)) }
      store.setInteracting(true)
    }

    if (gesture.current.kind === 'drag') {
      const d = gesture.current
      const targetId = nodeAtPoint(layout, mapPoint, d.skip)
      setDrag({ id: d.id, map: mapPoint, intent: targetId ? dropIntent(targetId, mapPoint) : null })
      return
    }

    if (g.kind === 'maybe-note-drag') {
      if (Math.hypot(local.x - g.startLocal.x, local.y - g.startLocal.y) < DRAG_THRESHOLD) return
      gesture.current = { ...g, kind: 'note-drag' }
    }

    if (gesture.current.kind === 'note-drag') {
      const n = gesture.current
      store.moveCanvasNote(n.id, n.startNote.x + (mapPoint.x - n.startMap.x), n.startNote.y + (mapPoint.y - n.startMap.y))
    }
  }

  const finishGesture = (e) => {
    pointers.current.delete(e.pointerId)
    try { hostRef.current.releasePointerCapture?.(e.pointerId) } catch { /* already released */ }

    const g = gesture.current
    // Lifting one finger of a pinch: stay quiet until the other lifts too.
    if (g?.kind === 'pinch') {
      if (pointers.current.size === 0) {
        gesture.current = null
        useStore.getState().setInteracting(false)
      }
      return
    }

    gesture.current = null
    const store = useStore.getState()

    if (g?.kind === 'pan' && !g.moved && e.type === 'pointerup') {
      // A plain click on empty canvas clears the selection.
      store.clearSelection()
      store.clearNoteSelection()
    }

    if (g?.kind === 'marquee' && marquee) {
      const hits = nodesInRect(layout, marquee)
      if (hits.length) store.select(g.additive ? [...new Set([...store.selection, ...hits])] : hits)
    }

    if (g?.kind === 'drag' && drag?.intent) {
      const { targetId, mode } = drag.intent
      const target = store.doc.nodes[targetId]
      if (mode === 'child') {
        store.moveNode(drag.id, targetId)
      } else if (target?.parentId) {
        const siblings = store.doc.nodes[target.parentId].childIds
        let index = siblings.indexOf(targetId) + (mode === 'after' ? 1 : 0)
        // Removing the node first shifts everything after it down one slot.
        if (store.doc.nodes[drag.id].parentId === target.parentId) {
          const from = siblings.indexOf(drag.id)
          if (from < index) index -= 1
        }
        store.moveNode(drag.id, target.parentId, index)
      }
    }

    setMarquee(null)
    setDrag(null)
    setPanning(false)
    store.setInteracting(false)
  }

  const onDoubleClick = (e) => {
    const store = useStore.getState()
    // Pointer capture can retarget the click to the canvas itself, so ask
    // the document what is really under the pointer.
    const target = document.elementFromPoint(e.clientX, e.clientY) ?? e.target
    if (target.closest?.('.node-editor')) return
    const noteEl = target.closest?.('[data-canvas-note-id]')
    if (noteEl) return store.startEditNote(noteEl.getAttribute('data-canvas-note-id'))
    const nodeEl = target.closest?.('[data-node-id]')
    if (nodeEl) return store.startEdit(nodeEl.getAttribute('data-node-id'))
    if (target.closest?.('[data-toggle-id]')) return
    const mapPoint = toMap(toLocal(e))
    store.addCanvasNote(mapPoint.x, mapPoint.y)
  }

  /* ── Scene, memoized apart from pointer state ──────────────── */

  const editingNodeId = editing?.kind === 'node' ? editing.id : null
  const editingNoteId = editing?.kind === 'note' ? editing.id : null

  const scene = useMemo(() => (
    <MapScene
      layout={layout}
      ids={drawnIds}
      selection={selectionSet}
      matches={matches}
      interactive
      editingId={editingNodeId}
      selectedNoteId={selectedNoteId}
      editingNoteId={editingNoteId}
      flash={flash?.ids ?? null}
    />
  ), [layout, drawnIds, selectionSet, matches, editingNodeId, selectedNoteId, editingNoteId, flash])

  /* ── Overlay ───────────────────────────────────────────────── */

  const dropIndicator = () => {
    if (!drag?.intent) return null
    const box = layout.boxes[drag.intent.targetId]
    if (!box) return null
    if (drag.intent.mode === 'child') {
      return <rect className="drop-target" x={box.x - 6} y={box.y - 6} width={box.w + 12} height={box.h + 12} rx={12} />
    }
    const vertical = box.side === 'b' || box.side === 't'
    const before = drag.intent.mode === 'before'
    return vertical ? (
      <line className="drop-line" x1={before ? box.x - 5 : box.x + box.w + 5} y1={box.y - 2} x2={before ? box.x - 5 : box.x + box.w + 5} y2={box.y + box.h + 2} />
    ) : (
      <line className="drop-line" x1={box.x - 2} y1={before ? box.y - 5 : box.y + box.h + 5} x2={box.x + box.w + 2} y2={before ? box.y - 5 : box.y + box.h + 5} />
    )
  }

  const ghost = () => {
    if (!drag) return null
    const box = layout.boxes[drag.id]
    if (!box) return null
    const style = box.item.style
    return (
      <rect
        className="drag-ghost"
        x={drag.map.x - box.w / 2} y={drag.map.y - box.h / 2} width={box.w} height={box.h} rx={8}
        fill={style.fill === 'none' ? '#94a3b8' : style.fill} stroke={style.branchColor} strokeWidth={1.5}
      />
    )
  }

  const cursor = panning ? 'canvas--panning' : spaceHeld ? 'canvas--pannable' : ''

  return (
    <div
      ref={hostRef}
      id="canvas"
      className={`canvas ${cursor} ${layout.theme.dark ? 'canvas--dark' : ''}`}
      style={{ backgroundColor: layout.theme.canvas, color: layout.theme.grid ?? 'rgba(17,17,17,.07)' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishGesture}
      onPointerCancel={finishGesture}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
      role="application"
      aria-label={`Map canvas: ${doc.title}. Arrow keys move between topics, Tab adds a child, Enter a sibling, F2 edits.`}
    >
      <div ref={gridRef} className="canvas__grid" aria-hidden="true" />
      <div ref={layerRef} className="canvas__layer">
        <svg ref={svgRef} className="canvas__svg">
          {scene}
          <g className="canvas__overlay">
            {dropIndicator()}
            {marquee && <rect className="marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} rx={3} />}
            {ghost()}
          </g>
        </svg>
      </div>
      {editing && <NodeEditor key={`${editing.kind}:${editing.id}`} />}
    </div>
  )
}
