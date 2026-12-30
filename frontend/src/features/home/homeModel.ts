import { contentKind } from '../../services/catalog'
import type { FilmList, Genre, Movie } from '../../services/catalog'

export interface HomeMovie extends Movie {
  kind: 'movie' | 'series'
  backdrop?: string | null
  poster?: string | null
  runtimeMinutes?: number | null
  ageRating?: string
  rating?: { value: number; source: 'TMDB' | 'Platform' | 'IMDb' | 'Demo' } | null
  rank?: number
}
export interface HomeCollection extends FilmList { artwork?: string }
export interface HomeFeeds {
  featured: HomeMovie[]; trending: HomeMovie[]; popular: HomeMovie[]; latest: HomeMovie[]
  series: HomeMovie[]; recommended: HomeMovie[]; upcoming: HomeMovie[]; movies: HomeMovie[]
}
export interface GenreArtwork extends Genre { artwork?: string; description?: string }
/** Live catalog order is not a popularity ranking. Never infer ratings or runtimes. */
export function liveFeeds(items: Movie[], currentYear: number): HomeFeeds {
  const movies: HomeMovie[] = items.map(movie => ({ ...movie, kind: contentKind(movie) }))
  return {
    movies, featured: movies.filter(movie => !movie.releaseYear || movie.releaseYear <= currentYear).slice(0, 5),
    latest: movies.filter(movie => movie.releaseYear && movie.releaseYear <= currentYear).sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0)).slice(0, 12),
    upcoming: movies.filter(movie => movie.releaseYear && movie.releaseYear > currentYear).sort((a, b) => (a.releaseYear || 0) - (b.releaseYear || 0)),
    trending: [], popular: [], series: movies.filter(movie => movie.kind === 'series'), recommended: [],
  }
}
export function remainingTime(position: number, duration: number) {
  const seconds = Math.max(0, duration - position)
  if (seconds === 0) return 'Finished'
  if (seconds < 60) return 'Less than a minute left'
  return `${Math.ceil(seconds / 60)} min left`
}
export function runtime(minutes: number) { return `${Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)}h ` : ''}${minutes % 60}m` }
export function watchHref(id: string, profileId?: string, trailer = false) { const query = new URLSearchParams(); if (profileId) query.set('profile', profileId); if (trailer) query.set('mode', 'TRAILER'); return `/watch/${encodeURIComponent(id)}${query.size ? `?${query}` : ''}` }
