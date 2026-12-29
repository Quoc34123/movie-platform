import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Film } from 'lucide-react'
import { Button, EmptyState, ErrorState, Select, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import type { AdminMovie } from '../../../services/admin'
import { AdminPageHeader, DataTable, StatusBadge, TableToolbar, type DataColumn } from '../AdminComponents'
import { useAdminResource } from './useAdminResource'
import { MovieActions } from './MovieActions'
import { SourceAvailability } from './SourceAvailability'
import { useSourceAvailability } from './useSourceAvailability'
import { UUID_PATTERN } from '../../../services/media'
import a from '../Admin.module.css'
import s from './Content.module.css'

export function MovieManager({ mode = 'catalog' }: { mode?: 'catalog' | 'series' | 'episodes' }) {
  const seriesOnly = mode !== 'catalog'
  const [params, setParams] = useSearchParams()
  const cursor = params.get('before') || ''
  const query = params.get('q') || ''
  const status = ['draft', 'published'].includes(params.get('status') || '') ? params.get('status')! : 'all'
  const read = useCallback((signal: AbortSignal) => cursor && !UUID_PATTERN.test(cursor) ? Promise.reject(new Error('Invalid cursor')) : seriesOnly ? identity.adminMovies(cursor || null, signal, 'SERIES') : identity.adminMovies(cursor || null, signal), [cursor, seriesOnly])
  const resource = useAdminResource(`movie-page:${seriesOnly ? 'SERIES' : 'ALL'}:${cursor}`, read)
  const sources = useSourceAvailability(resource.data?.items)
  const movies = resource.data?.items.filter(movie => movie.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) && (status === 'all' || (status === 'published' ? movie.published : !movie.published))) || []
  function filter(name: string, value: string) { const next = new URLSearchParams(params); if (value) next.set(name, value); else next.delete(name); setParams(next, { replace: name !== 'before' }) }
  const columns: DataColumn<AdminMovie>[] = [
    { id: 'poster', label: 'Poster', render: movie => movie.poster ? <img className={s.poster} src={movie.poster} alt={`${movie.title} poster`} /> : <span className={s.poster} role="img" aria-label="Poster unavailable"><Film size={18} aria-hidden="true" /></span> },
    { id: 'title', label: 'Movie', render: movie => <Link to={`/admin/movies/${movie.id}`}>{movie.title}</Link>, sortValue: movie => movie.title },
    { id: 'type', label: 'Type', render: movie => movie.contentType === 'SERIES' ? 'Series' : 'Movie' },
    { id: 'source', label: 'Video source', render: movie => <SourceAvailability movie={movie} value={sources[movie.id]} /> },
    { id: 'genres', label: 'Genres', render: movie => movie.genres.map(genre => genre.name).join(', ') || 'Not assigned' },
    { id: 'year', label: 'Year', render: movie => movie.releaseYear ?? 'Not supplied', sortValue: movie => movie.releaseYear ?? 0 },
    { id: 'duration', label: 'Duration', render: movie => movie.runtimeMinutes == null ? <span className={a.muted}>Not supplied</span> : `${movie.runtimeMinutes} min` },
    { id: 'status', label: 'Status', render: movie => <StatusBadge status={movie.published ? 'published' : 'draft'} />, sortValue: movie => movie.published ? 1 : 0 },
    { id: 'created', label: 'Created', render: movie => new Date(movie.createdAt).toLocaleDateString(), sortValue: movie => movie.createdAt },
    { id: 'actions', label: 'Actions', render: movie => <>{movie.contentType === 'SERIES' && <Link to={`/admin/movies/${movie.id}`}>Manage seasons &amp; episodes</Link>}<MovieActions movie={movie} onChanged={resource.reload} onDeleted={() => { if (cursor) filter('before', ''); else resource.reload() }} /></> },
  ]
  return <main><AdminPageHeader title={mode === 'episodes' ? 'Seasons and Episodes' : seriesOnly ? 'TV Series' : 'Movies & series'} description={seriesOnly ? 'Create a series or open an existing title to manage its seasons, episodes and per-episode video uploads.' : 'Create movies or series. Open a series to add seasons, episodes and a separate video for each episode.'} actions={<><Link className={a.actionLink} to={seriesOnly ? "/admin/tv/import" : "/admin/movies/import"}>Import from TMDB</Link>{!seriesOnly && <Link className={a.actionLink} to="/admin/tv/import">Import series from TMDB</Link>}<Link className={a.actionLink} to="/admin/movies/new?contentType=SERIES">Create series</Link><Link className={a.actionLink} to="/admin/movies/new">Create movie</Link><Button variant="secondary" loading={resource.loading} onClick={resource.reload}>Refresh page</Button></>} /><p className={a.datasetNote}>Server pagination: up to 50 records per page, newest created first. Search, status filters and column sorting apply to the current page only. Bulk actions and archiving are not in the current contract.</p><section className={a.card}><TableToolbar query={query} onQueryChange={value => filter('q', value)} count={movies.length}><Select label="Publication status" value={status} onChange={event => filter('status', event.target.value)}><option value="all">All statuses</option><option value="published">Published</option><option value="draft">Draft</option></Select></TableToolbar>{resource.loading ? <Skeleton height="20rem" label="Loading movie page" /> : resource.error ? <ErrorState title="Movie page unavailable" description={resource.error} onRetry={resource.reload} /> : resource.data?.items.length ? <DataTable key={`${cursor}:${query}:${status}`} caption="Movies on this server page" rows={movies} columns={columns} rowKey={movie => movie.id} pageSize={50} /> : <EmptyState title={seriesOnly ? 'No series on this page' : 'No movies on this page'} description={seriesOnly ? 'Choose Create series above, then add its seasons and episodes.' : 'Create a movie or return to the newest page.'} />}<div className={s.cursorNav}><Button variant="secondary" disabled={!cursor || resource.loading} onClick={() => filter('before', '')}>Newest page</Button><span>{resource.data ? `${resource.data.items.length} records on this page` : 'Cursor-paginated catalog'}</span><Button variant="secondary" disabled={!resource.data?.nextCursor || resource.loading} onClick={() => filter('before', resource.data!.nextCursor!)}>Next page</Button></div></section></main>
}
