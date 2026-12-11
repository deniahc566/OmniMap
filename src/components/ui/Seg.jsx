/**
 * Segmented control. One indicator slides to the chosen option by transform;
 * the labels never move.
 */

import React, { useLayoutEffect, useRef, useState } from 'react'

export function Seg({ options, value, onChange, label, role = 'tablist', className = '' }) {
  const ref = useRef(null)
  const [ind, setInd] = useState(null)

  useLayoutEffect(() => {
    const root = ref.current
    const el = root?.querySelector(`[data-value="${CSS.escape(String(value))}"]`)
    if (!el) return setInd(null)
    setInd({ x: el.offsetLeft, w: el.offsetWidth })
  }, [value, options.length])

  const isTabs = role === 'tablist'

  return (
    <div ref={ref} className={`seg ${className}`} role={isTabs ? 'tablist' : 'group'} aria-label={label}>
      {ind && <span className="seg__ind" style={{ width: ind.w, transform: `translateX(${ind.x}px)` }} aria-hidden="true" />}
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="seg__btn"
          data-value={option.value}
          role={isTabs ? 'tab' : undefined}
          aria-selected={isTabs ? option.value === value : undefined}
          aria-pressed={isTabs ? undefined : option.value === value}
          onClick={() => onChange(option.value)}
          title={option.title}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}
