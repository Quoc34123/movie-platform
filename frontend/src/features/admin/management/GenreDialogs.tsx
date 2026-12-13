import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Dialog, ErrorState, Input, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import type { Genre } from '../../../services/catalog'
import { useAdminData } from '../useAdminData'
import { useAdminResource } from '../content/useAdminResource'
import { ambiguousWrite } from '../content/movieModel'
import { genreName, managementError } from './managementModel'
import s from './Management.module.css'
export function GenreEditor({ genre, close, changed }: { genre?: Genre; close: () => void; changed: () => void }) {
  const [name, setName] = useState(genre?.name || ''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false)
  const pending = useRef(false), mounted = useRef(false), { reportFailure } = useAdminData()
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function save(event: FormEvent) {
    event.preventDefault(); if (pending.current || blocked) return
    let value: string
    try { value = genreName(name) } catch (failure) { setError((failure as Error).message); return }
    pending.current = true; setBusy(true); setError('')
    let writing = false
    try {
      if (genre) {
        const latest = await identity.adminGenreUsage(genre.id)
        if (latest.name !== genre.name) { setBlocked(true); setError('This genre changed while you were editing. Close and refresh the list before editing again.'); return }
        writing = true; await identity.adminRenameGenre(genre.id, { name: value })
      } else { writing = true; await identity.adminCreateGenre({ name: value }) }
      if (mounted.current) { changed(); close() }
    } catch (failure) { reportFailure(failure); if (mounted.current) { setError(managementError(failure)); if (writing && ambiguousWrite(failure)) setBlocked(true) } }
    finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  return <Dialog open title={genre ? 'Edit genre' : 'Create genre'} description="Genre names are unique, ignoring case. Slug and description are not supported by the current catalog contract." closeDisabled={busy} onOpenChange={open => { if (!open) close() }}><form onSubmit={event => void save(event)} className={s.form}>
    <Input label="Genre name" autoFocus required maxLength={120} value={name} disabled={busy || blocked} onChange={event => setName(event.target.value)} hint="1 to 60 characters" />
    {error && <p role="alert" className={s.error}>{error}</p>}{blocked && <p>Check the current list before repeating a save. The server may already have applied the change.</p>}
    <div className={s.actions}><Button variant="secondary" disabled={busy} onClick={() => { if (blocked) changed(); close() }}>{blocked ? 'Check genre list' : 'Cancel'}</Button><Button type="submit" loading={busy} disabled={blocked}>Save genre</Button></div>
  </form></Dialog>
}
export function GenreDelete({ genre, close, changed }: { genre: Genre; close: () => void; changed: () => void }) {
  const read = useCallback((signal: AbortSignal) => identity.adminGenreUsage(genre.id, signal), [genre.id]), resource = useAdminResource(`genre-delete:${genre.id}`, read)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), pending = useRef(false), mounted = useRef(false), { reportFailure } = useAdminData()
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function remove() {
    if (pending.current || blocked || !resource.data || resource.data.associatedContentCount > 0) return
    pending.current = true; setBusy(true); setError(''); let writing = false
    try {
      const current = await identity.adminGenreUsage(genre.id)
      if (current.name !== resource.data.name) { setBlocked(true); setError('This genre changed. Check the current list before deleting.'); return }
      if (current.associatedContentCount > 0) { setError('Remove associated content assignments before deleting this genre.'); resource.reload(); return }
      writing = true; await identity.adminDeleteGenre(genre.id)
      if (mounted.current) { changed(); close() }
    } catch (failure) { reportFailure(failure); if (mounted.current) { setError(managementError(failure)); if (writing && ambiguousWrite(failure)) setBlocked(true); else resource.reload() } }
    finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  return <Dialog open title="Delete genre" closeDisabled={busy} onOpenChange={open => { if (!open) close() }}><div className={s.form}>
    {resource.loading ? <Skeleton height="5rem" /> : resource.error ? <ErrorState description={resource.error} onRetry={resource.reload} /> : resource.data && <><p>Delete <strong>{resource.data.name}</strong>? This cannot be undone.</p><p>{resource.data.associatedContentCount} associated movies. {resource.data.associatedContentCount > 0 ? 'Remove this genre from all associated movies before deleting it.' : 'No movie assignments found. Dependencies will be checked again before deletion.'}</p></>}
    {error && <p className={s.error} role="alert">{error}</p>}
    <div className={s.actions}><Button variant="secondary" disabled={busy} onClick={() => { if (blocked) changed(); close() }}>{blocked ? 'Check genre list' : 'Cancel'}</Button><Button variant="danger" loading={busy} disabled={blocked || resource.loading || !resource.data || resource.data.associatedContentCount > 0} onClick={() => void remove()}>Delete genre</Button></div>
  </div></Dialog>
}
