import { entryDate, type LibraryEntry } from './useLibrary'

export function progressPercent(position: number, duration: number) { return duration > 0 ? Math.min(100, Math.max(0, position / duration * 100)) : 0 }
export function durationLabel(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60)
  return minutes ? `${minutes} min` : `${Math.floor(Math.max(0, seconds))} sec`
}
export function dayLabel(value: string, now = new Date()) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Earlier'
  if (date.toDateString() === now.toDateString()) return 'Today'
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}
export function libraryFilter(items: LibraryEntry[], query: string, sort: string, completion: string, since: string) {
  const term = query.trim().toLocaleLowerCase()
  return items.filter(item => (!term || item.title.toLocaleLowerCase().includes(term))
    && (!since || new Date(entryDate(item)).getTime() >= new Date(`${since}T00:00:00`).getTime())
    && (completion === 'all' || ('positionSeconds' in item && (completion === 'finished'
      ? progressPercent(item.positionSeconds, item.durationSeconds) >= 95 : progressPercent(item.positionSeconds, item.durationSeconds) < 95))))
    .sort((a, b) => {
      const comparison = sort === 'az' ? a.title.localeCompare(b.title) : sort === 'za' ? b.title.localeCompare(a.title)
        : sort === 'year' ? (b.releaseYear || 0) - (a.releaseYear || 0)
          : sort === 'oldest' ? entryDate(a).localeCompare(entryDate(b)) : entryDate(b).localeCompare(entryDate(a))
      return comparison || a.movieId.localeCompare(b.movieId)
    })
}
