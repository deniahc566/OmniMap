/**
 * Interface preferences that belong to this device, not to a map: light or
 * dark, and which panels are open. Kept in localStorage.
 */

import { create } from 'zustand'

const KEY = 'omnimap:prefs'

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches

export const usePrefs = create((set, get) => ({
  /** 'system' | 'light' | 'dark' */
  appearance: 'system',
  outlineOpen: false,
  ...read(),

  set: (patch) => {
    set(patch)
    const { appearance, outlineOpen } = get()
    try { localStorage.setItem(KEY, JSON.stringify({ appearance, outlineOpen })) } catch { /* private mode */ }
    applyAppearance()
  },
}))

export function resolvedAppearance() {
  const { appearance } = usePrefs.getState()
  return appearance === 'system' ? (systemDark() ? 'dark' : 'light') : appearance
}

export function applyAppearance() {
  const value = resolvedAppearance()
  document.documentElement.dataset.appearance = value
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', value === 'dark' ? '#0f1012' : '#ffffff')
}

if (typeof window !== 'undefined') {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyAppearance)
}
