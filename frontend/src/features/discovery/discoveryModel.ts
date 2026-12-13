import type { HomeMovie } from '../home/homeModel'

export interface DiscoveryMovie extends HomeMovie { country?: string; language?: string; popularity?: number }
export const filterKeys = ['genre', 'year', 'country', 'language', 'rating', 'type', 'popularity'] as const
export type FilterKey = typeof filterKeys[number]
export const sorts = { latest: 'Latest releases', popular: 'Most popular', rating: 'Highest rated', az: 'Title A–Z', za: 'Title Z–A' }
export type Sort = keyof typeof sorts
export type Filters = Record<FilterKey, string>
export function readFilters(params: URLSearchParams): Filters { return Object.fromEntries(filterKeys.map(key => [key, params.get(key) || ''])) as Filters }
export function readSort(params: URLSearchParams): Sort { const value = params.get('sort') || ''; return Object.hasOwn(sorts, value) ? value as Sort : 'latest' }
export function discover(items: DiscoveryMovie[], filters: Filters, sort: Sort, kind?: 'movie' | 'series') {
  const result = items.filter(movie => (!kind || movie.kind === kind)
    && (!filters.genre || movie.genres.some(genre => genre.id === filters.genre))
    && (!filters.year || String(movie.releaseYear) === filters.year)
    && (!filters.country || movie.country === filters.country)
    && (!filters.language || movie.language === filters.language)
    && (!filters.rating || (movie.rating !== undefined && movie.rating.value >= Number(filters.rating)))
    && (!filters.type || movie.kind === filters.type)
    && (!filters.popularity || (movie.popularity !== undefined && movie.popularity >= Number(filters.popularity))))
  return result.sort((a, b) => {
    if (sort === 'az' || sort === 'za') return (sort === 'az' ? 1 : -1) * a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
    const score = (movie: DiscoveryMovie) => sort === 'rating' ? movie.rating?.value : sort === 'popular' ? movie.popularity : movie.releaseYear
    return (score(b) ?? -Infinity) - (score(a) ?? -Infinity) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
  })
}
