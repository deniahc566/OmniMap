/**
 * The library: every map as a card with a picture of its shape, a filter,
 * layout templates to start from, and import by button or by dropping files
 * anywhere on the page.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Upload, Search, MoreHorizontal, Pencil, Copy, Download, Trash2, ExternalLink, Sun, Moon, LogOut, ChevronDown } from 'lucide-react'
import { repo } from '../io/repo.js'
import { navigate, EDIT_ROOT_KEY } from '../app/router.js'
import { usePrefs, resolvedAppearance } from '../app/prefs.js'
import { useStore } from '../store/useStore.js'
import { createMap, afterClose } from '../store/sync.js'
import { thumbs } from '../io/thumbs.js'
import { drawThumb } from '../io/thumbGen.js'
import { onServerEvent } from '../io/live.js'
import { readMapFiles, pickMapFiles } from '../io/exporters.js'
import { downloadBlob, safeFilename } from '../io/files.js'
import { TEMPLATES, docFromTemplate } from '../core/templates.js'
import { createSampleDoc } from '../core/sample.js'
import { sanitizeDoc } from '../core/model.js'
import { newDocId } from '../core/ids.js'
import { fold } from '../core/text.js'
import { getTheme } from '../core/themes.js'
import { timeAgo, plural } from '../app/format.js'
import { Silhouette } from '../components/Silhouette.jsx'
import { LayoutGlyph } from '../components/Previews.jsx'
import { BrandMark } from '../components/ui/BrandMark.jsx'
import { Popover, MenuItem, MenuSep } from '../components/ui/Popover.jsx'


const notify = (...args) => useStore.getState().notify(...args)

/* ── Thumbnails, fetched when a card scrolls into view ─────────── */

function useThumb(id, rev, ref) {
  const [thumb, setThumb] = useState(() => thumbs.get(id) ?? null)

  useEffect(() => {
    if (thumbs.has(id)) { setThumb(thumbs.get(id)); return }
    const el = ref.current
    if (!el) return
    let live = true
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      repo.thumb(id)
        // No picture yet (made by Claude, or imported on the server): draw one here.
        .then((data) => data ?? drawThumb(id))
        .then((data) => {
          thumbs.set(id, data)
          if (live) setThumb(data ?? null)
        })
        .catch(() => {})
    }, { rootMargin: '200px' })
    observer.observe(el)
    return () => { live = false; observer.disconnect() }
  }, [id, rev, ref])

  return thumb
}

/* ── One card ──────────────────────────────────────────────────── */

function MapCard({ map, onRename, onDuplicate, onDelete, onDownload }) {
  const frameRef = useRef(null)
  const thumb = useThumb(map.id, map.rev, frameRef)
  const [renaming, setRenaming] = useState(false)
  const theme = getTheme(map.themeId)
  const href = `/m/${map.id}`

  return (
    <article className="mapcard">
      <a
        className="mapcard__link"
        href={href}
        onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); navigate(href) } }}
        aria-label={`${map.title}, ${plural(map.nodeCount, 'topic')}, edited ${timeAgo(map.updatedAt)}`}
      >
        <div className="mapcard__frame" ref={frameRef} style={{ background: thumb?.bg ?? theme.canvas }}>
          {thumb ? (
            <Silhouette data={thumb} padding={28} className="mapcard__art" />
          ) : (
            <span className="mapcard__placeholder" aria-hidden="true"><LayoutGlyph layout={map.layout} size={30} /></span>
          )}
        </div>
      </a>
      <div className="mapcard__body">
        {renaming ? (
          <input
            className="field field--content mapcard__rename"
            defaultValue={map.title}
            autoFocus
            aria-label="Map title"
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => { setRenaming(false); onRename(map, e.currentTarget.value) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') { e.currentTarget.value = map.title; e.currentTarget.blur() }
            }}
          />
        ) : (
          <h3 className="mapcard__title">{map.title}</h3>
        )}
        <p className="mapcard__meta">
          <span>{plural(map.nodeCount, 'topic')}</span>
          <span aria-hidden="true">·</span>
          <span>{timeAgo(map.updatedAt)}</span>
        </p>
        <Popover
          className="mapcard__menu"
          align="right"
          width={200}
          label={`${map.title} actions`}
          trigger={({ toggle, props }) => (
            <button type="button" className="btn btn--icon btn--ghost" onClick={toggle} aria-label={`Actions for ${map.title}`} {...props}>
              <MoreHorizontal size={17} />
            </button>
          )}
        >
          <MenuItem icon={<ExternalLink size={16} />} label="Open in new tab" onClick={() => window.open(href, '_blank', 'noopener')} />
          <MenuItem icon={<Pencil size={16} />} label="Rename" onClick={() => setRenaming(true)} />
          <MenuItem icon={<Copy size={16} />} label="Duplicate" onClick={() => onDuplicate(map)} />
          <MenuItem icon={<Download size={16} />} label="Download .json" onClick={() => onDownload(map)} />
          <MenuSep />
          <MenuItem icon={<Trash2 size={16} />} label="Delete" danger onClick={() => onDelete(map)} />
        </Popover>
      </div>
    </article>
  )
}

/* ── Page ──────────────────────────────────────────────────────── */

export default function Library({ auth, onSignOut }) {
  const [maps, setMaps] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [dragging, setDragging] = useState(false)
  const filterRef = useRef(null)
  const appearance = usePrefs((s) => s.appearance)
  void appearance

  const refresh = useCallback(async () => {
    // Coming back from a map: wait for its last save, so the card is current.
    await afterClose()
    return repo.list()
      .then((list) => { setMaps(list); setError('') })
      .catch((err) => {
        if (err?.status === 401) onSignOut?.({ expired: true })
        else setError('Your maps could not be loaded. Check that the OmniMap server is running, then reload.')
      })
  }, [onSignOut])

  useEffect(() => {
    document.title = 'OmniMap'
    refresh()
  }, [refresh])

  // Follow changes made elsewhere: another tab, another device, or Claude.
  useEffect(() => {
    let timer = null
    const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 250) }
    const stop = onServerEvent((event) => {
      if (event.type === 'saved' && event.by) {
        // Claude's saves carry no picture: draw it, then show the new card.
        drawThumb(event.id).catch(() => {}).finally(soon)
        return
      }
      if (event.type === 'saved') thumbs.drop(event.id)
      soon()
    })
    return () => { stop(); clearTimeout(timer) }
  }, [refresh])

  // "/" jumps to the filter, as in the editor's search.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) {
        e.preventDefault()
        filterRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const shown = useMemo(() => {
    if (!maps) return []
    const q = fold(query.trim())
    return q ? maps.filter((m) => fold(m.title).includes(q)) : maps
  }, [maps, query])

  /* ── Actions ─────────────────────────────────────────────── */

  const start = async (doc, { editRoot = true } = {}) => {
    // A new map matches the interface: dark gets the dark theme.
    if (resolvedAppearance() === 'dark' && doc.themeId === 'ink') doc = { ...doc, themeId: 'midnight' }
    try {
      const id = await createMap(doc)
      if (editRoot) sessionStorage.setItem(EDIT_ROOT_KEY, id)
      navigate(`/m/${id}`)
    } catch (err) {
      notify(err?.message || 'The map could not be created', 'error')
    }
  }

  const importDocs = async (files) => {
    if (!files.length) return
    const { docs, failed } = await readMapFiles(files)
    let created = 0
    let lastId = null
    for (const doc of docs) {
      const copy = { ...doc, id: newDocId(), updatedAt: Date.now() }
      try {
        lastId = await createMap(copy)
        created += 1
      } catch {
        failed.push(doc.title)
      }
    }
    if (created === 1 && !failed.length) {
      navigate(`/m/${lastId}`)
      return
    }
    await refresh()
    if (failed.length) notify(`Imported ${created}; ${failed.length} could not be read`, 'error')
    else if (created) notify(`Imported ${plural(created, 'map')}`)
  }

  const onImport = async () => importDocs(await pickMapFiles())

  const onRename = async (map, title) => {
    const clean = title.trim()
    if (!clean || clean === map.title) return
    try {
      const record = await repo.load(map.id)
      const doc = { ...record.doc, title: clean, updatedAt: Date.now() }
      await repo.save(map.id, { doc, baseRev: record.rev })
      refresh()
    } catch (err) {
      notify(err?.status === 409 ? 'The map was saving elsewhere. Try again.' : 'The map could not be renamed', 'error')
    }
  }

  const onDuplicate = async (map) => {
    try {
      const record = await repo.load(map.id)
      const doc = sanitizeDoc(record.doc)
      const copy = { ...doc, id: newDocId(), title: `${doc.title} copy`, createdAt: Date.now(), updatedAt: Date.now() }
      await createMap(copy)
      await refresh()
      notify(`Duplicated ${map.title}`)
    } catch {
      notify('The map could not be duplicated', 'error')
    }
  }

  const onDownload = async (map) => {
    try {
      const record = await repo.load(map.id)
      downloadBlob(new Blob([JSON.stringify(record.doc, null, 2)], { type: 'application/json' }), safeFilename(map.title, 'json'))
    } catch {
      notify('The map could not be downloaded', 'error')
    }
  }

  const onDelete = async (map) => {
    try {
      await repo.remove(map.id)
      setMaps((list) => list.filter((m) => m.id !== map.id))
      notify(`Deleted ${map.title}`, 'info', {
        label: 'Undo',
        run: async () => {
          await repo.restore(map.id).catch(() => notify('The map could not be restored', 'error'))
          refresh()
        },
      })
    } catch {
      notify('The map could not be deleted', 'error')
    }
  }

  /* ── Drop files anywhere ─────────────────────────────────── */

  useEffect(() => {
    let depth = 0
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files')
    const enter = (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth += 1; setDragging(true) }
    const over = (e) => { if (hasFiles(e)) e.preventDefault() }
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragging(false) }
    const drop = (e) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      importDocs([...e.dataTransfer.files])
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const dark = resolvedAppearance() === 'dark'
  const count = maps?.length ?? 0
  const where = repo.mode === 'server' ? 'on this server' : 'in this browser'

  return (
    <div className="library">
      <a className="skip-link" href="#maps">Skip to your maps</a>
      <header className="libbar">
        <div className="wrap libbar__inner">
          <a className="brand" href="/" onClick={(e) => e.preventDefault()} aria-label="OmniMap">
            <BrandMark />
            OmniMap
          </a>
          <div className="libbar__actions">
            <button
              type="button"
              className="btn btn--icon btn--ghost"
              onClick={() => usePrefs.getState().set({ appearance: dark ? 'light' : 'dark' })}
              aria-label={dark ? 'Switch to light interface' : 'Switch to dark interface'}
              data-tip={dark ? 'Light' : 'Dark'}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            {auth && (
              <button type="button" className="btn btn--ghost" onClick={() => onSignOut()}>
                <LogOut size={15} /> Sign out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="library__main scroll" id="maps">
        <div className="wrap">
          <section className="libhead" aria-labelledby="lib-title">
            <div className="libhead__text enter">
              <h1 id="lib-title" className="libhead__title">Your maps</h1>
              <p className="libhead__sub">
                {maps ? (count ? `${plural(count, 'map')}, kept ${where}` : `Kept ${where}`) : 'Loading…'}
              </p>
            </div>
            <div className="libhead__tools enter enter--2">
              <label className="search-field libhead__filter">
                <Search size={15} />
                <input
                  ref={filterRef}
                  className="field field--content"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by title"
                  aria-label="Filter maps by title"
                  type="search"
                />
                <kbd aria-hidden="true">/</kbd>
              </label>
              <button type="button" className="btn btn--lg" onClick={onImport}>
                <Upload size={16} /> Import
              </button>
              <div className="split">
                <button type="button" className="btn btn--primary btn--lg" onClick={() => start(docFromTemplate('mindmap'))}>
                  <Plus size={17} /> New map
                </button>
                <Popover
                  align="right"
                  width={260}
                  label="Start from a layout"
                  trigger={({ toggle, props }) => (
                    <button type="button" className="btn btn--primary btn--lg" onClick={toggle} aria-label="Start from a layout" {...props}>
                      <ChevronDown size={16} />
                    </button>
                  )}
                >
                  {TEMPLATES.map((t) => (
                    <MenuItem key={t.id} icon={<LayoutGlyph layout={t.id} />} label={t.name} hint={null} onClick={() => start(docFromTemplate(t.id))} />
                  ))}
                </Popover>
              </div>
            </div>
          </section>

          <section className="templates enter enter--3" aria-label="Start from a layout">
            {TEMPLATES.map((t) => (
              <button key={t.id} type="button" className="template" onClick={() => start(docFromTemplate(t.id))}>
                <span className="template__art"><LayoutGlyph layout={t.id} size={34} /></span>
                <span className="template__text">
                  <span className="template__name">{t.name}</span>
                  <span className="template__desc">{t.description}</span>
                </span>
              </button>
            ))}
          </section>

          {error && <p className="libnote libnote--error" role="alert">{error}</p>}

          {maps === null && !error && (
            <div className="grid" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="mapcard mapcard--ghost" />)}
            </div>
          )}

          {maps && maps.length === 0 && (
            <div className="empty enter enter--3">
              <h2 className="empty__title">No maps yet</h2>
              <p className="empty__text">
                Start from a layout above, drop <span className="mono">.json</span>, <span className="mono">.md</span> or{' '}
                <span className="mono">.opml</span> files anywhere on this page, or open the sample map to look around.
              </p>
              <button type="button" className="btn btn--lg" onClick={() => start(createSampleDoc(), { editRoot: false })}>
                Open the sample map
              </button>
            </div>
          )}

          {maps && maps.length > 0 && (
            <>
              <h2 className="sr-only">All maps</h2>
              {shown.length === 0 ? (
                <p className="libnote">No map titles match “{query}”.</p>
              ) : (
                <div className="grid enter enter--3">
                  {shown.map((map) => (
                    <MapCard key={map.id} map={map} onRename={onRename} onDuplicate={onDuplicate} onDelete={onDelete} onDownload={onDownload} />
                  ))}
                </div>
              )}
            </>
          )}

          <p className="libfoot">
            {repo.mode === 'server'
              ? 'Maps are plain JSON files in the server’s data folder; back that folder up and you have everything.'
              : 'Maps are kept in this browser only. Run the OmniMap server to keep them on your own machine and open them anywhere.'}
          </p>
        </div>
      </main>

      {dragging && (
        <div className="dropzone" aria-hidden="true">
          <div className="dropzone__inner">
            <Upload size={22} />
            Drop to import maps
          </div>
        </div>
      )}
    </div>
  )
}
