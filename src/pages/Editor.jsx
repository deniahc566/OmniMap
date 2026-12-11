/**
 * The editor page: opens one map by id, keeps it saved, and closes it cleanly
 * (a last save with a fresh library picture) when you leave.
 */

import React, { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useStore } from '../store/useStore.js'
import { usePrefs } from '../app/prefs.js'
import { navigate, EDIT_ROOT_KEY } from '../app/router.js'
import { openMap, closeMap } from '../store/sync.js'
import { useEditorKeyboard } from '../hooks/useEditorKeyboard.js'
import TopBar from '../components/TopBar.jsx'
import Canvas from '../components/Canvas.jsx'
import ContextBar from '../components/ContextBar.jsx'
import Dock from '../components/Dock.jsx'
import NavControls from '../components/Minimap.jsx'
import SearchBar from '../components/SearchBar.jsx'
import OutlinePanel from '../components/OutlinePanel.jsx'
import FormatPanel from '../components/FormatPanel.jsx'
import CommandPalette from '../components/dialogs/CommandPalette.jsx'
import ShortcutSheet from '../components/dialogs/ShortcutSheet.jsx'
import PdfDialog from '../components/dialogs/PdfDialog.jsx'
import ConflictDialog from '../components/dialogs/ConflictDialog.jsx'
import HistoryDialog from '../components/dialogs/HistoryDialog.jsx'
import DraftDialog from '../components/dialogs/DraftDialog.jsx'

function Workspace() {
  const searchOpen = useStore((s) => s.ui.searchOpen)
  const inspectorOpen = useStore((s) => s.ui.inspectorOpen)
  const outlineOpen = usePrefs((s) => s.outlineOpen)

  return (
    <div className="workspace">
      {outlineOpen && <OutlinePanel onClose={() => usePrefs.getState().set({ outlineOpen: false })} />}
      <main className="stage" id="main">
        <Canvas />
        <ContextBar />
        {searchOpen && <SearchBar />}
        <Dock />
        <NavControls />
      </main>
      {inspectorOpen && <FormatPanel onClose={() => useStore.getState().setUi({ inspectorOpen: false })} />}
    </div>
  )
}

function Dialogs({ draft, onDraftDone }) {
  const dialog = useStore((s) => s.ui.dialog)
  const close = () => useStore.getState().setUi({ dialog: null })
  return (
    <>
      {dialog === 'palette' && <CommandPalette onClose={close} />}
      {dialog === 'shortcuts' && <ShortcutSheet onClose={close} />}
      {dialog === 'pdf' && <PdfDialog onClose={close} />}
      {dialog === 'history' && <HistoryDialog onClose={close} />}
      {dialog === 'conflict' && <ConflictDialog />}
      {draft && !dialog && <DraftDialog draft={draft} onClose={onDraftDone} />}
    </>
  )
}

export default function Editor({ id, auth, onSignOut }) {
  const [state, setState] = useState('loading')
  const [draft, setDraft] = useState(null)
  const title = useStore((s) => s.doc.title)

  useEditorKeyboard()

  useEffect(() => {
    let live = true
    setState('loading')
    openMap(id)
      .then((result) => {
        if (!live) return
        setState('ready')
        if (sessionStorage.getItem(EDIT_ROOT_KEY) === id) {
          sessionStorage.removeItem(EDIT_ROOT_KEY)
          const s = useStore.getState()
          s.startEdit(s.doc.rootId)
        }
        if (result.draftConflict) setDraft(result.draftConflict)
        if (result.restoredDraft) useStore.getState().notify('Restored changes this device had not saved yet')
      })
      .catch((error) => {
        if (!live) return
        if (error?.status === 401) onSignOut?.({ expired: true })
        else setState(error?.status === 404 ? 'missing' : 'error')
      })
    return () => {
      live = false
      closeMap()
    }
  }, [id, onSignOut])

  useEffect(() => {
    if (state === 'ready') document.title = `${title || 'Untitled map'} · OmniMap`
  }, [title, state])

  if (state === 'missing' || state === 'error') {
    return (
      <div className="notfound">
        <h1 className="notfound__title">{state === 'missing' ? 'No map at this address' : 'This map could not be opened'}</h1>
        <p className="notfound__text">
          {state === 'missing'
            ? 'It may have been deleted, or the link has a typo.'
            : 'The server did not answer. Check that OmniMap is running, then reload.'}
        </p>
        <button type="button" className="btn btn--primary btn--lg" onClick={() => navigate('/')}>
          <ArrowLeft size={16} /> All maps
        </button>
      </div>
    )
  }

  return (
    <div className={`editor ${state === 'loading' ? 'editor--loading' : ''}`}>
      <a className="skip-link" href="#canvas">Skip to the map</a>
      <TopBar auth={auth} onSignOut={onSignOut} />
      {state === 'ready' ? <Workspace /> : <div className="workspace workspace--loading" aria-busy="true" />}
      {state === 'ready' && <Dialogs draft={draft} onDraftDone={() => setDraft(null)} />}
    </div>
  )
}
