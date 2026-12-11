/**
 * Draw a library picture in the browser. The server cannot measure text, so a
 * map Claude created or changed over MCP (or one imported with the CLI) gets
 * its picture from whichever tab shows the library next.
 */

import { repo } from './repo.js'
import { thumbs } from './thumbs.js'
import { sanitizeDoc } from '../core/model.js'
import { computeLayout } from '../core/layout.js'
import { silhouetteFromLayout } from '../core/silhouette.js'

const pending = new Map()

export function drawThumb(id) {
  if (pending.has(id)) return pending.get(id)
  const job = (async () => {
    const record = await repo.load(id)
    const thumb = silhouetteFromLayout(computeLayout(sanitizeDoc(record.doc)), { maxNodes: 300 })
    await repo.saveThumb(id, thumb).catch(() => {})
    thumbs.set(id, thumb)
    return thumb
  })().finally(() => pending.delete(id))
  pending.set(id, job)
  return job
}
