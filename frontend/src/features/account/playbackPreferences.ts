export type Language = 'default' | 'en' | 'vi'
export interface PlaybackPreferences { audio: Language; subtitle: 'off' | 'en' | 'vi'; speed: number; autoplay: boolean; muted: boolean }
export const defaultPreferences: PlaybackPreferences = { audio: 'default', subtitle: 'off', speed: 1, autoplay: false, muted: false }
export const playbackSpeeds = [.5, .75, 1, 1.25, 1.5, 1.75, 2]
export function normalizePreferences(value: unknown): PlaybackPreferences {
  const input = value && typeof value === 'object' ? value as Partial<PlaybackPreferences> : {}
  return {
    audio: ['default', 'en', 'vi'].includes(input.audio || '') ? input.audio! : 'default',
    subtitle: ['off', 'en', 'vi'].includes(input.subtitle || '') ? input.subtitle! : 'off',
    speed: playbackSpeeds.includes(input.speed!) ? input.speed! : 1,
    autoplay: typeof input.autoplay === 'boolean' ? input.autoplay : false,
    muted: typeof input.muted === 'boolean' ? input.muted : false,
  }
}
const key = (scope: string) => `movie:playback-defaults:v1:${scope}`
export function readPreferences(scope?: string): PlaybackPreferences {
  if (!scope) return { ...defaultPreferences }
  try { return normalizePreferences(JSON.parse(localStorage.getItem(key(scope)) || 'null')) } catch { return { ...defaultPreferences } }
}
export function savePreferences(scope: string, value: PlaybackPreferences) { localStorage.setItem(key(scope), JSON.stringify(normalizePreferences(value))) }
export function clearPreferences(scope: string) { localStorage.removeItem(key(scope)) }
export function preferredTrack(tracks: { language?: string; lang?: string }[], language: string) {
  if (language === 'off' || language === 'default') return -1
  return tracks.findIndex(track => (track.language || track.lang || '').toLowerCase().split('-')[0] === language)
}
export function applyPlaybackDefaults(video: HTMLVideoElement, preferences: PlaybackPreferences) {
  video.playbackRate = preferences.speed
  video.muted = preferences.muted
  if (preferences.autoplay) void video.play().catch(() => { /* Browser policy can require an explicit Play gesture. */ })
}
