/** Swatches, a custom colour, and a way back to the theme's own colour. */

import React from 'react'
import { PALETTE } from '../core/themes.js'

export default function ColorPicker({ value, onPick, onReset, allowNone = false, resetLabel = 'Theme colour', label }) {
  return (
    <div className="colorpicker">
      <div className="swatches" role="group" aria-label={label}>
        {allowNone && (
          <button type="button" className="swatch swatch--none" aria-pressed={value === 'none'} aria-label="No fill" onClick={() => onPick('none')} />
        )}
        {PALETTE.map((color) => (
          <button
            key={color}
            type="button"
            className="swatch"
            style={{ background: color }}
            aria-pressed={value?.toLowerCase() === color}
            aria-label={color}
            onClick={() => onPick(color)}
          />
        ))}
        <label className="swatch swatch--custom" aria-label="Custom colour" title="Custom colour">
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(value ?? '') ? value : '#1a4be0'}
            onChange={(e) => onPick(e.target.value)}
          />
        </label>
      </div>
      {onReset && (
        <button type="button" className="btn btn--ghost colorpicker__reset" onClick={onReset} disabled={!value}>
          {resetLabel}
        </button>
      )}
    </div>
  )
}
