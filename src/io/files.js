/**
 * Files in and out of the browser: downloads, and picking files to import.
 * Maps themselves live on the server (or in IndexedDB), not on disk.
 */

/** Strip characters Windows will not accept in a filename. */
export function safeFilename(name, extension) {
  const base = String(name || 'mindmap').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'mindmap'
  return `${base}.${extension}`
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Give the download a moment to start before releasing the object URL.
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** Prompt for one or more text files; resolves to [{ name, text }] (empty if cancelled). */
export function pickTextFiles(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = true
    input.onchange = async () => {
      const files = [...(input.files ?? [])]
      resolve(await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))))
    }
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}
