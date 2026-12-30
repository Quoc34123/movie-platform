export interface Genre { id: string; name: string }
export type ContentType = 'MOVIE' | 'SERIES' | 'EPISODE'
export function contentKind(movie: { contentType?: ContentType }): 'movie' | 'series' { return movie.contentType === 'SERIES' ? 'series' : 'movie' }
export interface Movie { contentType?: ContentType; id: string; title: string; synopsis: string; releaseYear: number | null; genres: Genre[]; createdAt: string; tmdbId?: number | null; releaseDate?: string | null; runtimeMinutes?: number | null; poster?: string | null; backdrop?: string | null; rating?: { value: number; source: 'TMDB' | 'Platform' | 'IMDb' | 'Demo' } | null }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface HomeRankings { trending: Movie[]; popular: Movie[] }
export interface FilmList { id: string; slug: string; name: string; description: string | null }
export interface FilmListDetail extends FilmList { movies: Movie[] }

export class CatalogError extends Error {
  readonly status: number
  constructor(status: number) { super('Could not load the catalog. Please try again.'); this.status = status }
}

export async function readCatalog<T>(path: string, signal: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  // Public reads omit cookies, including ngrok's browser-warning confirmation cookie.
  if (/\.(?:ngrok-free\.(?:dev|app)|ngrok\.app|ngrok\.io)$/.test(location.hostname)) {
    headers['ngrok-skip-browser-warning'] = 'true'
  }
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    const response = await fetch(`/api/v1/${path}`, { signal, credentials: 'omit', headers })
    if (response.status === 503 && attempt < 2) {
      await response.body?.cancel()
      await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)))
      continue
    }
    if (!response.ok) throw new CatalogError(response.status)
    return response.json() as Promise<T>
  }
}

function pageQuery(before?: string | null, genre?: string, contentType?: 'MOVIE' | 'SERIES') {
  const params = new URLSearchParams({ limit: '20' })
  if (before) params.set('before', before)
  if (genre) params.set('genre', genre)
  if (contentType) params.set('contentType', contentType)
  return params
}

async function readRankings(signal: AbortSignal): Promise<HomeRankings> {
  const data = await readCatalog<HomeRankings>('rankings', signal)
  if (!data || !Array.isArray(data.trending) || !Array.isArray(data.popular)) throw new CatalogError(502)
  return data
}

export const catalog = {
  rankings: readRankings,
  movies: (signal: AbortSignal, before?: string | null, genre?: string, contentType?: 'MOVIE' | 'SERIES') => readCatalog<Page<Movie>>(`movies?${pageQuery(before, genre, contentType)}`, signal),
  search: (q: string, signal: AbortSignal, before?: string | null) => {
    const params = new URLSearchParams({ q }); params.set('limit', '20')
    if (before) params.set('before', before)
    return readCatalog<Page<Movie>>(`search?${params}`, signal)
  },
  genres: (signal: AbortSignal, after?: string | null) => readCatalog<Page<Genre>>(`genres?limit=50${after ? `&after=${encodeURIComponent(after)}` : ''}`, signal),
  lists: (signal: AbortSignal) => readCatalog<Page<FilmList>>('lists?limit=20', signal),
  list: (slug: string, signal: AbortSignal) => readCatalog<FilmListDetail>(`lists/${encodeURIComponent(slug)}`, signal),
  movie: (id: string, signal: AbortSignal) => readCatalog<Movie>(`movies/${encodeURIComponent(id)}`, signal),
}
