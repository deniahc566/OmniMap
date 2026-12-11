/**
 * PDF export.
 *
 * Writes the PDF by hand rather than pulling in a PDF library. A single-page
 * document with one embedded JPEG is a small, well-specified format, and doing
 * it directly keeps the app dependency-free and offline.
 *
 * Why a raster page rather than vector text: vector PDF text needs an embedded
 * font, and the standard PDF fonts cover neither Vietnamese diacritics nor the
 * emoji used as topic icons. Rasterising the map the browser already drew means
 * every glyph comes out exactly as it appears on screen. Scale is chosen so the
 * page still prints at roughly 200+ DPI.
 */

import { rasterize } from './exportImage.jsx'
import { planPage } from './pdfPlan.js'

export { PAGE_SIZES, planPage } from './pdfPlan.js'
import { downloadBlob, safeFilename } from './files.js'

/* ── Byte assembly ─────────────────────────────────────────────── */

class PdfWriter {
  constructor() {
    this.parts = []
    this.length = 0
    this.offsets = []
  }

  write(data) {
    const bytes = typeof data === 'string'
      ? Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff) // latin1: 1 char = 1 byte
      : data
    this.parts.push(bytes)
    this.length += bytes.length
  }

  /** Record where object `n` begins, then write its body. */
  object(n, body) {
    this.offsets[n] = this.length
    this.write(`${n} 0 obj\n`)
    this.write(body)
    this.write('\nendobj\n')
  }

  /** A stream object whose payload is raw bytes (the JPEG). */
  streamObject(n, dict, bytes) {
    this.offsets[n] = this.length
    this.write(`${n} 0 obj\n<<${dict}/Length ${bytes.length}>>\nstream\n`)
    this.write(bytes)
    this.write('\nendstream\nendobj\n')
  }

  toBlob(rootRef, infoRef, count) {
    const xrefAt = this.length
    let table = `xref\n0 ${count + 1}\n0000000000 65535 f \n`
    for (let n = 1; n <= count; n++) {
      table += `${String(this.offsets[n] ?? 0).padStart(10, '0')} 00000 n \n`
    }
    this.write(table)
    this.write(
      `trailer\n<</Size ${count + 1}/Root ${rootRef} 0 R/Info ${infoRef} 0 R>>\n` +
      `startxref\n${xrefAt}\n%%EOF\n`
    )
    return new Blob(this.parts, { type: 'application/pdf' })
  }
}

/**
 * Encode a PDF text string.
 *
 * Plain ASCII goes in as a literal string; anything else — Vietnamese
 * diacritics, emoji — becomes a UTF-16BE hex string, which is the only way a
 * PDF string can carry them.
 */
function pdfString(text) {
  const value = String(text ?? '')
  if (/^[\x20-\x7e]*$/.test(value)) {
    return `(${value.replace(/[\\()]/g, (c) => `\\${c}`)})`
  }

  const units = [0xfeff] // byte order mark
  for (const char of value) {
    const code = char.codePointAt(0)
    if (code > 0xffff) {
      const offset = code - 0x10000
      units.push(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff))
    } else {
      units.push(code)
    }
  }

  const hex = units.map((u) => u.toString(16).padStart(4, '0')).join('')
  return `<${hex}>`
}

const pdfDate = (date) => {
  const p = (n) => String(n).padStart(2, '0')
  return `(D:${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}` +
    `${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())})`
}

/* ── Page geometry ─────────────────────────────────────────────── */


/* ── Build ─────────────────────────────────────────────────────── */

/**
 * Render a document to PDF bytes.
 *
 * @returns {Promise<{blob: Blob, page: object, pixels: {width, height}}>}
 */
export async function buildPdf(doc, {
  pageSize = 'fit',
  orientation = 'landscape',
  margin = 36,
  scale = 3,
  quality = 0.94,
} = {}) {
  // `width`/`height` are the map's CSS pixels; the canvas may be capped to a
  // lower scale for very large maps, so never derive them from canvas.width.
  const { canvas, width, height } = await rasterize(doc, { scale, transparent: false })

  const jpegBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!jpegBlob) throw new Error('The map could not be encoded as an image')
  const jpeg = new Uint8Array(await jpegBlob.arrayBuffer())

  const page = planPage({ imageWidth: width, imageHeight: height, pageSize, orientation, margin })

  const round = (n) => Number(n.toFixed(2))
  const writer = new PdfWriter()

  // Binary comment on line 2 marks the file as containing 8-bit data.
  writer.write('%PDF-1.4\n')
  writer.write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))

  writer.object(1, '<</Type/Catalog/Pages 2 0 R>>')
  writer.object(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>')
  writer.object(3,
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${round(page.pageWidth)} ${round(page.pageHeight)}]` +
    '/Resources<</XObject<</Im0 4 0 R>>/ProcSet[/PDF/ImageC]>>/Contents 5 0 R>>'
  )

  writer.streamObject(4,
    '/Type/XObject/Subtype/Image' +
    `/Width ${canvas.width}/Height ${canvas.height}` +
    '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode',
    jpeg
  )

  // PDF puts the origin bottom-left; `cm` scales the unit square to the image box.
  const content =
    `q\n${round(page.drawWidth)} 0 0 ${round(page.drawHeight)} ${round(page.x)} ${round(page.y)} cm\n/Im0 Do\nQ\n`
  writer.streamObject(5, '', Uint8Array.from(content, (c) => c.charCodeAt(0)))

  writer.object(6,
    `<</Title ${pdfString(doc.title)}/Producer ${pdfString('OmniMap')}` +
    `/Creator ${pdfString('OmniMap')}/CreationDate ${pdfDate(new Date())}>>`
  )

  return {
    blob: writer.toBlob(1, 6, 6),
    page,
    pixels: { width: canvas.width, height: canvas.height },
  }
}

export async function exportPdf(doc, options = {}) {
  const { blob } = await buildPdf(doc, options)
  downloadBlob(blob, safeFilename(doc.title, 'pdf'))
  return blob.size
}