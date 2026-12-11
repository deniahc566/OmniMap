/** Every shortcut, grouped, read from the same list the keyboard handler uses. */

import React from 'react'
import { Dialog } from '../ui/Dialog.jsx'
import { editorCommands } from '../../app/commands.js'

export default function ShortcutSheet({ onClose }) {
  const groups = new Map()
  for (const c of editorCommands()) {
    if (!c.keys?.length) continue
    if (!groups.has(c.group)) groups.set(c.group, [])
    groups.get(c.group).push(c)
  }

  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="dialog__body shortcuts">
        {[...groups].map(([group, commands]) => (
          <section key={group} className="shortcuts__group">
            <h3 className="shortcuts__title">{group}</h3>
            <dl className="shortcuts__list">
              {commands.map((c) => (
                <div key={c.id} className="shortcuts__row">
                  <dt>
                    {c.label}
                    {c.hint && <span className="shortcuts__hint"> · {c.hint}</span>}
                  </dt>
                  <dd>{c.keys.map((k) => <kbd key={k}>{k}</kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
