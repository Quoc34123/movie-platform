import { useCallback } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Film } from 'lucide-react'
import { ErrorState, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import { UUID_PATTERN } from '../../../services/media'
import { AdminPageHeader, StatusBadge } from '../AdminComponents'
import { useAdminResource } from './useAdminResource'
import { SeriesManager } from './SeriesManager'
import { MovieActions } from './MovieActions'
import { MovieSources } from './MovieSources'
import a from '../Admin.module.css'
import s from './Content.module.css'
export function MovieDetail() {
  const { id = '' } = useParams(), navigate = useNavigate()
  const read = useCallback((signal: AbortSignal) => UUID_PATTERN.test(id) ? identity.adminMovie(id, signal) : Promise.reject(new Error('Invalid movie ID')), [id])
  const resource = useAdminResource(`movie-detail:${id}`, read), movie = resource.data
  if (resource.loading) return <main><Skeleton height="24rem" label="Loading movie details" /></main>
  if (resource.error || !movie) return <main><ErrorState title="Movie unavailable" description={resource.error} onRetry={resource.reload} /><Link to="/admin/movies">Return to movies</Link></main>
  return <main><AdminPageHeader title={movie.title} description="Administrative catalog record, including unpublished content." actions={<><Link className={a.actionLink} to={`/admin/movies/${id}/edit`}>Edit movie</Link><MovieActions movie={movie} onChanged={resource.reload} onDeleted={() => navigate('/admin/movies', { replace: true })} /></>} /><div className={s.detailGrid}><section className={a.card}>{movie.poster ? <img className={s.posterPreview} src={movie.poster} alt={`${movie.title} poster`} /> : <div className={s.posterPreview} role="img" aria-label="Poster unavailable"><Film size={48} aria-hidden="true" /><span>No poster supplied</span></div>}<StatusBadge status={movie.published ? 'published' : 'draft'} /></section><section className={a.card}><h2>Movie information</h2><p className={s.synopsis}>{movie.synopsis || 'No synopsis supplied.'}</p><dl className={a.capabilities}><dt>Content type</dt><dd>{movie.contentType === 'SERIES' ? 'Series' : movie.contentType === 'EPISODE' ? 'Episode' : 'Movie'}</dd><dt>Release year</dt><dd>{movie.releaseYear ?? 'Not supplied'}</dd><dt>Genres</dt><dd>{movie.genres.map(genre => genre.name).join(', ') || 'Not assigned'}</dd><dt>Created</dt><dd>{new Date(movie.createdAt).toLocaleString()}</dd><dt>Movie ID</dt><dd className={s.identifier}>{movie.id}</dd><dt>Release date</dt><dd>{movie.releaseDate || 'Not supplied'}</dd><dt>Runtime</dt><dd>{movie.runtimeMinutes == null ? 'Not supplied' : `${movie.runtimeMinutes} minutes`}</dd><dt>TMDB rating</dt><dd>{movie.rating?.source === 'TMDB' ? `${movie.rating.value}/10` : 'Not supplied'}</dd>{movie.tmdbId && <><dt>Source</dt><dd><a href={`https://www.themoviedb.org/${movie.contentType === 'SERIES' ? 'tv' : 'movie'}/${movie.tmdbId}`} target="_blank" rel="noreferrer">TMDB {movie.tmdbId}</a> | <Link to="/credits">Credits</Link></dd></>}</dl><div className={a.actions}><Link to={`/admin/uploads?movieId=${id}${movie.contentType === 'SERIES' ? '&kind=TRAILER' : ''}`}>{movie.contentType === 'SERIES' ? 'Upload series trailer' : 'Manage video source'}</Link>{movie.published && <Link to={`/movies/${id}`}>View public page</Link>}<Link to="/admin/movies">Back to movies</Link></div></section></div><MovieSources movie={movie} />{movie.contentType === 'SERIES' && <SeriesManager seriesId={movie.id} />}</main>
}
