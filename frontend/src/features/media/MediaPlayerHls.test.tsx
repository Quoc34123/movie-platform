// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { MediaPlayer } from './MediaPlayer'
const handlers = vi.hoisted(() => new Map<string, () => void>())
const selected = vi.hoisted(() => ({ audio: 0, subtitle: -1, quality: -1, display: false }))
vi.mock('hls.js', () => ({ default: class {
  static isSupported() { return true }
  static Events = { ERROR: 'error', MANIFEST_PARSED: 'manifest', LEVEL_SWITCHED: 'level', LEVELS_UPDATED: 'levels', AUDIO_TRACKS_UPDATED: 'audio', AUDIO_TRACK_SWITCHED: 'audio-switch', SUBTITLE_TRACKS_UPDATED: 'subs', SUBTITLE_TRACK_SWITCH: 'subs-switch' }
  levels = [{ height: 720, bitrate: 1000000 }, { height: 1080, bitrate: 2000000 }]
  audioTracks = [{ name: 'English', lang: 'en' }, { name: 'Japanese', lang: 'ja' }]
  subtitleTracks = [{ name: 'English', lang: 'en' }]
  currentLevel = -1; manualLevel = -1; autoLevelEnabled = true
  get audioTrack() { return selected.audio }; set audioTrack(value: number) { selected.audio = value }
  get subtitleTrack() { return selected.subtitle }; set subtitleTrack(value: number) { selected.subtitle = value }
  get subtitleDisplay() { return selected.display }; set subtitleDisplay(value: boolean) { selected.display = value }
  on(event: string, callback: () => void) { handlers.set(event, callback) }
  loadSource() {}; attachMedia() {}; destroy() {}
} }))
afterEach(() => { cleanup(); handlers.clear(); vi.restoreAllMocks() })
it('populates real engine capabilities and sends audio/subtitle selections to hls.js', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('')
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  render(<MediaPlayer grant={{ manifestUrl: '/media/hls/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/master.m3u8', expiresAt: new Date(Date.now() + 120000).toISOString() }} label="HLS test" expiredText="Expired" />)
  await waitFor(() => expect(handlers.has('manifest')).toBe(true))
  act(() => handlers.get('manifest')?.())
  await userEvent.click(screen.getByRole('button', { name: 'Playback settings' }))
  expect(screen.getByLabelText('Video quality')).toBeEnabled()
  await userEvent.selectOptions(screen.getByLabelText('Audio language'), '1'); expect(selected.audio).toBe(1)
  await userEvent.selectOptions(screen.getByLabelText('Subtitles'), '0'); expect(selected.subtitle).toBe(0); expect(selected.display).toBe(true)
  await userEvent.selectOptions(screen.getByLabelText('Subtitles'), '-1'); expect(selected.subtitle).toBe(-1); expect(selected.display).toBe(false)
})
