import type { AdminMovie, MovieInput } from '../../../services/admin'
import { ApiError } from '../../../services/identity'
import { UUID_PATTERN } from '../../../services/media'
export interface MovieDraft { title: string; synopsis: string; releaseYear: string; genreIds: string[]; published: boolean; contentType?: 'MOVIE' | 'SERIES' }
export function draftFrom(movie?: AdminMovie | null): MovieDraft { return { title: movie?.title || '', synopsis: movie?.synopsis || '', releaseYear: movie?.releaseYear == null ? '' : String(movie.releaseYear), genreIds: movie?.genres.map(genre => genre.id).sort() || [], published: movie?.published || false, contentType: movie ? undefined : 'MOVIE' } }
function malformed(value: string) { return [...value].some(character => { const code = character.codePointAt(0)!; return code >= 0xd800 && code <= 0xdfff }) }
function invalidText(value: string) { return [...value].some(character => { const code = character.codePointAt(0)!; return code <= 31 || code >= 127 && code <= 159 }) || malformed(value) }
export function movieInput(draft: MovieDraft): MovieInput {
  const title = draft.title.trim(), synopsis = draft.synopsis.trim(), year = draft.releaseYear.trim()
  if (!title || [...title].length > 200 || invalidText(title)) throw new Error('Enter a title of 1–200 characters without control characters.')
  if ([...synopsis].length > 4000 || malformed(synopsis) || synopsis.includes('\0')) throw new Error('Synopsis must contain at most 4,000 valid characters.')
  if (year && (!/^\d{4}$/.test(year) || Number(year) < 1888 || Number(year) > 2100)) throw new Error('Release year must be between 1888 and 2100, or blank.')
  if (draft.genreIds.length > 20 || new Set(draft.genreIds).size !== draft.genreIds.length || draft.genreIds.some(id => !UUID_PATTERN.test(id))) throw new Error('Select up to 20 valid genres.')
  return { title, synopsis, releaseYear: year ? Number(year) : null, genreIds: [...draft.genreIds], published: draft.published, ...(draft.contentType ? { contentType: draft.contentType } : {}) }
}
export function inputFrom(movie: AdminMovie): MovieInput { return { title: movie.title, synopsis: movie.synopsis, releaseYear: movie.releaseYear, published: movie.published, genreIds: movie.genres.map(genre => genre.id) } }
export function sameEditableMovie(first: AdminMovie, second: AdminMovie) { return JSON.stringify(draftFrom(first)) === JSON.stringify(draftFrom(second)) }
export function contentError(failure: unknown) {
  if (failure instanceof ApiError) {
    if (failure.status === 400) return 'The server rejected these values or this page cursor. Check the fields, selected genres and record ID.'
    if (failure.status === 404) return 'This record no longer exists. Return to the newest page.'
    if (failure.status === 409) return 'The operation conflicts with the current server state. Reload the record before trying again.'
    if (failure.status === 429) return 'Too many requests. Wait before trying again.'
    if (failure.status === 401 || failure.status === 403) return 'Administration access could not be confirmed.'
  }
  return 'The operation could not be confirmed. Reload the record or catalog to check its current state before repeating a change.'
}
export function ambiguousWrite(failure: unknown) { return !(failure instanceof ApiError) || failure.status >= 500 }
