export interface Genre { id: string; name: string }
export interface Movie { id: string; title: string; synopsis: string; releaseYear: number | null; genres: Genre[]; createdAt: string; tmdbId?: number | null; releaseDate?: string | null; runtimeMinutes?: number | null; poster?: string | null; backdrop?: string | null; rating?: { value: number; source: 'TMDB' | 'Platform' | 'IMDb' | 'Demo' } | null }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface FilmList { id: string; slug: string; name: string; description: string | null }
export interface FilmListDetail extends FilmList { movies: Movie[] }

export class CatalogError extends Error {
  readonly status: number
  constructor(status: number) { super('Could not load the catalog. Please try again.'); this.status = status }
}

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/api/v1/${path}`, { signal, credentials: 'omit', headers: { Accept: 'application/json' } })
  if (!response.ok) throw new CatalogError(response.status)
  return response.json() as Promise<T>
}

function pageQuery(before?: string | null, genre?: string) {
  const params = new URLSearchParams({ limit: '20' })
  if (before) params.set('before', before)
  if (genre) params.set('genre', genre)
  return params
}

export const catalog = {
  movies: (signal: AbortSignal, before?: string | null, genre?: string) => read<Page<Movie>>(`movies?${pageQuery(before, genre)}`, signal),
  search: (q: string, signal: AbortSignal, before?: string | null) => {
    const params = new URLSearchParams({ q }); params.set('limit', '20')
    if (before) params.set('before', before)
    return read<Page<Movie>>(`search?${params}`, signal)
  },
  genres: (signal: AbortSignal, after?: string | null) => read<Page<Genre>>(`genres?limit=50${after ? `&after=${encodeURIComponent(after)}` : ''}`, signal),
  lists: (signal: AbortSignal) => read<Page<FilmList>>('lists?limit=20', signal),
  list: (slug: string, signal: AbortSignal) => read<FilmListDetail>(`lists/${encodeURIComponent(slug)}`, signal),
  movie: (id: string, signal: AbortSignal) => read<Movie>(`movies/${encodeURIComponent(id)}`, signal),
}
