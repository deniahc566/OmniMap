/**
 * A trigger and a floating panel. Closes on an outside press, on Escape (focus
 * goes back to the trigger) and after a menu item runs. Arrow keys move
 * between menu items.
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'

export function Popover({ trigger, children, placement = 'bottom', align = 'left', width, className = '', label, onOpenChange }) {
  const [open, setOpenState] = useState(false)
  const rootRef = useRef(null)
  const panelRef = useRef(null)
  const id = useId()

  const setOpen = useCallback((value) => {
    setOpenState(value)
    onOpenChange?.(value)
  }, [onOpenChange])

  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        rootRef.current?.querySelector('[aria-haspopup]')?.focus()
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    // Move focus into the menu for keyboard users.
    requestAnimationFrame(() => {
      const first = panelRef.current?.querySelector('[role="menuitem"]:not(:disabled), button:not(:disabled), input')
      if (first && document.activeElement?.closest('.pop') === rootRef.current) first.focus({ preventScroll: true })
    })
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, setOpen])

  const onPanelKeyDown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = [...panelRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)')]
    if (!items.length) return
    e.preventDefault()
    const at = items.indexOf(document.activeElement)
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
    items[next].focus()
  }

  const onPanelClick = (e) => {
    if (e.target.closest('[role="menuitem"]') && !e.target.closest('[data-keep-open]')) setOpen(false)
  }

  const classes = [
    'pop__panel',
    align === 'right' ? 'pop__panel--right' : '',
    align === 'center' ? 'pop__panel--center' : '',
    placement === 'top' ? 'pop__panel--up' : '',
  ].join(' ')

  return (
    <div className={`pop ${className}`} ref={rootRef}>
      {trigger({
        open,
        toggle: () => setOpen(!open),
        props: { 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': open ? id : undefined },
      })}
      {open && (
        <div
          id={id}
          ref={panelRef}
          className={classes}
          style={width ? { width } : undefined}
          role="menu"
          aria-label={label}
          onKeyDown={onPanelKeyDown}
          onClick={onPanelClick}
        >
          {typeof children === 'function' ? children({ close: () => setOpen(false) }) : children}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ icon, label, hint, onClick, disabled, danger, checked, keepOpen }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`menu__item ${danger ? 'menu__item--danger' : ''}`}
      onClick={onClick}
      disabled={disabled}
      data-keep-open={keepOpen ? '' : undefined}
    >
      {icon}
      <span className="menu__label">{label}</span>
      {checked && <Check size={15} className="menu__check" aria-label="Current" />}
      {hint && <span className="menu__hint">{hint}</span>}
    </button>
  )
}

export const MenuSep = () => <div className="menu__sep" role="separator" />
export const MenuHead = ({ children }) => <div className="menu__head">{children}</div>
