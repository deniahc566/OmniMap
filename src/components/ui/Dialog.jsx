/**
 * Modal dialog: traps Tab inside, Escape closes, focus returns to whatever
 * opened it, and the scrim closes it on a press outside.
 */

import React, { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

export function Dialog({ title, onClose, children, footer, wide = false, top = false, labelledBy, className = '', hideTitle = false }) {
  const ref = useRef(null)

  useEffect(() => {
    const opener = document.activeElement
    const el = ref.current
    const first = el?.querySelector('[data-autofocus]') ?? el?.querySelector(FOCUSABLE)
    first?.focus({ preventScroll: true })

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...el.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null)
      if (!items.length) return
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (e.shiftKey && document.activeElement === firstItem) { e.preventDefault(); lastItem.focus() }
      else if (!e.shiftKey && document.activeElement === lastItem) { e.preventDefault(); firstItem.focus() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (opener && document.contains(opener)) opener.focus?.({ preventScroll: true })
    }
  }, [onClose])

  return (
    <div
      className={`dialog-root ${top ? 'dialog-root--top' : ''}`}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={ref}
        className={`dialog ${wide ? 'dialog--wide' : ''} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : title}
        aria-labelledby={labelledBy}
      >
        {!hideTitle && (
          <div className="dialog__head">
            <h2 className="dialog__title">{title}</h2>
            <button type="button" className="btn btn--icon btn--ghost" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>
        )}
        {children}
        {footer && <div className="dialog__foot">{footer}</div>}
      </div>
    </div>
  )
}
