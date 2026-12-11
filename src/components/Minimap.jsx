/**
 * Bottom-right navigation: zoom controls, and a minimap of the whole map with
 * the visible area framed. Press or drag in the minimap to move there.
 */

import React, { useMemo, useRef } from 'react'
import { Minus, Plus, Maximize, Map as MapIcon } from 'lucide-react'
import { getLayout } from '../core/layout.js'
import { silhouetteFromLayout } from '../core/silhouette.js'
import { useStore } from '../store/useStore.js'
import { Silhouette } from './Silhouette.jsx'

const W = 200
const H = 128
const PAD = 60

function MinimapView() {
  const doc = useStore((s) => s.doc)
  const layoutTick = useStore((s) => s.layoutTick)
  const view = useStore((s) => s.view)
  const viewport = useStore((s) => s.viewport)
  const ref = useRef(null)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => getLayout(doc), [doc, layoutTick])
  const data = useMemo(() => silhouetteFromLayout(layout, { maxNodes: 600, text: false }), [layout])

  const [bx, by, bw, bh] = data.box
  const vb = { x: bx - PAD, y: by - PAD, w: bw + PAD * 2, h: bh + PAD * 2 }
  // Matches preserveAspectRatio="xMidYMid meet".
  const scale = Math.min(W / vb.w, H / vb.h)
  const offX = (W - vb.w * scale) / 2
  const offY = (H - vb.h * scale) / 2

  const frame = {
    x: -view.tx / view.k,
    y: -view.ty / view.k,
    w: viewport.w / view.k,
    h: viewport.h / view.k,
  }

  const jump = (e) => {
    const rect = ref.current.getBoundingClientRect()
    const mx = vb.x + (e.clientX - rect.left - offX) / scale
    const my = vb.y + (e.clientY - rect.top - offY) / scale
    const store = useStore.getState()
    const { k } = store.view
    store.setView({ tx: viewport.w / 2 - mx * k, ty: viewport.h / 2 - my * k })
  }

  return (
    <div
      ref={ref}
      className="minimap"
      style={{ width: W, height: H, background: layout.theme.canvas }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        jump(e)
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1) jump(e)
      }}
      aria-hidden="true"
    >
      {/* The drawing is memoized on the layout; only the frame follows the view. */}
      <Silhouette data={data} padding={PAD} text={false} />
      <svg className="minimap__overlay" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet">
        <rect
          className="minimap__frame"
          x={frame.x}
          y={frame.y}
          width={frame.w}
          height={frame.h}
          rx={6 / scale}
          strokeWidth={1.5 / scale}
        />
      </svg>
    </div>
  )
}

export default function NavControls() {
  const k = useStore((s) => s.view.k)
  const minimapOpen = useStore((s) => s.ui.minimapOpen)
  const store = useStore.getState

  return (
    <div className="navstack">
      {minimapOpen && <MinimapView />}
      <div className="zoombar" role="toolbar" aria-label="Zoom">
        <button type="button" className="btn btn--icon btn--ghost" onClick={() => store().zoomBy(1 / 1.2)} aria-label="Zoom out" data-tip="Zoom out · Ctrl −" data-tip-pos="top">
          <Minus size={16} />
        </button>
        <button type="button" className="zoombar__value mono" onClick={() => store().zoomTo(1)} aria-label={`Zoom ${Math.round(k * 100)}%, reset to 100%`} data-tip="Reset to 100%" data-tip-pos="top">
          {Math.round(k * 100)}%
        </button>
        <button type="button" className="btn btn--icon btn--ghost" onClick={() => store().zoomBy(1.2)} aria-label="Zoom in" data-tip="Zoom in · Ctrl +" data-tip-pos="top">
          <Plus size={16} />
        </button>
        <span className="zoombar__sep" />
        <button type="button" className="btn btn--icon btn--ghost" onClick={() => store().fitToScreen()} aria-label="Fit map to screen" data-tip="Fit · Ctrl 0" data-tip-pos="top">
          <Maximize size={15} />
        </button>
        <button
          type="button"
          className={`btn btn--icon btn--ghost zoombar__mini ${minimapOpen ? 'btn--on' : ''}`}
          onClick={() => store().setUi({ minimapOpen: !minimapOpen })}
          aria-pressed={minimapOpen}
          aria-label="Minimap"
          data-tip={minimapOpen ? 'Hide minimap' : 'Show minimap'}
          data-tip-pos="top"
        >
          <MapIcon size={15} />
        </button>
      </div>
    </div>
  )
}
