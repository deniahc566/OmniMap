/**
 * Earlier versions of the map. The server keeps one every ten minutes of
 * editing, thirty in all; restoring one is an ordinary edit, so Undo takes it back.
 */

import React, { useEffect, useMemo, useState } from 'react'
import { Dialog } from '../ui/Dialog.jsx'
import { Silhouette } from '../Silhouette.jsx'
import { repo } from '../../io/repo.js'
import { useStore } from '../../store/useStore.js'
import { sanitizeDoc } from '../../core/model.js'
import { computeLayout } from '../../core/layout.js'
import { silhouetteFromLayout } from '../../core/silhouette.js'
import { timeAgo } from '../../app/format.js'

export default function HistoryDialog({ onClose }) {
  const docId = useStore((s) => s.doc.id)
  const [versions, setVersions] = useState(null)
  const [picked, setPicked] = useState(null)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    repo.history(docId)
      .then((list) => { if (live) { setVersions(list); if (list[0]) setPicked(list[0].version) } })
      .catch(() => live && setError('The version list could not be loaded.'))
    return () => { live = false }
  }, [docId])

  useEffect(() => {
    if (!picked) return
    let live = true
    setPreview(null)
    repo.version(docId, picked)
      .then((record) => { if (live) setPreview(sanitizeDoc(record.doc)) })
      .catch(() => live && setError('That version could not be loaded.'))
    return () => { live = false }
  }, [docId, picked])

  const thumb = useMemo(() => (preview ? silhouetteFromLayout(computeLayout(preview), { maxNodes: 300 }) : null), [preview])

  const restore = () => {
    useStore.getState().replaceDoc(preview)
    useStore.getState().notify('Version restored. Undo takes it back.')
    onClose()
  }

  return (
    <Dialog
      title="Version history"
      onClose={onClose}
      wide
      footer={(
        <>
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="button" className="btn btn--primary" disabled={!preview} onClick={restore}>Restore this version</button>
        </>
      )}
    >
      <div className="dialog__body history">
        {error && <p className="field-error">{error}</p>}
        {versions && versions.length === 0 && (
          <p className="dialog__text">
            No earlier versions yet. The server keeps one for every ten minutes of editing{repo.mode === 'local' ? ', and only when OmniMap runs on a server' : ''}.
          </p>
        )}
        {versions && versions.length > 0 && (
          <div className="history__grid">
            <ul className="history__list scroll" aria-label="Versions">
              {versions.map((v) => (
                <li key={v.version}>
                  <button type="button" className="history__item" aria-pressed={v.version === picked} onClick={() => setPicked(v.version)}>
                    <span>{new Date(v.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <span className="muted">{timeAgo(v.savedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="history__preview" style={{ background: thumb?.bg }}>
              {thumb ? <Silhouette data={thumb} padding={30} /> : <span className="muted">Loading…</span>}
              {preview && <p className="history__meta">{preview.title} · {Object.keys(preview.nodes).length} topics</p>}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
