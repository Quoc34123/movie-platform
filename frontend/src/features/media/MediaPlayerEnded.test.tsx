// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MediaPlayer } from './MediaPlayer'
afterEach(() => { cleanup(); vi.restoreAllMocks() })
it('samples and checkpoints the final position before reporting ended', () => {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  const order: string[] = []
  render(<MediaPlayer grant={{ manifestUrl: '/media/hls/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/master.m3u8', expiresAt: new Date(Date.now() + 120000).toISOString() }} label="Episode" expiredText="Expired" onPosition={() => order.push('position')} onCheckpoint={() => order.push('checkpoint')} onEnded={() => order.push('ended')} />)
  const video = screen.getByLabelText('Episode', { selector: 'video' })
  Object.defineProperty(video, 'duration', { value: 100 })
  Object.defineProperty(video, 'currentTime', { value: 100, writable: true })
  fireEvent.loadedMetadata(video)
  order.length = 0
  fireEvent.ended(video)
  expect(order).toEqual(['position', 'checkpoint', 'ended'])
})
