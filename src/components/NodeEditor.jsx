/**
 * Inline text editor.
 *
 * A single <textarea> floated over the topic or canvas note being edited,
 * matched to its box, font and colours so editing feels in place. Everything
 * else on the canvas stays SVG, which is what keeps export fidelity intact.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getLayout } from '../core/layout.js'
import { MAP_FONT } from '../core/measure.js'
import { useStore } from '../store/useStore.js'

const NOTE_TOP_GAP = 6

export default function NodeEditor() {
  const doc = useStore((s) => s.doc)
  const view = useStore((s) => s.view)
  const editing = useStore((s) => s.editing)

  const ref = useRef(null)
  const originalRef = useRef(null)
  const doneRef = useRef(false)

  const kind = editing?.kind ?? 'node'
  const target = editing ? (kind === 'note' ? doc.canvasNotes?.[editing.id] : doc.nodes[editing.id]) : null
  const originalText = target?.text ?? ''

  const [value, setValue] = useState(() => (editing?.seed != null ? editing.seed : originalText))

  useEffect(() => {
    if (target && originalRef.current === null) originalRef.current = originalText
  }, [target, originalText])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    if (editing?.seed == null) el.select()
    else el.setSelectionRange(el.value.length, el.value.length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value, view.k])

  if (!editing || !target) return null
  const { k, tx, ty } = view

  const finish = (commitText) => {
    if (doneRef.current) return
    doneRef.current = true
    const store = useStore.getState()
    const current = kind === 'note' ? store.doc.canvasNotes?.[editing.id]?.text : store.doc.nodes[editing.id]?.text
    if (commitText !== null && commitText !== current) {
      if (kind === 'note') store.setCanvasNoteText(editing.id, commitText)
      else store.setText(editing.id, commitText)
    }
    store.stopEdit()
  }

  const cancel = () => {
    if (doneRef.current) return
    doneRef.current = true
    const store = useStore.getState()
    const node = store.doc.nodes[editing.id]
    // Escape on a topic that was created for this edit takes it away again.
    if (kind === 'node' && editing.seed === '' && node && !node.text && !node.childIds.length) {
      store.stopEdit()
      store.undo()
      return
    }
    store.stopEdit()
  }

  const stop = (e) => e.stopPropagation()

  if (kind === 'note') {
    const note = target
    const onKeyDown = (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); cancel() }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(value) }
    }
    return (
      <textarea
        ref={ref}
        className="node-editor"
        aria-label="Note text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => finish(value)}
        onPointerDown={stop}
        onDoubleClick={stop}
        onCopy={stop}
        onPaste={stop}
        onCut={stop}
        spellCheck={false}
        style={{
          left: note.x * k + tx,
          top: note.y * k + ty,
          width: note.w * k,
          minHeight: note.h * k,
          fontFamily: MAP_FONT,
          fontSize: `${13 * k}px`,
          lineHeight: `${Math.round(13 * 1.4) * k}px`,
          padding: `${8 * k}px ${10 * k}px`,
          background: note.style?.fill ?? '#fff4c2',
          color: note.style?.textColor ?? '#3d3622',
          borderRadius: `${8 * k}px`,
          textAlign: 'left',
        }}
      />
    )
  }

  const layout = getLayout(doc)
  const box = layout.boxes[editing.id]
  if (!box) return null

  const { style, metrics } = box.item
  const hasInlineNote = metrics.noteH > 0 && metrics.noteLines?.length
  const shapeH = hasInlineNote ? box.h - metrics.noteH - NOTE_TOP_GAP : box.h
  const width = Math.max(box.w, 120)
  const fill = style.fill === 'none' || style.shape === 'none' || style.shape === 'underline' ? layout.theme.canvas : style.fill

  const onKeyDown = (e) => {
    e.stopPropagation() // the global shortcut handler must not see typing
    if (e.key === 'Escape') {
      e.preventDefault()
      cancel()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      finish(value)
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const id = editing.id
      finish(value)
      requestAnimationFrame(() => {
        const store = useStore.getState()
        if (e.shiftKey) store.addSibling(id)
        else store.addChild(id)
      })
    }
  }

  return (
    <textarea
      ref={ref}
      className="node-editor"
      aria-label="Topic text"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => finish(value)}
      onPointerDown={stop}
      onDoubleClick={stop}
      onCopy={stop}
      onPaste={stop}
      onCut={stop}
      spellCheck={false}
      style={{
        left: (box.x - (width - box.w) / 2) * k + tx,
        top: box.y * k + ty,
        width: width * k,
        minHeight: shapeH * k,
        fontFamily: MAP_FONT,
        fontSize: `${style.fontSize * k}px`,
        lineHeight: `${metrics.lineHeight * k}px`,
        padding: `${metrics.padY * k}px ${metrics.padX * k}px`,
        fontWeight: style.bold ? 650 : 400,
        fontStyle: style.italic ? 'italic' : 'normal',
        background: fill,
        color: style.textColor,
        borderRadius: `${(style.shape === 'pill' ? shapeH / 2 : style.shape === 'rect' ? 2 : 8) * k}px`,
      }}
    />
  )
}
