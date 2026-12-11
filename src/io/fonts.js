/**
 * The map font, on screen and in exports.
 *
 * On screen: topics are measured on a canvas before they are drawn, so the
 * measurements must wait for Inter to load, and are thrown away whenever a
 * new part of it arrives (the Vietnamese subset loads on first use).
 *
 * In exports: a PNG or PDF is drawn from an SVG inside an <img>, which cannot
 * see the page's fonts. The SVG carries the Inter subsets the map actually
 * uses as data URIs, so the picture matches the canvas glyph for glyph.
 */

import latin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'
import latinExt from '@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2?url'
import vietnamese from '@fontsource-variable/inter/files/inter-vietnamese-wght-normal.woff2?url'
import cyrillic from '@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2?url'
import cyrillicExt from '@fontsource-variable/inter/files/inter-cyrillic-ext-wght-normal.woff2?url'
import greek from '@fontsource-variable/inter/files/inter-greek-wght-normal.woff2?url'
import { clearMeasureCache } from '../core/measure.js'
import { invalidateLayout } from '../core/layout.js'
import { useStore } from '../store/useStore.js'

const SUBSETS = [
  { url: latin, test: () => true, range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { url: latinExt, test: (t) => /[Ā-˿ᴀ-ᶿḀ-ỿ₠-⃀Ⱡ-Ɀ꜠-ꟿ]/.test(t), range: 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' },
  { url: vietnamese, test: (t) => /[ĂăĐđĨĩŨũƠơƯưẠ-ỹ₫]/.test(t), range: 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB' },
  { url: cyrillic, test: (t) => /[Ѐ-џҐґҰұ]/.test(t), range: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116' },
  { url: cyrillicExt, test: (t) => /[Ѡ-ԯꙀ-ꚟ]/.test(t), range: 'U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F' },
  { url: greek, test: (t) => /[Ͱ-Ͽ]/.test(t), range: 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF' },
]

const cache = new Map()

async function asDataUri(url) {
  if (cache.has(url)) return cache.get(url)
  const promise = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error('font')
      return res.blob()
    })
    .then((blob) => new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(new Blob([blob], { type: 'font/woff2' }))
    }))
  cache.set(url, promise)
  promise.catch(() => cache.delete(url))
  return promise
}

/** All the text a map draws, to decide which subsets an export needs. */
export function docText(doc) {
  let text = doc.title ?? ''
  for (const node of Object.values(doc.nodes)) text += node.text + node.note
  for (const note of Object.values(doc.canvasNotes ?? {})) text += note.text
  return text
}

/** @font-face rules for an export, with the needed subsets inlined. Never throws. */
export async function exportFontCss(doc) {
  const text = docText(doc)
  const rules = []
  for (const subset of SUBSETS) {
    if (!subset.test(text)) continue
    try {
      const uri = await asDataUri(subset.url)
      rules.push(
        `@font-face{font-family:"Inter Variable";font-style:normal;font-weight:100 900;` +
        `src:url(${uri}) format("woff2");unicode-range:${subset.range};}`
      )
    } catch {
      // Without the file the export falls back to a system font; still usable.
    }
  }
  return rules.join('')
}

/* ── On screen ─────────────────────────────────────────────────── */

function remeasure() {
  clearMeasureCache()
  invalidateLayout()
  useStore.getState().bumpLayout()
}

let timer = null

/**
 * Wait (briefly) for the map font, then keep measurements honest as more of
 * it loads. Resolves either way: a slow font must not block the app.
 */
export function prepareMapFont() {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve()

  document.fonts.addEventListener?.('loadingdone', () => {
    clearTimeout(timer)
    timer = setTimeout(remeasure, 30)
  })

  const sample = 'Aa Ăă Đđ Ơơ Ưư ẠạẾếỮữ'
  const loads = Promise.all([
    document.fonts.load('400 16px "Inter Variable"', sample),
    document.fonts.load('650 16px "Inter Variable"', sample),
  ]).catch(() => {})
  const timeout = new Promise((resolve) => setTimeout(resolve, 1500))
  return Promise.race([loads, timeout]).then(remeasure)
}
