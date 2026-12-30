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

it('does not show buffering when fetching stalls while buffered video keeps playing', async () => {
  const { video } = setup()
  Object.defineProperty(video, 'readyState', { configurable: true, value: HTMLMediaElement.HAVE_ENOUGH_DATA })
  await act(async () => { await video.play() })
  fireEvent.stalled(video)
  expect(screen.queryByText('Buffering video')).not.toBeInTheDocument()
})

it('clears a waiting indicator when playback advances or the user pauses', async () => {
  const { video } = setup()
  await act(async () => { await video.play() })
  fireEvent.waiting(video)
  expect(screen.getByText('Buffering video')).toBeInTheDocument()
  video.currentTime = 31
  fireEvent.timeUpdate(video)
  expect(screen.queryByText('Buffering video')).not.toBeInTheDocument()
  fireEvent.waiting(video)
  act(() => video.pause())
  expect(screen.queryByText('Loading video')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Play video' })).toBeInTheDocument()
})

it('offers native video fullscreen on iPhone without the document fullscreen API', async () => {
  const enter = vi.fn(), exit = vi.fn()
  Object.defineProperty(HTMLVideoElement.prototype, 'webkitEnterFullscreen', { configurable: true, value: enter })
  Object.defineProperty(HTMLVideoElement.prototype, 'webkitExitFullscreen', { configurable: true, value: exit })
  try {
    const { video } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
    expect(enter).toHaveBeenCalledOnce()
    fireEvent(video, new Event('webkitbeginfullscreen'))
    await userEvent.click(screen.getByRole('button', { name: 'Exit fullscreen' }))
    expect(exit).toHaveBeenCalledOnce()
    fireEvent(video, new Event('webkitendfullscreen'))
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toBeInTheDocument()
  } finally {
    delete (HTMLVideoElement.prototype as HTMLVideoElement & { webkitEnterFullscreen?: unknown }).webkitEnterFullscreen
    delete (HTMLVideoElement.prototype as HTMLVideoElement & { webkitExitFullscreen?: unknown }).webkitExitFullscreen
    vi.unstubAllGlobals()
  }
})
