/**
 * PDF page geometry, kept apart from the PDF writer so the export dialog can
 * show sizes without loading the renderer.
 */

/* ── Page sizes, in PostScript points (1pt = 1/72") ────────────── */

export const PAGE_SIZES = {
  fit: { name: 'Fit to map', width: 0, height: 0 },
  a4: { name: 'A4', width: 595.28, height: 841.89 },
  letter: { name: 'Letter', width: 612, height: 792 },
  a3: { name: 'A3', width: 841.89, height: 1190.55 },
}

const CSS_PX_TO_PT = 72 / 96

/**
 * Work out the page box and where the image sits on it.
 *
 * `fit` sizes the page to the map so nothing is wasted. A fixed size fits the
 * map inside the margins, preserving aspect ratio and centring it — and never
 * scales a small map up past its natural size.
 */
export function planPage({ imageWidth, imageHeight, pageSize = 'fit', orientation = 'landscape', margin = 36 }) {
  const natural = {
    width: imageWidth * CSS_PX_TO_PT,
    height: imageHeight * CSS_PX_TO_PT,
  }

  if (pageSize === 'fit') {
    return {
      pageWidth: natural.width + margin * 2,
      pageHeight: natural.height + margin * 2,
      drawWidth: natural.width,
      drawHeight: natural.height,
      x: margin,
      y: margin,
    }
  }

  const size = PAGE_SIZES[pageSize] ?? PAGE_SIZES.a4
  const landscape = orientation === 'landscape'
  const pageWidth = landscape ? size.height : size.width
  const pageHeight = landscape ? size.width : size.height

  const available = { width: pageWidth - margin * 2, height: pageHeight - margin * 2 }
  const scale = Math.min(available.width / natural.width, available.height / natural.height, 1)

  const drawWidth = natural.width * scale
  const drawHeight = natural.height * scale

  return {
    pageWidth,
    pageHeight,
    drawWidth,
    drawHeight,
    x: (pageWidth - drawWidth) / 2,
    y: (pageHeight - drawHeight) / 2,
  }
}
