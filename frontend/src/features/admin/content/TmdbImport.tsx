import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, identity } from '../../../services/identity'
import type { TmdbPage, TmdbPreview } from '../../../services/tmdb'
import { Button, Drawer, EmptyState, Select, Skeleton } from '../../../ui'
import { AdminPageHeader, StatusBadge } from '../AdminComponents'
import { useAdminData } from '../useAdminData'
import tmdbLogo from '../../../assets/tmdb-logo.svg'
import a from '../Admin.module.css'
import s from './TmdbImport.module.css'
function failureText(error: unknown) {
 if (error instanceof ApiError) {
  const messages: Record<number, string> = { 400: 'Enter a movie title of 2-120 characters or a positive TMDB movie ID.', 401: 'Your session expired. Sign in again.', 403: 'Administrator access is required.', 404: 'This movie was not found on TMDB.', 409: 'This movie is already imported.', 429: 'TMDB request limit reached. Wait before trying again.', 502: 'TMDB could not complete the request. Try again later.', 503: 'TMDB import is not configured. Contact the administrator.' }
  return messages[error.status] || 'The request could not be completed.'
 }
 return 'Could not connect. Check the catalog before repeating an import.'
}
export function TmdbImport() {
 const navigate = useNavigate(), { reportFailure } = useAdminData()
 const [mode, setMode] = useState('title')
 const [query, setQuery] = useState(''), [request, setRequest] = useState<{ q: string; page: number } | null>(null)
 const [results, setResults] = useState<TmdbPage | null>(null), [searching, setSearching] = useState(false), [error, setError] = useState('')
 const [selected, setSelected] = useState<number | null>(null), [preview, setPreview] = useState<TmdbPreview | null>(null), [previewLoading, setPreviewLoading] = useState(false), [previewError, setPreviewError] = useState(''), [revision, setRevision] = useState(0)
 const [busy, setBusy] = useState(false), writing = useRef(false)
 useEffect(() => {
  if (!request) return
  const controller = new AbortController()
  identity.tmdbSearch(request.q, request.page, controller.signal).then(value => { if (!controller.signal.aborted) setResults(value) }).catch(error => { if (!controller.signal.aborted) { setError(failureText(error)); reportFailure(error) } }).finally(() => { if (!controller.signal.aborted) setSearching(false) })
  return () => controller.abort()
 }, [request, reportFailure])
 useEffect(() => {
  if (selected === null) return
  const controller = new AbortController()
  identity.tmdbMovie(selected, controller.signal).then(value => { if (!controller.signal.aborted) setPreview(value) }).catch(error => { if (!controller.signal.aborted) { setPreviewError(failureText(error)); reportFailure(error) } }).finally(() => { if (!controller.signal.aborted) setPreviewLoading(false) })
  return () => controller.abort()
 }, [selected, revision, reportFailure])
 function open(id: number) { setPreview(null); setPreviewError(''); setPreviewLoading(true); setSelected(id); setRevision(value => value + 1) }
 function submit(event: FormEvent) {
  event.preventDefault(); const q = query.trim()
  if (mode === 'id') {
   if (!/^[1-9]\d*$/.test(q) || Number(q) > 2147483647) { setError('Enter a positive TMDB movie ID.'); return }
   open(Number(q)); return
  }
  if ([...q].length < 2 || [...q].length > 120 || [...q].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) { setError('Enter a movie title of 2-120 characters or a positive TMDB movie ID.'); return }
  search(q, 1)
 }
 function search(q: string, page: number) { setError(''); setResults(null); setSearching(true); setRequest({ q, page }) }
 async function importMovie() {
  if (writing.current || !preview || preview.importedMovieId || selected === null) return
  writing.current = true; setBusy(true); setPreviewError('')
  try { const movie = await identity.tmdbImport(selected); navigate(`/admin/movies/${movie.id}/edit`) }
  catch (error) {
   setPreviewError(failureText(error)); reportFailure(error)
   if (error instanceof ApiError && error.status === 409) { setPreview(null); setPreviewLoading(true); setRevision(value => value + 1) }
  } finally { writing.current = false; setBusy(false) }
 }
 const movie = preview?.movie
 return <main><AdminPageHeader title="Import from TMDB" description="Preview movie metadata and create an unpublished draft. Add a video source and review the draft before publishing." actions={<Link to="/admin/movies">Back to movies</Link>} /><section className={a.card}><form onSubmit={submit} className={s.search}><Select label="Search by" value={mode} onChange={event => setMode(event.target.value)}><option value="title">Movie title</option><option value="id">TMDB ID</option></Select><label htmlFor="tmdb-query">Movie title or TMDB ID</label><input id="tmdb-query" value={query} onChange={event => setQuery(event.target.value)} placeholder={mode === 'id' ? '45745' : 'Sintel'} maxLength={120} /><Button type="submit" loading={searching}>Search TMDB</Button></form>{error && <p role="alert">{error}</p>}{searching && <Skeleton height="12rem" label="Searching TMDB" />}{results && <><p role="status">Page {results.page} of {Math.max(1, results.totalPages)}</p>{results.items.length ? <ul className={s.results}>{results.items.map(item => <li key={item.tmdbId}>{item.poster && <img src={item.poster} alt="" loading="lazy" />}<div><h2>{item.title}</h2><p>{item.releaseYear ?? 'Release year unavailable'} {'\u00b7'} TMDB {item.tmdbId}</p><Button variant="secondary" onClick={() => open(item.tmdbId)}>Preview {item.title}</Button></div></li>)}</ul> : <EmptyState title="No matching movies" description="Try another title or a TMDB movie ID." />}<div className={s.pagination}><Button variant="secondary" disabled={results.page <= 1} onClick={() => search(request!.q, results.page - 1)}>Previous page</Button><Button variant="secondary" disabled={results.page >= Math.min(results.totalPages, 500)} onClick={() => search(request!.q, results.page + 1)}>Next page</Button></div></>}</section><p className={s.attribution}><img src={tmdbLogo} alt="TMDB logo" />This product uses the TMDB API but is not endorsed or certified by TMDB. <Link to="/credits">Credits</Link></p><Drawer open={selected !== null} title={movie?.title || 'TMDB movie preview'} closeDisabled={busy} onOpenChange={value => { if (!value) setSelected(null) }}><p>Imported movies are saved as drafts.</p>{previewLoading && <Skeleton height="18rem" label="Loading TMDB movie details" />}{previewError && <p role="alert">{previewError}</p>}{previewError && !movie && !previewLoading && !busy && selected !== null && <Button variant="secondary" onClick={() => open(selected)}>Retry details</Button>}{movie && <>{movie.backdrop && <img className={s.backdrop} src={movie.backdrop} alt={`${movie.title} backdrop`} />}{movie.poster && <img className={s.poster} src={movie.poster} alt={`${movie.title} poster`} />}<p>{movie.synopsis || 'No synopsis supplied.'}</p><dl className={a.capabilities}><dt>TMDB ID</dt><dd>{movie.tmdbId}</dd><dt>Release date</dt><dd>{movie.releaseDate || 'Not supplied'}</dd><dt>Release year</dt><dd>{movie.releaseYear ?? 'Not supplied'}</dd><dt>Runtime</dt><dd>{movie.runtimeMinutes == null ? 'Not supplied' : `${movie.runtimeMinutes} minutes`}</dd><dt>Genres</dt><dd>{movie.genres.map(genre => genre.name).join(', ') || 'Not supplied'}</dd><dt>TMDB rating</dt><dd>{movie.voteAverage == null ? 'Not supplied' : `${movie.voteAverage}/10`}</dd></dl><StatusBadge status="draft" /><p><a href={`https://www.themoviedb.org/movie/${movie.tmdbId}`} target="_blank" rel="noreferrer">View on TMDB</a></p><Button loading={busy} disabled={!!preview?.importedMovieId || busy} onClick={() => void importMovie()}>{preview?.importedMovieId ? 'Already imported' : 'Import as draft'}</Button>{preview?.importedMovieId && <p><Link to={`/admin/movies/${preview.importedMovieId}`}>Open existing movie</Link></p>}</>}</Drawer></main>
}
