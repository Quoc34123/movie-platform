// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { positionSubtitles } from './subtitlePosition'
afterEach(() => vi.unstubAllGlobals())
it('lifts automatic cues above controls and restores them without overriding authored placement', () => {
  class Cue { line: number | 'auto' = 'auto'; snapToLines = true }
  vi.stubGlobal('VTTCue', Cue)
  const automatic = new Cue(); const authored = new Cue(); authored.line = 10
  const track = Object.assign(new EventTarget(), { activeCues: [automatic, authored] })
  const tracks = Object.assign(new EventTarget(), { 0: track, length: 1 })
  const video = { textTracks: tracks, clientHeight: 500 } as unknown as HTMLVideoElement
  const restore = positionSubtitles(video, () => 100, true)
  expect(automatic.line).toBe(68); expect(automatic.snapToLines).toBe(false)
  expect(authored.line).toBe(10)
  restore?.(); expect(automatic.line).toBe('auto'); expect(automatic.snapToLines).toBe(true)
})
