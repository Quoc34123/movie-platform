import { identity } from './identity'
import type { Genre, Movie, Page } from './catalog'
export interface AdminMovie extends Movie { published: boolean }
export interface MovieInput { title: string; synopsis: string; releaseYear: number | null; published: boolean; genreIds: string[]; contentType?: 'MOVIE' | 'SERIES' }
export interface SeasonInput { number: number; title: string }
export interface EpisodeInput { number: number; title: string; synopsis: string; releaseYear: number | null; published: boolean; poster: string | null }
export interface AdminSnapshot { movies: AdminMovie[]; genres: Genre[]; moviesComplete: boolean; genresComplete: boolean; loadedAt: string }
async function collect<T extends { id: string }>(read: (cursor: string | null) => Promise<Page<T>>, signal: AbortSignal, maxPages: number) {
  const items = new Map<string, T>(), cursors = new Set<string>()
  let cursor: string | null = null
  for (let page = 0; page < maxPages; page++) {
    signal.throwIfAborted()
    const response = await read(cursor)
    signal.throwIfAborted()
    for (const item of response.items) items.set(item.id, item)
    if (!response.nextCursor) return { items: [...items.values()], complete: true }
    if (cursors.has(response.nextCursor)) throw new Error('Catalog pagination did not advance. Retry the snapshot.')
    cursors.add(response.nextCursor); cursor = response.nextCursor
  }
  return { items: [...items.values()], complete: false }
}
/** Bounded live reads; completeness is explicit and does not promise a transactional snapshot. */
export async function loadAdminSnapshot(signal: AbortSignal, maxPages = 20): Promise<AdminSnapshot> {
  const [movies, genres] = await Promise.all([
    collect(cursor => identity.adminMovies(cursor, signal), signal, maxPages),
    collect(cursor => identity.adminGenres(cursor, signal), signal, maxPages),
  ])
  return { movies: movies.items, genres: genres.items, moviesComplete: movies.complete, genresComplete: genres.complete, loadedAt: new Date().toISOString() }
}
export function loadAdminGenres(signal: AbortSignal) { return collect(cursor => identity.adminGenres(cursor, signal), signal, 20) }
export interface DateRange { from: string; to: string }
export function inDateRange(value: string, range: DateRange) {
  const date = Date.parse(value)
  if (!Number.isFinite(date)) return false
  return (!range.from || date >= Date.parse(`${range.from}T00:00:00Z`)) && (!range.to || date < Date.parse(`${range.to}T00:00:00Z`) + 86_400_000)
}
