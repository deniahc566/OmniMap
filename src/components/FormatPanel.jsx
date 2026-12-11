/**
 * Right panel, three tabs: Style (how the selected topics look), Topic (note,
 * link and icons on one topic) and Map (layout, theme, connectors).
 */

import React from 'react'
import { X, ExternalLink, Copy, RotateCcw, Bold, Italic, Underline, Minus, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../store/useStore.js'
import { THEMES, SHAPES, getTheme } from '../core/themes.js'
import { CONNECTOR_STYLES } from '../core/connectors.js'
import { LAYOUTS } from '../core/layout.js'
import { ThemeCard, LayoutGlyph } from './Previews.jsx'
import { Seg } from './ui/Seg.jsx'
import ColorPicker from './ColorPicker.jsx'
import IconPicker from './IconPicker.jsx'

const TABS = [
  { value: 'style', label: 'Style' },
  { value: 'node', label: 'Topic' },
  { value: 'map', label: 'Map' },
]

function Section({ title, children, action }) {
  return (
    <section className="fsec">
      <div className="fsec__head">
        <h3 className="fsec__title">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function Stepper({ value, onChange, min, max, step = 1, label, suffix = '' }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="btn btn--icon btn--ghost" onClick={() => onChange(Math.max(min, value - step))} aria-label={`Smaller ${label}`} disabled={value <= min}>
        <Minus size={14} />
      </button>
      <span className="stepper__value mono">{Math.round(value * 10) / 10}{suffix}</span>
      <button type="button" className="btn btn--icon btn--ghost" onClick={() => onChange(Math.min(max, value + step))} aria-label={`Larger ${label}`} disabled={value >= max}>
        <Plus size={14} />
      </button>
    </div>
  )
}

function ShapeGlyph({ shape }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }
  switch (shape) {
    case 'rect': return <rect x="3" y="6" width="22" height="12" rx="1" {...common} />
    case 'pill': return <rect x="3" y="6" width="22" height="12" rx="6" {...common} />
    case 'ellipse': return <ellipse cx="14" cy="12" rx="11" ry="7" {...common} />
    case 'diamond': return <polygon points="14,4 26,12 14,20 2,12" {...common} />
    case 'underline': return <line x1="3" y1="17" x2="25" y2="17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    case 'none': return <text x="14" y="16" textAnchor="middle" fontSize="11" fill="currentColor" fontFamily="var(--font-content)">Aa</text>
    case 'round':
    default: return <rect x="3" y="6" width="22" height="12" rx="4" {...common} />
  }
}

/* ── Style tab ─────────────────────────────────────────────────── */

function StyleTab({ nodes, doc }) {
  const store = useStore.getState
  const first = nodes[0]
  const own = first.style ?? {}
  const theme = getTheme(doc.themeId)
  const isRoot = first.id === doc.rootId
  const depthSpec = isRoot ? theme.root : theme.level1
  const effective = {
    shape: own.shape ?? depthSpec.shape ?? 'round',
    fontSize: own.fontSize ?? depthSpec.fontSize ?? 14,
    strokeWidth: own.strokeWidth ?? 0,
  }
  const hasOverrides = nodes.some((n) => Object.keys(n.style ?? {}).length > 0)

  return (
    <>
      {nodes.length > 1 && <p className="fpanel__note">{nodes.length} topics selected. Changes apply to all of them.</p>}

      <Section title="Shape">
        <div className="shapes" role="group" aria-label="Shape">
          {SHAPES.map((shape) => (
            <button
              key={shape.id}
              type="button"
              className="shape-tile"
              aria-pressed={effective.shape === shape.id}
              onClick={() => store().styleSelection({ shape: shape.id })}
              title={shape.name}
              aria-label={shape.name}
            >
              <svg viewBox="0 0 28 24" width="28" height="24" aria-hidden="true"><ShapeGlyph shape={shape.id} /></svg>
            </button>
          ))}
        </div>
      </Section>

      {!isRoot && (
        <Section title="Branch colour">
          <ColorPicker
            label="Branch colour"
            value={own.color}
            onPick={(color) => store().styleSelection({ color })}
            onReset={() => store().styleSelection({ color: null })}
          />
        </Section>
      )}

      <Section title="Fill">
        <ColorPicker
          label="Fill"
          allowNone
          value={own.fill}
          onPick={(fill) => store().styleSelection({ fill })}
          onReset={() => store().styleSelection({ fill: null })}
        />
      </Section>

      <Section title="Text">
        <div className="frow">
          <span className="frow__label">Size</span>
          <Stepper label="text size" value={effective.fontSize} min={9} max={48} onChange={(fontSize) => store().styleSelection({ fontSize })} />
        </div>
        <div className="frow">
          <span className="frow__label">Style</span>
          <div className="toggles" role="group" aria-label="Text style">
            <button type="button" className={`btn btn--icon btn--ghost ${own.bold ? 'btn--on' : ''}`} aria-pressed={!!own.bold} aria-label="Bold" data-tip="Bold · Ctrl B" onClick={() => store().styleSelection({ bold: !own.bold })}>
              <Bold size={15} />
            </button>
            <button type="button" className={`btn btn--icon btn--ghost ${own.italic ? 'btn--on' : ''}`} aria-pressed={!!own.italic} aria-label="Italic" data-tip="Italic · Ctrl I" onClick={() => store().styleSelection({ italic: !own.italic })}>
              <Italic size={15} />
            </button>
            <button type="button" className={`btn btn--icon btn--ghost ${own.underline ? 'btn--on' : ''}`} aria-pressed={!!own.underline} aria-label="Underline" onClick={() => store().styleSelection({ underline: !own.underline })}>
              <Underline size={15} />
            </button>
          </div>
        </div>
        <div className="fsub">
          <span className="frow__label">Colour</span>
          <ColorPicker
            label="Text colour"
            value={own.textColor}
            onPick={(textColor) => store().styleSelection({ textColor })}
            onReset={() => store().styleSelection({ textColor: null })}
          />
        </div>
      </Section>

      <Section title="Border">
        <div className="frow">
          <span className="frow__label">Width</span>
          <Stepper label="border width" value={effective.strokeWidth} min={0} max={8} onChange={(strokeWidth) => store().styleSelection({ strokeWidth })} />
        </div>
        {effective.strokeWidth > 0 && (
          <div className="fsub">
            <ColorPicker label="Border colour" value={own.stroke} onPick={(stroke) => store().styleSelection({ stroke })} />
          </div>
        )}
      </Section>

      <div className="fsec">
        <button type="button" className="btn btn--block" onClick={() => store().clearStyle()} disabled={!hasOverrides}>
          <RotateCcw size={14} /> Reset to theme
        </button>
      </div>
    </>
  )
}

/* ── Topic tab ─────────────────────────────────────────────────── */

function TopicTab({ node }) {
  const store = useStore.getState
  const stop = (e) => e.stopPropagation()

  return (
    <>
      <Section title="Note">
        <textarea
          id="topic-note"
          className="field"
          value={node.note}
          placeholder="Detail that does not belong on the canvas"
          onChange={(e) => store().setNote(node.id, e.target.value)}
          onKeyDown={stop}
          aria-label="Note"
        />
        <label className={`check ${node.note ? '' : 'check--off'}`}>
          <input type="checkbox" checked={!!node.showNoteInline} disabled={!node.note} onChange={() => store().toggleNodeInlineNote(node.id)} />
          <span>Show under the topic on the canvas</span>
        </label>
      </Section>

      <Section title="Link">
        <div className="frow frow--field">
          <input
            className="field"
            type="url"
            inputMode="url"
            value={node.link}
            placeholder="https://"
            onChange={(e) => store().setLink(node.id, e.target.value)}
            onKeyDown={stop}
            spellCheck={false}
            aria-label="Link"
          />
          <a
            className={`btn btn--icon ${node.link ? '' : 'is-disabled'}`}
            href={/^https?:\/\//i.test(node.link) ? node.link : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open link in a new tab"
            aria-disabled={!/^https?:\/\//i.test(node.link)}
          >
            <ExternalLink size={15} />
          </a>
        </div>
      </Section>

      <Section title="Icons">
        {node.icons.length > 0 && (
          <div className="chips fsub--tight">
            {node.icons.map((icon, i) => (
              <span className="chip" key={`${icon}-${i}`}>
                {icon}
                <button type="button" onClick={() => store().toggleIcon(node.id, icon)} aria-label={`Remove ${icon}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <IconPicker active={node.icons} onPick={(icon) => store().toggleIcon(node.id, icon)} />
      </Section>

      {node.parentId && (
        <div className="fsec">
          <button type="button" className="btn btn--block" onClick={() => store().duplicate()}>
            <Copy size={14} /> Duplicate topic
          </button>
        </div>
      )}
    </>
  )
}

function CanvasNoteTab({ note }) {
  const store = useStore.getState
  return (
    <>
      <Section title="Canvas note">
        <textarea
          className="field"
          value={note.text}
          placeholder="Type your note"
          onChange={(e) => store().setCanvasNoteText(note.id, e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Canvas note"
        />
      </Section>
      <div className="fsec">
        <button type="button" className="btn btn--block btn--danger" onClick={() => store().removeCanvasNote(note.id)}>
          <Trash2 size={14} /> Delete note
        </button>
      </div>
    </>
  )
}

/* ── Map tab ───────────────────────────────────────────────────── */

function MapTab({ doc }) {
  const store = useStore.getState
  const theme = getTheme(doc.themeId)

  return (
    <>
      <Section title="Layout">
        <div className="tiles">
          {LAYOUTS.map((layout) => (
            <button key={layout.id} type="button" className="tile" aria-pressed={layout.id === doc.layout} onClick={() => store().setLayout(layout.id)}>
              <span className="tile__art tile__art--glyph"><LayoutGlyph layout={layout.id} size={26} /></span>
              <span className="tile__name">{layout.name}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Theme">
        <div className="tiles">
          {THEMES.map((option) => (
            <button key={option.id} type="button" className="tile" aria-pressed={option.id === theme.id} onClick={() => store().setTheme(option.id)}>
              <span className="tile__art"><ThemeCard theme={option} /></span>
              <span className="tile__name">{option.name}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Connectors">
        <Seg
          role="group"
          label="Connector style"
          options={[{ value: '', label: 'Theme' }, ...CONNECTOR_STYLES.map((c) => ({ value: c.id, label: c.name }))]}
          value={doc.connector ?? ''}
          onChange={(value) => store().setConnector(value || null)}
          className="seg--wrap"
        />
      </Section>

      <Section title="Notes">
        <label className="check">
          <input type="checkbox" checked={!!doc.showAllNotes} onChange={() => store().setShowAllNotes(!doc.showAllNotes)} />
          <span>Show every note under its topic</span>
        </label>
      </Section>
    </>
  )
}

/* ── Panel ─────────────────────────────────────────────────────── */

export default function FormatPanel({ onClose }) {
  const doc = useStore((s) => s.doc)
  const selection = useStore((s) => s.selection)
  const selectedNoteId = useStore((s) => s.selectedNoteId)
  const tab = useStore((s) => s.ui.inspectorTab)

  const nodes = selection.map((id) => doc.nodes[id]).filter(Boolean)
  const primary = nodes[nodes.length - 1] ?? null
  const canvasNote = selectedNoteId ? doc.canvasNotes?.[selectedNoteId] : null

  let body
  if (tab === 'map') body = <MapTab doc={doc} />
  else if (canvasNote) body = <CanvasNoteTab note={canvasNote} />
  else if (tab === 'style') body = nodes.length ? <StyleTab nodes={nodes} doc={doc} /> : <p className="fpanel__empty">Select one or more topics to change how they look.</p>
  else body = primary ? <TopicTab node={primary} /> : <p className="fpanel__empty">Select a topic to add a note, a link or icons.</p>

  return (
    <aside className="panel panel--right" aria-label="Format">
      <div className="panel__head">
        <Seg label="Format" options={TABS} value={tab} onChange={(value) => useStore.getState().setUi({ inspectorTab: value })} className="panel__tabs" />
        <button type="button" className="btn btn--icon btn--ghost" onClick={onClose} aria-label="Close format panel">
          <X size={16} />
        </button>
      </div>
      <div className="panel__body scroll" role="tabpanel">
        {body}
      </div>
    </aside>
  )
}
