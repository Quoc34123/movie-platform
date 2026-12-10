// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { WatchPage } from './WatchPage'
import { identity } from '../../services/identity'

vi.mock('../media/MediaPlayer', () => ({ MediaPlayer: ({ label }: { label: string }) => <div aria-label={label}>Player</div> }))
afterEach(async () => { await act(async () => { cleanup() }); vi.restoreAllMocks(); vi.useRealTimers() })
const account = { id: 'account', email: 'a@example.test', role: 'VIEWER' as const, emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
const grant = () => ({ id: 'session', movieId: 'movie', assetId: 'asset', manifestUrl: '/media/hls/a/b/master.m3u8', expiresAt: new Date(Date.now() + 120_000).toISOString() })
function mount() { return render(<MemoryRouter initialEntries={['/watch/movie']}><Routes><Route path="/watch/:movieId" element={<WatchPage account={account} />} /></Routes></MemoryRouter>) }

it('starts playback for the selected profile and closes it on navigation', async () => {
  const start = vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  const close = vi.spyOn(identity, 'closePlayback').mockResolvedValue()
  const { unmount } = mount()
  fireEvent.change(screen.getByLabelText('Viewing profile'), { target: { value: 'p2' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(screen.getByLabelText('Premium playback')).toBeInTheDocument()
  expect(start).toHaveBeenCalledWith('p2', 'movie')
  await act(async () => { unmount() }); expect(close).toHaveBeenCalledWith('session')
})

it('renews after sixty seconds and stops when a live authorization recheck fails', async () => {
  vi.useFakeTimers()
  vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  const renew = vi.spyOn(identity, 'renewPlayback').mockImplementationOnce(async () => grant()).mockRejectedValue(new Error('revoked'))
  vi.spyOn(identity, 'closePlayback').mockResolvedValue()
  mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  await act(async () => { vi.advanceTimersByTime(60_000) })
  expect(renew).toHaveBeenCalledWith('session')
  expect(screen.getByLabelText('Premium playback')).toBeInTheDocument()
  await act(async () => { vi.advanceTimersByTime(60_000) })
  expect(screen.queryByLabelText('Premium playback')).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Playback stopped')
})

it('closes a session created after its page has already unmounted', async () => {
  let resolve!: (value: ReturnType<typeof grant>) => void
  vi.spyOn(identity, 'startPlayback').mockReturnValue(new Promise(done => { resolve = done }))
  const close = vi.spyOn(identity, 'closePlayback').mockResolvedValue()
  const { unmount } = mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  unmount()
  await act(async () => { resolve(grant()) })
  expect(close).toHaveBeenCalledWith('session')
})

it('shows safe authorization failure without a player', async () => {
  vi.spyOn(identity, 'startPlayback').mockRejectedValue(new Error('internal provider details'))
  mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(screen.getByRole('alert')).toHaveTextContent('Could not start playback')
  expect(screen.getByRole('alert')).not.toHaveTextContent('internal provider details')
  expect(screen.queryByLabelText('Premium playback')).not.toBeInTheDocument()
})

it('waits for Stop to finish before allowing a restart', async () => {
  const start = vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  let finish!: () => void
  vi.spyOn(identity, 'closePlayback').mockReturnValueOnce(new Promise(done => { finish = done })).mockResolvedValue()
  mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Stop playback' })) })
  expect(screen.getByRole('button', { name: 'Start Premium playback' })).toBeDisabled()
  expect(start).toHaveBeenCalledTimes(1)
  await act(async () => { finish() })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(start).toHaveBeenCalledTimes(2)
})

it('drains a delayed renewal response before Stop and restart can replace its cookie', async () => {
  vi.useFakeTimers()
  vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  let finish!: (value: ReturnType<typeof grant>) => void
  vi.spyOn(identity, 'renewPlayback').mockReturnValue(new Promise(done => { finish = done }))
  const close = vi.spyOn(identity, 'closePlayback').mockResolvedValue()
  mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  await act(async () => { vi.advanceTimersByTime(60_000) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Stop playback' })) })
  expect(screen.getByRole('button', { name: 'Start Premium playback' })).toBeDisabled()
  expect(close).not.toHaveBeenCalled()
  await act(async () => { finish(grant()) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(close).toHaveBeenCalledTimes(1)
  expect(screen.getByLabelText('Premium playback')).toBeInTheDocument()
})

it('drains late creation and closing across navigation before starting again', async () => {
  let created!: (value: ReturnType<typeof grant>) => void
  let closed!: () => void
  const start = vi.spyOn(identity, 'startPlayback').mockReturnValueOnce(new Promise(done => { created = done })).mockResolvedValue(grant())
  const close = vi.spyOn(identity, 'closePlayback').mockReturnValueOnce(new Promise(done => { closed = done })).mockResolvedValue()
  const old = mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  old.unmount()
  mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(start).toHaveBeenCalledTimes(1)
  await act(async () => { created(grant()) })
  expect(close).toHaveBeenCalledTimes(1)
  expect(start).toHaveBeenCalledTimes(1)
  await act(async () => { closed() })
  expect(start).toHaveBeenCalledTimes(2)
  expect(screen.getByLabelText('Premium playback')).toBeInTheDocument()
})

it('retries an unacknowledged close before starting again', async () => {
  const start = vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  const close = vi.spyOn(identity, 'closePlayback').mockRejectedValueOnce(new Error('network')).mockResolvedValue()
  mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Stop playback' })) })
  expect(screen.getByRole('alert')).toHaveTextContent('Could not confirm Stop')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(close).toHaveBeenCalledTimes(2)
  expect(start).toHaveBeenCalledTimes(2)
  expect(close.mock.invocationCallOrder[1]).toBeLessThan(start.mock.invocationCallOrder[1])
})
