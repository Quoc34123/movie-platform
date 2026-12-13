export function mediaTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds); const hours = Math.floor(total / 3600); const minutes = Math.floor(total / 60) % 60
  return `${hours ? `${hours}:` : ''}${hours ? String(minutes).padStart(2, '0') : minutes}:${String(total % 60).padStart(2, '0')}`
}
export function seekPosition(value: number, duration: number) { return Number.isFinite(value) && Number.isFinite(duration) && duration > 0 ? Math.max(0, Math.min(duration, value)) : 0 }
export function bufferedRanges(buffered: TimeRanges, duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) return []
  return Array.from({ length: buffered.length }, (_, index) => { const start = seekPosition(buffered.start(index), duration); const end = seekPosition(buffered.end(index), duration); return { start: start / duration * 100, width: Math.max(0, end - start) / duration * 100 } })
}
