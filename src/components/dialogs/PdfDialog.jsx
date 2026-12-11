/**
 * PDF export options. Shows the page size and print resolution the settings
 * will produce before anything is written.
 */

import React, { useEffect, useMemo, useState } from 'react'
import { Dialog } from '../ui/Dialog.jsx'
import { Seg } from '../ui/Seg.jsx'
import { useStore } from '../../store/useStore.js'
import { PAGE_SIZES, planPage } from '../../io/pdfPlan.js'

const QUALITIES = [
  { value: 2, label: 'Standard' },
  { value: 3, label: 'High' },
  { value: 4, label: 'Maximum' },
]
const MARGINS = [
  { value: 0, label: 'None' },
  { value: 18, label: 'Narrow' },
  { value: 36, label: 'Normal' },
  { value: 72, label: 'Wide' },
]
const ptToMm = (pt) => Math.round(pt * (25.4 / 72))

export default function PdfDialog({ onClose }) {
  const doc = useStore((s) => s.doc)
  const notify = useStore((s) => s.notify)
  const [pageSize, setPageSize] = useState('fit')
  const [orientation, setOrientation] = useState('landscape')
  const [margin, setMargin] = useState(36)
  const [scale, setScale] = useState(3)
  const [busy, setBusy] = useState(false)
  const [pixels, setPixels] = useState(null)

  useEffect(() => {
    let live = true
    import('../../io/exportImage.jsx').then(({ mapPixelSize }) => { if (live) setPixels(mapPixelSize(doc)) })
    return () => { live = false }
  }, [doc])

  const plan = useMemo(() => pixels && planPage({ imageWidth: pixels.width, imageHeight: pixels.height, pageSize, orientation, margin }), [pixels, pageSize, orientation, margin])
  const dpi = plan ? Math.round((pixels.width * scale) / (plan.drawWidth / 72)) : 0

  const run = async () => {
    setBusy(true)
    try {
      const { exportPdf } = await import('../../io/exportPdf.js')
      const bytes = await exportPdf(doc, { pageSize, orientation, margin, scale })
      notify(`Exported PDF · ${(bytes / 1024 / 1024).toFixed(1)} MB`)
      onClose()
    } catch (error) {
      console.error('PDF export failed', error)
      notify(error?.message || 'PDF export failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title="Export PDF"
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn--primary" onClick={run} disabled={busy || !plan}>
            {busy ? 'Exporting…' : 'Export PDF'}
          </button>
        </>
      )}
    >
      <div className="dialog__body form-grid">
        <div>
          <span className="field-label">Page size</span>
          <Seg role="group" label="Page size" options={Object.entries(PAGE_SIZES).map(([value, s]) => ({ value, label: s.name }))} value={pageSize} onChange={setPageSize} />
        </div>
        {pageSize !== 'fit' && (
          <div>
            <span className="field-label">Orientation</span>
            <Seg role="group" label="Orientation" options={[{ value: 'landscape', label: 'Landscape' }, { value: 'portrait', label: 'Portrait' }]} value={orientation} onChange={setOrientation} />
          </div>
        )}
        <div>
          <span className="field-label">Margin</span>
          <Seg role="group" label="Margin" options={MARGINS} value={margin} onChange={setMargin} />
        </div>
        <div>
          <span className="field-label">Quality</span>
          <Seg role="group" label="Quality" options={QUALITIES} value={scale} onChange={setScale} />
        </div>
        <p className="pdf-summary mono" aria-live="polite">
          {plan
            ? `${ptToMm(plan.pageWidth)} × ${ptToMm(plan.pageHeight)} mm · about ${dpi} dpi`
            : 'Measuring the map…'}
        </p>
      </div>
    </Dialog>
  )
}
