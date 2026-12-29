import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button, Checkbox, ErrorState, Input, Select, Skeleton, Tabs, Textarea } from '../../../ui'
import { identity } from '../../../services/identity'
import { loadAdminGenres, type AdminMovie } from '../../../services/admin'
import type { Genre } from '../../../services/catalog'
import { UUID_PATTERN } from '../../../services/media'
import { useUnsavedChanges } from '../../account/useUnsavedChanges'
import { AdminPageHeader } from '../AdminComponents'
import { useAdminData } from '../useAdminData'
import { useAdminResource } from './useAdminResource'
import { ambiguousWrite, contentError, draftFrom, movieInput, sameEditableMovie, type MovieDraft } from './movieModel'
import a from '../Admin.module.css'
import s from './Content.module.css'

interface EditorData { movie: AdminMovie | null; genres: Genre[]; genresComplete: boolean }
export function MovieForm() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const initialContentType = searchParams.get('contentType') === 'SERIES' ? 'SERIES' : 'MOVIE'
  const read = useCallback(async (signal: AbortSignal): Promise<EditorData> => {
    if (id && !UUID_PATTERN.test(id)) throw new Error('Invalid movie identifier')
    const [movie, genres] = await Promise.all([id ? identity.adminMovie(id, signal) : Promise.resolve(null), loadAdminGenres(signal)])
    return { movie, genres: genres.items, genresComplete: genres.complete }
  }, [id])
  const resource = useAdminResource(`movie-editor:${id || 'new'}`, read)
  if (resource.loading) return <main><AdminPageHeader title={id ? 'Edit movie' : 'Create movie'} description="Loading catalog fields and genres…" /><Skeleton height="28rem" /></main>
  if (resource.error || !resource.data) return <main><ErrorState title="Movie editor unavailable" description={resource.error} onRetry={resource.reload} /><Link to="/admin/movies">Return to movies</Link></main>
  return <MovieEditor key={id || `new:${initialContentType}`} initialContentType={initialContentType} data={resource.data} reload={resource.reload} />
}
function MovieEditor({ data, reload, initialContentType }: { data: EditorData; reload: () => void; initialContentType: 'MOVIE' | 'SERIES' }) {
  const navigate = useNavigate(), admin = useAdminData(), changes = useUnsavedChanges()
  const { setDirty } = changes
  const original = data.movie
  const [draft, setDraft] = useState<MovieDraft>(() => original ? draftFrom(original) : { ...draftFrom(null), contentType: initialContentType })
  const creatingSeries = !original && draft.contentType === 'SERIES'
  const [section, setSection] = useState('details')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [uncertain, setUncertain] = useState(false), [conflict, setConflict] = useState(false)
  const pending = useRef(false), mounted = useRef(false), title = useRef<HTMLInputElement>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftFrom(original))
  useLayoutEffect(() => { setDirty(dirty); return () => setDirty(false) }, [dirty, setDirty])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  function field<K extends keyof MovieDraft>(key: K, value: MovieDraft[K]) { setDraft(previous => ({ ...previous, [key]: value })) }
  async function save() {
    if (pending.current || uncertain || conflict) return
    let input
    try { input = movieInput(draft) } catch (failure) { setError((failure as Error).message); setSection('details'); requestAnimationFrame(() => title.current?.focus()); return }
    pending.current = true; setBusy(true); setError('')
    let writing = false
    try {
      if (original) {
        const fresh = await identity.adminMovie(original.id)
        if (!mounted.current) return
        if (!sameEditableMovie(original, fresh)) { setError('This movie changed after you opened it. Reload the latest record before saving.'); setConflict(true); return }
      }
      if (!mounted.current) return
      writing = true
      const saved = original ? await identity.adminReplaceMovie(original.id, input) : await identity.adminCreateMovie(input)
      admin.refresh()
      if (mounted.current) { changes.setDirty(false); navigate(`/admin/movies/${saved.id}`, { replace: !original }) }
    } catch (failure) {
      if (!mounted.current) return
      admin.reportFailure(failure)
      const unknown = writing && ambiguousWrite(failure)
      setUncertain(unknown)
      setError(unknown ? original ? 'The save response was lost or unavailable. The change may have been applied. Reload the record to verify before submitting again.' : 'Creation could not be confirmed and may have succeeded. Check the newest catalog page before creating another record. This form will not submit a duplicate automatically.' : contentError(failure))
    } finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  const selected = new Set(draft.genreIds)
  const unknownGenres = draft.genreIds.filter(id => !data.genres.some(genre => genre.id === id))
  return <main><AdminPageHeader title={original ? 'Edit movie' : creatingSeries ? 'Create series' : 'Create movie'} description={creatingSeries ? 'Create the series, then add seasons and episodes on its detail page. Each episode has its own video upload.' : 'Save the fields supported by the catalog service. Media sources are managed independently.'} /><form noValidate className={s.editor} onSubmit={event => { event.preventDefault(); void save() }}><fieldset disabled={busy} className={s.formFields}><legend className={a.srOnly}>Movie metadata</legend><Tabs label="Movie editor sections" value={section} onValueChange={setSection} items={[
    { id: 'details', label: 'Details', content: <div className={s.fields}>{original ? <p>Content type: {original.contentType || 'MOVIE'} (cannot be changed)</p> : <Select label="Content type" value={draft.contentType || 'MOVIE'} onChange={event => field('contentType', event.target.value as 'MOVIE' | 'SERIES')}><option value="MOVIE">Movie</option><option value="SERIES">Series</option></Select>}<Input ref={title} label="Title" required value={draft.title} maxLength={400} hint={`${[...draft.title.trim()].length}/200 characters`} onChange={event => field('title', event.target.value)} /><Textarea label="Synopsis" value={draft.synopsis} maxLength={8000} hint={`${[...draft.synopsis.trim()].length}/4,000 characters`} onChange={event => field('synopsis', event.target.value)} /><Input label="Release year" type="number" min={1888} max={2100} step={1} value={draft.releaseYear} hint="The API stores a year, not an exact release date." onChange={event => field('releaseYear', event.target.value)} /><Checkbox label="Published in the public catalog" checked={draft.published} onChange={event => field('published', event.target.checked)} hint="Publication does not confirm that playable media is ready. New movies are drafts by default." /></div> },
    { id: 'genres', label: 'Genres', content: <section className={s.fields}><h2>Genre assignments</h2><p>Select up to 20 genres. {draft.genreIds.length} selected.</p>{!data.genresComplete && <p>Only the first 1,000 genres could be loaded. Existing assignments are retained.</p>}<div className={s.genreGrid}>{data.genres.map(genre => <Checkbox key={genre.id} label={genre.name} checked={selected.has(genre.id)} disabled={!selected.has(genre.id) && draft.genreIds.length >= 20} onChange={event => field('genreIds', event.target.checked ? [...draft.genreIds, genre.id].sort() : draft.genreIds.filter(id => id !== genre.id))} />)}</div>{!data.genres.length && <p>No selectable genres were returned by the server. Movies can be saved without genres.</p>}{unknownGenres.map(id => <Checkbox key={id} label={`Existing genre ${id}`} checked onChange={() => field('genreIds', draft.genreIds.filter(value => value !== id))} />)}</section> },
    { id: 'media', label: 'Media', content: <section className={s.fields}><h2>Video sources</h2>{original ? <><p>Save metadata changes before leaving to upload a source. Uploads are associated with this movie ID; full-film and trailer sources are separate.</p><div className={a.actions}>{original.contentType !== 'SERIES' && <Link to={`/admin/uploads?movieId=${original.id}&kind=FULL`}>Upload full film</Link>}<Link to={`/admin/uploads?movieId=${original.id}&kind=TRAILER`}>Upload trailer</Link></div></> : <p>{creatingSeries ? 'Create the series first. On its detail page, add a season and episode, then use Upload episode for each video.' : 'Create the movie first to obtain an ID, then upload its legal MP4 source in Upload Studio.'}</p>}<h2>Fields not available in this contract</h2><p>Original title, slug, exact release date, duration, country, language, age rating, cast and crew, poster, backdrop and trailer URL cannot be stored by the current catalog API. No image upload or preview control is shown because there is no artwork storage field.</p><p>Existing media cannot be attached or reassigned through this form. Upload Studio provides source upload, transfer status, processing inspection and supported private previews.</p></section> },
  ]} /></fieldset>{error && <p role="alert" className={s.error}>{error}</p>}<div className={s.formActions}><Button type="submit" loading={busy} disabled={uncertain || conflict || !!original && !dirty}>{original ? 'Save changes' : creatingSeries ? 'Create series' : 'Create movie'}</Button><Button variant="secondary" disabled={busy} onClick={() => changes.request(() => navigate(original ? `/admin/movies/${original.id}` : '/admin/movies'))}>Cancel</Button>{(uncertain || conflict) && (original ? <Button variant="secondary" onClick={() => changes.request(reload)}>Reload latest record</Button> : <Button variant="secondary" onClick={() => changes.request(() => navigate('/admin/movies'))}>Check newest catalog</Button>)}</div><p className={a.datasetNote}>Keep this page open until the save is confirmed. Video sources can be managed from Media after creating the movie.</p></form>{changes.dialog}</main>
}
