import { expect, it, vi } from 'vitest'
import { applyPlaybackDefaults, defaultPreferences, normalizePreferences, preferredTrack } from './playbackPreferences'
it('rejects unknown or corrupted stored values', () => {
  expect(normalizePreferences({ speed: 99, subtitle: 'unknown', autoplay: 'yes', audio: 'xx' })).toEqual(defaultPreferences)
  expect(normalizePreferences(null)).toEqual(defaultPreferences)
})
it('matches a supplied regional language without inventing missing tracks', () => {
  expect(preferredTrack([{ language: 'en-US' }, { language: 'vi' }], 'en')).toBe(0)
  expect(preferredTrack([{ language: 'en-US' }], 'vi')).toBe(-1)
  expect(preferredTrack([{ language: 'en' }], 'off')).toBe(-1)
})

it('applies actual speed and muted defaults, attempts autoplay only when enabled', async () => {
  const play = vi.fn().mockRejectedValue(new Error('Browser policy'))
  const video = { playbackRate: 1, muted: false, play } as unknown as HTMLVideoElement
  applyPlaybackDefaults(video, defaultPreferences)
  expect(play).not.toHaveBeenCalled()
  applyPlaybackDefaults(video, { ...defaultPreferences, speed: 1.5, muted: true, autoplay: true })
  expect(video.playbackRate).toBe(1.5)
  expect(video.muted).toBe(true)
  expect(play).toHaveBeenCalledOnce()
  await Promise.resolve()
})
