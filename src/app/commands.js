/**
 * Every editor command, once. The keyboard handler, the command palette and
 * the shortcut sheet all read this list, so a shortcut shown is a shortcut
 * that works.
 */

import { useStore } from '../store/useStore.js'
import { LAYOUTS } from '../core/layout.js'
import { THEMES } from '../core/themes.js'
import { exportAs } from '../io/exporters.js'
import { usePrefs, resolvedAppearance } from './prefs.js'
import { navigate } from './router.js'
import { save } from '../store/sync.js'

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD = isMac ? '⌘' : 'Ctrl'

const S = () => useStore.getState()
const hasSelection = () => S().selection.length > 0
const notRoot = () => {
  const s = S()
  return s.selection.length > 0 && !(s.selection.length === 1 && s.selection[0] === s.doc.rootId)
}

export function editorCommands() {
  const list = [
    { id: 'child', group: 'Topics', label: 'Add subtopic', keys: ['Tab'], run: () => S().addChild() },
    { id: 'sibling', group: 'Topics', label: 'Add topic after', keys: ['Enter'], run: () => S().addSibling(), when: hasSelection },
    { id: 'edit', group: 'Topics', label: 'Edit topic', keys: ['F2'], hint: 'or start typing', run: () => S().startEdit(), when: hasSelection },
    { id: 'delete', group: 'Topics', label: 'Delete topic', keys: ['Del'], run: () => S().deleteSelection(), when: notRoot },
    { id: 'collapse', group: 'Topics', label: 'Collapse or expand branch', keys: ['/'], run: () => S().toggleCollapse(), when: hasSelection },
    { id: 'up', group: 'Topics', label: 'Move up among siblings', keys: ['Alt', '↑'], run: () => S().reorder(-1), when: notRoot },
    { id: 'down', group: 'Topics', label: 'Move down among siblings', keys: ['Alt', '↓'], run: () => S().reorder(1), when: notRoot },
    { id: 'indent', group: 'Topics', label: 'Indent (make subtopic)', keys: ['Alt', '→'], run: () => S().indent(), when: notRoot },
    { id: 'outdent', group: 'Topics', label: 'Outdent', keys: ['Alt', '←'], run: () => S().outdent(), when: notRoot },
    { id: 'note', group: 'Topics', label: 'Add a canvas note', keys: ['Double-click'], hint: 'on empty canvas', run: () => {
      const s = S()
      s.addCanvasNote((s.viewport.w / 2 - s.view.tx) / s.view.k, (s.viewport.h / 2 - s.view.ty) / s.view.k)
    } },

    { id: 'undo', group: 'Edit', label: 'Undo', keys: [MOD, 'Z'], run: () => S().undo(), when: () => S().past.length > 0 },
    { id: 'redo', group: 'Edit', label: 'Redo', keys: [MOD, '⇧', 'Z'], run: () => S().redo(), when: () => S().future.length > 0 },
    { id: 'copy', group: 'Edit', label: 'Copy branch', keys: [MOD, 'C'], hint: 'pastes as an outline elsewhere', run: () => S().copy(), when: hasSelection },
    { id: 'cut', group: 'Edit', label: 'Cut branch', keys: [MOD, 'X'], run: () => S().cut(), when: notRoot },
    { id: 'paste', group: 'Edit', label: 'Paste', keys: [MOD, 'V'], hint: 'a list becomes a branch', run: () => S().paste(), when: () => Boolean(S().clipboard) },
    { id: 'duplicate', group: 'Edit', label: 'Duplicate branch', keys: [MOD, 'D'], run: () => S().duplicate(), when: notRoot },
    { id: 'all', group: 'Edit', label: 'Select all', keys: [MOD, 'A'], run: () => S().selectAll() },
    { id: 'bold', group: 'Edit', label: 'Bold', keys: [MOD, 'B'], run: () => toggleStyle('bold'), when: hasSelection },
    { id: 'italic', group: 'Edit', label: 'Italic', keys: [MOD, 'I'], run: () => toggleStyle('italic'), when: hasSelection },

    { id: 'search', group: 'View', label: 'Find in map', keys: [MOD, 'F'], run: () => S().setUi({ searchOpen: true }) },
    { id: 'palette', group: 'View', label: 'Command palette', keys: [MOD, 'K'], run: () => S().setUi({ dialog: 'palette' }) },
    { id: 'fit', group: 'View', label: 'Fit map to screen', keys: [MOD, '0'], run: () => S().fitToScreen() },
    { id: 'zoomin', group: 'View', label: 'Zoom in', keys: [MOD, '+'], run: () => S().zoomBy(1.2) },
    { id: 'zoomout', group: 'View', label: 'Zoom out', keys: [MOD, '−'], run: () => S().zoomBy(1 / 1.2) },
    { id: 'pan', group: 'View', label: 'Pan', keys: ['Drag'], hint: 'empty canvas, or Space + drag', run: null },
    { id: 'marquee', group: 'View', label: 'Select with a box', keys: ['⇧', 'Drag'], run: null },
    { id: 'outline', group: 'View', label: 'Show or hide outline', keys: [], run: () => usePrefs.getState().set({ outlineOpen: !usePrefs.getState().outlineOpen }) },
    { id: 'format', group: 'View', label: 'Show or hide format panel', keys: [], run: () => S().setUi({ inspectorOpen: !S().ui.inspectorOpen }) },
    { id: 'minimap', group: 'View', label: 'Show or hide minimap', keys: [], run: () => S().setUi({ minimapOpen: !S().ui.minimapOpen }) },
    { id: 'notes', group: 'View', label: 'Show every note under its topic', keys: [], run: () => S().setShowAllNotes(!S().doc.showAllNotes) },
    { id: 'collapseall', group: 'View', label: 'Collapse all branches', keys: [], run: () => S().collapseAll(true) },
    { id: 'expandall', group: 'View', label: 'Expand all branches', keys: [], run: () => S().collapseAll(false) },
    { id: 'appearance', group: 'View', label: 'Switch light or dark interface', keys: [], run: () => usePrefs.getState().set({ appearance: resolvedAppearance() === 'dark' ? 'light' : 'dark' }) },

    ...LAYOUTS.map((l) => ({ id: `layout-${l.id}`, group: 'Map', label: `Layout: ${l.name}`, keys: [], run: () => S().setLayout(l.id) })),
    ...THEMES.map((t) => ({ id: `theme-${t.id}`, group: 'Map', label: `Theme: ${t.name}`, keys: [], run: () => S().setTheme(t.id) })),
    { id: 'history', group: 'Map', label: 'Version history', keys: [], run: () => S().setUi({ dialog: 'history' }) },

    { id: 'save', group: 'File', label: 'Save now', keys: [MOD, 'S'], hint: 'saving is automatic', run: () => save({ withThumb: true }) },
    { id: 'pdf', group: 'File', label: 'Export PDF', keys: [MOD, 'P'], run: () => S().setUi({ dialog: 'pdf' }) },
    { id: 'png', group: 'File', label: 'Export PNG image', keys: [MOD, 'E'], run: () => exportAs('png') },
    { id: 'svg', group: 'File', label: 'Export SVG', keys: [], run: () => exportAs('svg') },
    { id: 'md', group: 'File', label: 'Export Markdown outline', keys: [], run: () => exportAs('markdown') },
    { id: 'opml', group: 'File', label: 'Export OPML outline', keys: [], run: () => exportAs('opml') },
    { id: 'json', group: 'File', label: 'Download map file (.json)', keys: [], run: () => exportAs('json') },
    { id: 'library', group: 'File', label: 'All maps', keys: [MOD, 'O'], run: () => navigate('/') },

    { id: 'shortcuts', group: 'Help', label: 'Keyboard shortcuts', keys: ['?'], run: () => S().setUi({ dialog: 'shortcuts' }) },
  ]
  return list
}

function toggleStyle(key) {
  const s = S()
  const node = s.doc.nodes[s.primary()]
  s.styleSelection({ [key]: !node?.style?.[key] })
}
