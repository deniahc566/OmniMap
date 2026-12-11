/**
 * Emoji tag picker. Icons are stored on the topic as plain strings, so they
 * survive JSON, Markdown and OPML round trips without special cases.
 */

import React, { useState } from 'react'
import { Seg } from './ui/Seg.jsx'

const GROUPS = [
  { name: 'Status', icons: ['✅', '❌', '⏳', '🚧', '⭐', '🔥', '⚠️', '❓', '❗', '🎯', '📌', '🏁', '🔒', '🔑', '💡', '🧩'] },
  { name: 'Priority', icons: ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '🔴', '🟠', '🟡', '🟢', '🔵', '⚫', '⚪', '⬆️', '⬇️', '➡️', '🔁'] },
  { name: 'Work', icons: ['📅', '📊', '📈', '📉', '💰', '📝', '📎', '📂', '💼', '🧪', '🔧', '⚙️', '🖥️', '📱', '🌐', '📣'] },
  { name: 'People', icons: ['👤', '👥', '🙂', '😀', '😐', '🙁', '👍', '👎', '🤝', '🧠', '👀', '💬', '❤️', '🎉', '☕', '🚀'] },
]

export default function IconPicker({ onPick, active = [] }) {
  const [group, setGroup] = useState(0)
  return (
    <div className="iconpicker">
      <Seg
        label="Icon group"
        options={GROUPS.map((g, i) => ({ value: i, label: g.name }))}
        value={group}
        onChange={setGroup}
      />
      <div className="iconpicker__grid">
        {GROUPS[group].icons.map((icon) => (
          <button
            key={icon}
            type="button"
            className="iconpicker__btn"
            aria-pressed={active.includes(icon)}
            onClick={() => onPick(icon)}
            aria-label={`${active.includes(icon) ? 'Remove' : 'Add'} ${icon}`}
          >
            {icon}
          </button>
        ))}
      </div>
    </div>
  )
}
