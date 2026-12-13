export const SEARCH_DELAY = 300
export const HISTORY_LIMIT = 8
export function validQuery(value: string) { const length = [...value.trim()].length; return length >= 2 && length <= 120 }
export function historyKey(scope: string) { return `movie.search.v1:${scope}` }
export function readHistory(scope: string): string[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(historyKey(scope)) || '[]')
    return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string' && validQuery(item)).map(item => item.trim()))].slice(0, HISTORY_LIMIT) : []
  } catch { return [] }
}
export function rememberSearch(scope: string, value: string): string[] {
  if (!validQuery(value)) return readHistory(scope)
  const query = value.trim(); const entries = [query, ...readHistory(scope).filter(item => item.toLocaleLowerCase() !== query.toLocaleLowerCase())].slice(0, HISTORY_LIMIT)
  try { sessionStorage.setItem(historyKey(scope), JSON.stringify(entries)) } catch { /* Storage is optional. */ }
  return entries
}
export function clearHistory(scope: string) { try { sessionStorage.removeItem(historyKey(scope)) } catch { /* Private browsing may disable storage. */ } }
export function matchParts(text: string, query: string): { text: string; match: boolean }[] {
  const needle = query.trim(); if (!needle) return [{ text, match: false }]
  const lower = text.toLocaleLowerCase(); const target = needle.toLocaleLowerCase(); const parts: { text: string; match: boolean }[] = []
  let offset = 0; let index = lower.indexOf(target)
  while (index !== -1) { if (index > offset) parts.push({ text: text.slice(offset, index), match: false }); parts.push({ text: text.slice(index, index + needle.length), match: true }); offset = index + needle.length; index = lower.indexOf(target, offset) }
  if (offset < text.length) parts.push({ text: text.slice(offset), match: false })
  return parts
}
