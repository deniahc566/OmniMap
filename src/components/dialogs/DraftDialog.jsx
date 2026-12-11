/** This device holds edits that never reached the server, made on an older version. */

import React from 'react'
import { Dialog } from '../ui/Dialog.jsx'
import { adoptDraft, discardDraft } from '../../store/sync.js'
import { useStore } from '../../store/useStore.js'

export default function DraftDialog({ draft, onClose }) {
  const when = new Date(draft.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <Dialog
      title="Unsaved changes on this device"
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="btn" onClick={() => { discardDraft(useStore.getState().doc.id); onClose() }}>
            Discard them
          </button>
          <button type="button" className="btn btn--primary" data-autofocus onClick={() => { adoptDraft(draft.doc); onClose() }}>
            Use this device's version
          </button>
        </>
      )}
    >
      <div className="dialog__body">
        <p className="dialog__text">
          Changes made on this device at {when} were never saved to the server, and the map has been
          saved from somewhere else since. Use this device's version to replace the saved one (it stays in
          version history), or discard the changes.
        </p>
      </div>
    </Dialog>
  )
}
