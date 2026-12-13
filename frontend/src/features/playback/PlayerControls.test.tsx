// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MediaPlayer } from '../media/MediaPlayer'
const grant = { manifestUrl: '/media/hls/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/master.m3u8', expiresAt: new Date(Date.now() + 120000).toISOString() }
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) { Object.defineProperty(this, 'paused', { configurable: true, value: true }); this.dispatchEvent(new Event('pause')) })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) { Object.defineProperty(this, 'paused', { configurable: true, value: false }); this.dispatchEvent(new Event('playing')) })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })
function setup() {
  const checkpoint = vi.fn(); const position = vi.fn()
  render(<MediaPlayer grant={grant} label="Test movie" expiredText="Expired" resumePosition={30} onCheckpoint={checkpoint} onPosition={position} />)
  const video = screen.getByLabelText('Test movie') as HTMLVideoElement
  Object.defineProperty(video, 'duration', { configurable: true, value: 120 })
  fireEvent.loadedMetadata(video)
  return { video, checkpoint, position }
}
it('restores position and controls actual seeking, muting, speed, pause and checkpoints', async () => {
  const { video, checkpoint, position } = setup()
  expect(video.currentTime).toBe(30)
  await userEvent.click(screen.getByRole('button', { name: 'Skip forward 10 seconds' })); expect(video.currentTime).toBe(40)
  fireEvent.change(screen.getByRole('slider', { name: 'Seek video' }), { target: { value: '75' } }); expect(video.currentTime).toBe(75)
  fireEvent.seeked(video); expect(position).toHaveBeenLastCalledWith({ positionSeconds: 75, durationSeconds: 120 }); expect(checkpoint).toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Mute' })); expect(video.muted).toBe(true)
  await userEvent.click(screen.getByRole('button', { name: 'Playback settings' }))
  await userEvent.selectOptions(screen.getByLabelText('Playback speed'), '1.5'); expect(video.playbackRate).toBe(1.5)
  expect(screen.getByLabelText('Video quality')).toBeDisabled(); expect(screen.getByLabelText('Subtitles')).toBeDisabled()
})
it('scopes keyboard shortcuts to the player and does not hijack range inputs', () => {
  const { video } = setup(); const controls = screen.getByRole('group', { name: 'Test movie controls' })
  fireEvent.keyDown(controls, { key: 'l' }); expect(video.currentTime).toBe(40)
  fireEvent.timeUpdate(video); fireEvent.keyDown(controls, { key: 'j' }); expect(video.currentTime).toBe(30)
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Seek video' }), { key: 'l' }); expect(video.currentTime).toBe(30)
  fireEvent.keyDown(document.body, { key: 'l' }); expect(video.currentTime).toBe(30)
})
it('hides controls after playback inactivity and reveals them on pointer movement', async () => {
  vi.useFakeTimers(); const { video } = setup()
  await act(async () => { await video.play() })
  const controls = screen.getByRole('group', { name: 'Test movie controls' })
  fireEvent.pointerMove(controls)
  act(() => vi.advanceTimersByTime(3100))
  expect(screen.getByRole('slider', { name: 'Seek video', hidden: true }).closest('[data-visible]')).toHaveAttribute('data-visible', 'false')
  fireEvent.pointerMove(controls)
  expect(screen.getByRole('slider', { name: 'Seek video' }).closest('[data-visible]')).toHaveAttribute('data-visible', 'true')
})
