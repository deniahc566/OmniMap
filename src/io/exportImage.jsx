/**
 * SVG and PNG export.
 *
 * The map is rendered by the very same <MapScene> the canvas uses, through
 * renderToStaticMarkup, so an export can never drift from what is on screen.
 * This module (and react-dom/server with it) loads only when someone exports.
 */

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import MapScene from '../components/MapScene.jsx'
import { computeLayout } from '../core/layout.js'
import { downloadBlob, safeFilename } from './files.js'
import { exportFontCss } from './fonts.js'

const PADDING = 56

/** Pixel size an export will have, without rendering anything. */
export function mapPixelSize(doc, { padding = PADDING } = {}) {
  const { bounds } = computeLayout(doc, { forceShowAll: true })
  return { width: Math.ceil(bounds.width + padding * 2), height: Math.ceil(bounds.height + padding * 2) }
}

/** Serialise a document to a standalone SVG string, with its font embedded. */
export async function buildSvg(doc, { padding = PADDING, transparent = false } = {}) {
  // Exports always show every note, whatever the on-screen toggle says.
  const layout = computeLayout(doc, { forceShowAll: true })
  const { bounds, theme } = layout

  const width = Math.ceil(bounds.width + padding * 2)
  const height = Math.ceil(bounds.height + padding * 2)
  const minX = Math.floor(bounds.minX - padding)
  const minY = Math.floor(bounds.minY - padding)

  const scene = renderToStaticMarkup(<MapScene layout={layout} interactive={false} selection={[]} matches={null} />)
  const fonts = await exportFontCss(doc)

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"`,
    ` width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">`,
    fonts ? `<defs><style>${fonts}</style></defs>` : '',
    transparent ? '' : `<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${theme.canvas}"/>`,
    scene,
    '</svg>',
  ].join('')
}

export async function exportSvg(doc) {
  const svg = await buildSvg(doc)
  downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), safeFilename(doc.title, 'svg'))
}

/** Longest side of the raster, so a huge map cannot exhaust memory. */
const MAX_RASTER_EDGE = 8000

/**
 * Rasterise the map onto a canvas. Shared by PNG and PDF.
 *
 * @returns {Promise<{canvas, width, height, scale}>} width/height in CSS px
 */
export async function rasterize(doc, { scale = 2, transparent = false } = {}) {
  const svg = await buildSvg(doc, { transparent })
  const match = svg.match(/width="(\d+)" height="(\d+)"/)
  const width = Number(match?.[1] ?? 1200)
  const height = Number(match?.[2] ?? 800)
  const effective = Math.max(0.25, Math.min(scale, MAX_RASTER_EDGE / Math.max(width, height)))

  // A data URI rather than a blob URL: browsers disagree on whether a
  // blob-backed SVG taints the canvas, and a tainted canvas cannot be saved.
  const image = new Image()
  image.decoding = 'async'
  await new Promise((resolve, reject) => {
    image.onload = resolve
    image.onerror = () => reject(new Error('The map could not be drawn as an image'))
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
  // Fonts inside an SVG image can finish a beat after onload.
  await image.decode?.().catch(() => {})

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * effective)
  canvas.height = Math.round(height * effective)
  const ctx = canvas.getContext('2d')
  if (!transparent) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.setTransform(effective, 0, 0, effective, 0, 0)
  ctx.drawImage(image, 0, 0, width, height)
  return { canvas, width, height, scale: effective }
}

export async function exportPng(doc, { scale = 2, transparent = false } = {}) {
  const { canvas } = await rasterize(doc, { scale, transparent })
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The image could not be encoded')
  downloadBlob(blob, safeFilename(doc.title, 'png'))
}
