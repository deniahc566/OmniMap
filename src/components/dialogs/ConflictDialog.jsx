/** Shown when the server refused a save because another tab or device saved first. */

import React, { useState } from 'react'
import { Dialog } from '../ui/Dialog.jsx'
import { resolveConflict } from '../../store/sync.js'

export default function ConflictDialog() {
  const [busy, setBusy] = useState(false)
  const choose = async (choice) => {
    setBusy(true)
    await resolveConflict(choice)
  }
  return (
    <Dialog
      title="This map changed somewhere else"
      onClose={() => {}}
      footer={(
        <>
          <button type="button" className="btn" disabled={busy} onClick={() => choose('theirs')}>Load the saved version</button>
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => choose('mine')} data-autofocus>Keep this version</button>
        </>
      )}
    >
      <div className="dialog__body">
        <p className="dialog__text">
          Another tab or device saved this map after you opened it. Keep this version to replace what was
          saved, or load the saved version and drop the changes made here. The replaced version stays in
          the map's version history.
        </p>
      </div>
    </Dialog>
  )
}
