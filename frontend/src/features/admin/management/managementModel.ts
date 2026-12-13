import { ApiError } from '../../../services/identity'
export function genreName(value: string) {
  const name = value.trim()
  if (!name || [...name].length > 60 || [...name].some(char => { const cp = char.codePointAt(0)!; return cp < 32 || cp >= 127 && cp <= 159 || cp >= 0xd800 && cp <= 0xdfff })) throw new Error('Enter a genre name of 1 to 60 valid characters without control characters.')
  return name
}
export function managementError(failure: unknown) {
  if (failure instanceof ApiError) {
    if (failure.status === 400) return 'Check the submitted values and page cursor.'
    if (failure.status === 401 || failure.status === 403) return 'Administrator access could not be confirmed.'
    if (failure.status === 404) return 'This record no longer exists. Refresh the list.'
    if (failure.status === 409) return 'The genre name is already used, or associated content changed. Refresh before trying again.'
    if (failure.status === 429) return 'Too many requests. Wait before trying again.'
  }
  return 'The operation could not be confirmed. Refresh and check the current record before repeating a change.'
}
export function activityLabel(event: string) { return event.toLowerCase().replaceAll('_', ' ').replace(/^./, char => char.toUpperCase()) }
