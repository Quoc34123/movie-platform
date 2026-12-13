import { useCallback } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Film } from 'lucide-react'
import { ErrorState, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import { UUID_PATTERN } from '../../../services/media'
import { AdminPageHeader, StatusBadge } from '../AdminComponents'
import { useAdminResource } from './useAdminResource'
import { MovieActions } from './MovieActions'
import a from '../Admin.module.css'
import s from './Content.module.css'
export function MovieDetail() {
  const { id = '' } = useParams(), navigate = useNavigate()
  const read = useCallback((signal: AbortSignal) => UUID_PATTERN.test(id) ? identity.adminMovie(id, signal) : Promise.reject(new Error('Invalid movie ID')), [id])
  const resource = useAdminResource(`movie-detail:${id}`, read), movie = resource.data
  if (resource.loading) return <main><Skeleton height="24rem" label="Loading movie details" /></main>
  if (resource.error || !movie) return <main><ErrorState title="Movie unavailable" description={resource.error} onRetry={resource.reload} /><Link to="/admin/movies">Return to movies</Link></main>
  return <main><AdminPageHeader title={movie.title} description="Administrative catalog record, including unpublished content." actions={<><Link className={a.actionLink} to={`/admin/movies/${id}/edit`}>Edit movie</Link><MovieActions movie={movie} onChanged={resource.reload} onDeleted={() => navigate('/admin/movies', { replace: true })} /></>} /><div className={s.detailGrid}><section className={a.card}><div className={s.posterPreview} role="img" aria-label="Poster unavailable"><Film size={48} aria-hidden="true" /><span>No poster field in catalog API</span></div><StatusBadge status={movie.published ? 'published' : 'draft'} /></section><section className={a.card}><h2>Movie information</h2><p className={s.synopsis}>{movie.synopsis || 'No synopsis supplied.'}</p><dl className={a.capabilities}><dt>Release year</dt><dd>{movie.releaseYear ?? 'Not supplied'}</dd><dt>Genres</dt><dd>{movie.genres.map(genre => genre.name).join(', ') || 'Not assigned'}</dd><dt>Created</dt><dd>{new Date(movie.createdAt).toLocaleString()}</dd><dt>Movie ID</dt><dd className={s.identifier}>{movie.id}</dd><dt>Runtime / artwork</dt><dd>Not available in the API</dd></dl><div className={a.actions}><Link to={`/admin/uploads?movieId=${id}`}>Manage video source</Link>{movie.published && <Link to={`/movies/${id}`}>View public page</Link>}<Link to="/admin/movies">Back to movies</Link></div></section></div></main>
}
