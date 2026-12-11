/**
 * The editor's top bar: back to the library, the title, save status, and the
 * few controls that act on the whole map. Topic actions live on the canvas.
 */

import React from 'react'
import {
  Undo2, Redo2, Search, Command, Download, PanelLeft, PanelRight, MoreHorizontal,
  History, Keyboard, Sun, Moon, Monitor, LogOut, FileText, Image, FileCode2, FileJson, ListTree,
} from 'lucide-react'
import { useStore } from '../store/useStore.js'
import { usePrefs } from '../app/prefs.js'
import { navigate } from '../app/router.js'
import { exportAs } from '../io/exporters.js'
import { repo } from '../io/repo.js'
import { MOD } from '../app/commands.js'
import { Popover, MenuItem, MenuSep, MenuHead } from './ui/Popover.jsx'
import { BrandMark } from './ui/BrandMark.jsx'
import { timeAgo } from '../app/format.js'
import { save } from '../store/sync.js'

function SaveStatus() {
  const sync = useStore((s) => s.sync)
  const dirty = useStore((s) => s.dirty)
  const local = repo.mode === 'local'

  let tone = 'ok'
  let text = local ? 'Saved in this browser' : 'Saved'
  let title = sync.savedAt ? `Last saved ${timeAgo(sync.savedAt)}` : ''
  let onClick = null

  switch (sync.status) {
    case 'saving':
      tone = 'busy'; text = 'Saving…'; break
    case 'offline':
      tone = 'warn'; text = 'Offline · kept on this device'; title = 'Changes are stored in this browser and sent when the server is back.'; break
    case 'conflict':
      tone = 'bad'; text = 'Not saved · changed elsewhere'; onClick = () => useStore.getState().setUi({ dialog: 'conflict' }); break
    case 'signed-out':
      tone = 'bad'; text = 'Signed out · not saving'; break
    case 'error':
      tone = 'bad'; text = 'Not saved · retry'; title = sync.message; onClick = () => save({ withThumb: true }); break
    default:
      if (dirty) { tone = 'busy'; text = 'Saving…' }
  }

  const content = (
    <>
      <span className={`status__dot status__dot--${tone}`} aria-hidden="true" />
      <span className="status__text">{text}</span>
    </>
  )

  return onClick ? (
    <button type="button" className={`status status--${tone} status--action`} onClick={onClick} title={title} aria-live="polite">{content}</button>
  ) : (
    <span className={`status status--${tone}`} title={title} aria-live="polite">{content}</span>
  )
}

export default function TopBar({ auth, onSignOut }) {
  const title = useStore((s) => s.doc.title)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const searchOpen = useStore((s) => s.ui.searchOpen)
  const inspectorOpen = useStore((s) => s.ui.inspectorOpen)
  const outlineOpen = usePrefs((s) => s.outlineOpen)
  const appearance = usePrefs((s) => s.appearance)
  const store = useStore.getState
  const setPrefs = usePrefs.getState().set

  return (
    <header className="topbar">
      <a
        className="topbar__home"
        href="/"
        onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate('/') } }}
        aria-label="All maps"
        data-tip="All maps"
      >
        <BrandMark />
      </a>
      <input
        className="topbar__title"
        value={title}
        onChange={(e) => store().setTitle(e.target.value)}
        onBlur={(e) => { if (!e.target.value.trim()) store().setTitle('Untitled map') }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }}
        aria-label="Map title"
        spellCheck={false}
        maxLength={200}
      />
      <SaveStatus />

      <div className="topbar__spacer" />

      <div className="topbar__group topbar__group--edit">
        <button type="button" className="btn btn--icon btn--ghost" onClick={() => store().undo()} disabled={!canUndo} aria-label="Undo" data-tip={`Undo · ${MOD} Z`}>
          <Undo2 size={17} />
        </button>
        <button type="button" className="btn btn--icon btn--ghost" onClick={() => store().redo()} disabled={!canRedo} aria-label="Redo" data-tip={`Redo · ${MOD} ⇧ Z`}>
          <Redo2 size={17} />
        </button>
      </div>
      <span className="topbar__sep" />
      <button
        type="button"
        className={`btn btn--icon btn--ghost ${searchOpen ? 'btn--on' : ''}`}
        onClick={() => store().setUi({ searchOpen: !searchOpen, query: '' })}
        aria-pressed={searchOpen}
        aria-label="Find in map"
        data-tip={`Find · ${MOD} F`}
      >
        <Search size={17} />
      </button>
      <button type="button" className="btn btn--ghost topbar__cmd" onClick={() => store().setUi({ dialog: 'palette' })} aria-label="Command palette">
        <Command size={15} />
        <span className="topbar__cmd-label">Commands</span>
        <kbd>{MOD} K</kbd>
      </button>

      <Popover
        align="right"
        width={240}
        label="Export"
        trigger={({ toggle, props }) => (
          <button type="button" className="btn topbar__export" onClick={toggle} {...props}>
            <Download size={15} />
            <span className="topbar__export-label">Export</span>
          </button>
        )}
      >
        <MenuHead>Picture</MenuHead>
        <MenuItem icon={<FileText size={16} />} label="PDF document…" hint={`${MOD} P`} onClick={() => store().setUi({ dialog: 'pdf' })} />
        <MenuItem icon={<Image size={16} />} label="PNG image" hint={`${MOD} E`} onClick={() => exportAs('png')} />
        <MenuItem icon={<FileCode2 size={16} />} label="SVG vector" onClick={() => exportAs('svg')} />
        <MenuSep />
        <MenuHead>Outline</MenuHead>
        <MenuItem icon={<ListTree size={16} />} label="Markdown" onClick={() => exportAs('markdown')} />
        <MenuItem icon={<ListTree size={16} />} label="OPML" onClick={() => exportAs('opml')} />
        <MenuSep />
        <MenuItem icon={<FileJson size={16} />} label="Map file (.json)" onClick={() => exportAs('json')} />
      </Popover>

      <span className="topbar__sep" />
      <button
        type="button"
        className={`btn btn--icon btn--ghost topbar__panel ${outlineOpen ? 'btn--on' : ''}`}
        onClick={() => setPrefs({ outlineOpen: !outlineOpen })}
        aria-pressed={outlineOpen}
        aria-label="Outline"
        data-tip="Outline"
      >
        <PanelLeft size={17} />
      </button>
      <button
        type="button"
        className={`btn btn--icon btn--ghost topbar__panel ${inspectorOpen ? 'btn--on' : ''}`}
        onClick={() => store().setUi({ inspectorOpen: !inspectorOpen })}
        aria-pressed={inspectorOpen}
        aria-label="Format panel"
        data-tip="Format"
      >
        <PanelRight size={17} />
      </button>

      <Popover
        align="right"
        width={232}
        label="More"
        trigger={({ toggle, props }) => (
          <button type="button" className="btn btn--icon btn--ghost" onClick={toggle} aria-label="More" {...props}>
            <MoreHorizontal size={18} />
          </button>
        )}
      >
        <MenuItem icon={<History size={16} />} label="Version history" onClick={() => store().setUi({ dialog: 'history' })} />
        <MenuItem icon={<Keyboard size={16} />} label="Keyboard shortcuts" hint="?" onClick={() => store().setUi({ dialog: 'shortcuts' })} />
        <MenuSep />
        <MenuHead>Appearance</MenuHead>
        <MenuItem icon={<Sun size={16} />} label="Light" checked={appearance === 'light'} onClick={() => setPrefs({ appearance: 'light' })} />
        <MenuItem icon={<Moon size={16} />} label="Dark" checked={appearance === 'dark'} onClick={() => setPrefs({ appearance: 'dark' })} />
        <MenuItem icon={<Monitor size={16} />} label="Match system" checked={appearance === 'system'} onClick={() => setPrefs({ appearance: 'system' })} />
        {auth && (
          <>
            <MenuSep />
            <MenuItem icon={<LogOut size={16} />} label="Sign out" onClick={onSignOut} />
          </>
        )}
      </Popover>
    </header>
  )
}
