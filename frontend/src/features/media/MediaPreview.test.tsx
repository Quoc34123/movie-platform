// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MediaPreview } from './MediaPreview'
import { MediaPlayer } from './MediaPlayer'

const path = '/media/hls/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/master.m3u8'
const hls = vi.hoisted(() => ({ destroy: vi.fn(), loadSource: vi.fn(), attachMedia: vi.fn(), on: vi.fn() }))
vi.mock('hls.js', () => ({ default: class {
  static isSupported() { return true }
  static Events = { ERROR: 'error' }
  destroy = hls.destroy
  loadSource = hls.loadSource
  attachMedia = hls.attachMedia
  on = hls.on
} }))
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers() })

it('plays only the same-origin manifest and removes it when the preview expires', () => {
  vi.useFakeTimers()
  render(<MediaPreview grant={{ manifestUrl: path, expiresAt: new Date(Date.now() + 2000).toISOString() }} />)
  const element = screen.getByLabelText('Private Admin preview')
  expect(element).toHaveAttribute('src', path)
  act(() => { vi.advanceTimersByTime(2001) })
  expect(screen.getByRole('alert')).toHaveTextContent('Preview expired')
  expect(element).not.toHaveAttribute('src')
})

it('stops an active native player on navigation', () => {
  const { unmount } = render(<MediaPreview grant={{ manifestUrl: path, expiresAt: new Date(Date.now() + 120_000).toISOString() }} />)
  const element = screen.getByLabelText('Private Admin preview')
  unmount()
  expect(element).not.toHaveAttribute('src')
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
})

it('restarts an expired preview when a fresh grant uses the same manifest', () => {
  vi.useFakeTimers()
  const { rerender } = render(<MediaPreview grant={{ manifestUrl: path, expiresAt: new Date(Date.now() + 2000).toISOString() }} />)
  const expired = screen.getByLabelText('Private Admin preview')
  act(() => { vi.advanceTimersByTime(2001) })
  expect(expired).not.toHaveAttribute('src')
  expect(screen.getByRole('alert')).toHaveTextContent('Preview expired')
  rerender(<MediaPreview grant={{ manifestUrl: path, expiresAt: new Date(Date.now() + 5000).toISOString() }} />)
  expect(screen.getByLabelText('Private Admin preview')).toHaveAttribute('src', path)
  expect(screen.getByLabelText('Private Admin preview')).not.toBe(expired)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  act(() => { vi.advanceTimersByTime(5001) })
  expect(screen.getByLabelText('Private Admin preview')).not.toHaveAttribute('src')
})

it('extends expiry without recreating the player or resetting its current position', () => {
  vi.useFakeTimers()
  const first = { manifestUrl: path, expiresAt: new Date(Date.now() + 2000).toISOString() }
  const { rerender } = render(<MediaPlayer grant={first} label="Premium playback" expiredText="Expired" />)
  const element = screen.getByLabelText('Premium playback') as HTMLVideoElement
  element.currentTime = 15
  rerender(<MediaPlayer grant={{ ...first, expiresAt: new Date(Date.now() + 5000).toISOString() }} label="Premium playback" expiredText="Expired" />)
  act(() => { vi.advanceTimersByTime(2100) })
  expect(element).toHaveAttribute('src', path)
  expect(element.currentTime).toBe(15)
  expect(HTMLMediaElement.prototype.load).not.toHaveBeenCalled()
  act(() => { vi.advanceTimersByTime(3000) })
  expect(element).not.toHaveAttribute('src')
  expect(screen.getByRole('alert')).toHaveTextContent('Expired')
})

it.each(['https://other.example.test' + path, '//other.example.test' + path, '/media/originals/movie.mp4'])(
  'rejects an unexpected manifest destination %s', manifestUrl => {
    render(<MediaPreview grant={{ manifestUrl, expiresAt: new Date(Date.now() + 120_000).toISOString() }} />)
    expect(screen.getByRole('alert')).toHaveTextContent('invalid or expired')
    expect(screen.getByLabelText('Private Admin preview')).not.toHaveAttribute('src')
  },
)

it('loads hls.js only for browsers without native HLS and disposes it on navigation', async () => {
  vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('')
  const { unmount } = render(<MediaPreview grant={{ manifestUrl: path, expiresAt: new Date(Date.now() + 120_000).toISOString() }} />)
  await waitFor(() => expect(hls.attachMedia).toHaveBeenCalledWith(screen.getByLabelText('Private Admin preview')))
  expect(hls.loadSource).toHaveBeenCalledWith(path)
  unmount()
  expect(hls.destroy).toHaveBeenCalledTimes(1)
})

it('stops HLS requests on fatal player failure and offers explicit grant renewal', async () => {
  vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('')
  render(<MediaPreview grant={{ manifestUrl: path, expiresAt: new Date(Date.now() + 120_000).toISOString() }} />)
  await waitFor(() => expect(hls.on).toHaveBeenCalled())
  act(() => { hls.on.mock.calls[0][1]('error', { fatal: true }) })
  expect(hls.destroy).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Preview unavailable. Open preview again')
})

it('restarts HLS after a fatal error when preview access is reissued', async () => {
  vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('')
  const first = { manifestUrl: path, expiresAt: new Date(Date.now() + 60_000).toISOString() }
  const { rerender } = render(<MediaPreview grant={first} />)
  await waitFor(() => expect(hls.attachMedia).toHaveBeenCalledTimes(1))
  act(() => { hls.on.mock.calls[0][1]('error', { fatal: true }) })
  expect(screen.getByRole('alert')).toHaveTextContent('Preview unavailable')
  rerender(<MediaPreview grant={{ ...first, expiresAt: new Date(Date.now() + 120_000).toISOString() }} />)
  await waitFor(() => expect(hls.attachMedia).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(hls.loadSource).toHaveBeenLastCalledWith(path)
})
