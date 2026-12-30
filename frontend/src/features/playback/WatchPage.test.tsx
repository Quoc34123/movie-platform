// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Playback, WatchPage } from './WatchPage'
import { catalog } from '../../services/catalog'
import { series } from '../../services/series'
import { identity } from '../../services/identity'

vi.mock('../media/MediaPlayer', () => ({ MediaPlayer: ({ label, onEnded, onPosition, onCheckpoint }: { label: string; onEnded?: () => void; onPosition?: (p: {positionSeconds: number; durationSeconds: number}) => void; onCheckpoint?: () => void }) => <div aria-label={label}>Player<button onClick={() => { onPosition?.({ positionSeconds: 100, durationSeconds: 100 }); onCheckpoint?.(); onEnded?.() }}>Finish media</button></div> }))
afterEach(async () => { await act(async () => { cleanup() }); sessionStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers() })
const account = { id: 'account', email: 'a@example.test', role: 'VIEWER' as const, emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
const grant = () => ({ id: 'session', movieId: 'movie', assetId: 'asset', manifestUrl: '/media/hls/a/b/master.m3u8', expiresAt: new Date(Date.now() + 120_000).toISOString() })
beforeEach(() => { vi.spyOn(catalog, 'movie').mockResolvedValue({ id: 'movie', title: 'Movie', synopsis: '', releaseYear: 2026, genres: [], createdAt: '' }) })
async function mount() { let result!: ReturnType<typeof render>; await act(async () => { result = render(<MemoryRouter initialEntries={['/watch/movie']}><Routes><Route path="/watch/:movieId" element={<WatchPage account={account} />} /></Routes></MemoryRouter>); }); return result }

it('starts playback for the selected profile and closes it on navigation', async () => {
  const start = vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  const close = vi.spyOn(identity, 'closePlayback').mockResolvedValue()
  const { unmount } = await mount()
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
  await mount()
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
  const { unmount } = await mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  unmount()
  await act(async () => { resolve(grant()) })
  expect(close).toHaveBeenCalledWith('session')
})

it('shows safe authorization failure without a player', async () => {
  vi.spyOn(identity, 'startPlayback').mockRejectedValue(new Error('internal provider details'))
  await mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(screen.getByRole('alert')).toHaveTextContent('Could not start playback')
  expect(screen.getByRole('alert')).not.toHaveTextContent('internal provider details')
  expect(screen.queryByLabelText('Premium playback')).not.toBeInTheDocument()
})

it('waits for Stop to finish before allowing a restart', async () => {
  const start = vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  let finish!: () => void
  vi.spyOn(identity, 'closePlayback').mockReturnValueOnce(new Promise(done => { finish = done })).mockResolvedValue()
  await mount()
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
  await mount()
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
  const old = await mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  old.unmount()
  await mount()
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
  await mount()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Stop playback' })) })
  expect(screen.getByRole('alert')).toHaveTextContent('Could not confirm Stop')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(close).toHaveBeenCalledTimes(2)
  expect(start).toHaveBeenCalledTimes(2)
  expect(close.mock.invocationCallOrder[1]).toBeLessThan(start.mock.invocationCallOrder[1])
})

it('resolves a parent series to the selected profile resume episode before creating a session', async () => {
  vi.mocked(catalog.movie).mockImplementation(async id => ({ id, title: id, synopsis: '', releaseYear: 2026, genres: [], createdAt: '', contentType: id === 'movie' ? 'SERIES' : 'EPISODE' }))
  const resume = vi.spyOn(identity, 'seriesResume').mockResolvedValue({ seriesId: 'movie', episodeId: 'ep2', positionSeconds: 30, progress: [] })
  vi.spyOn(series, 'context').mockRejectedValue(new Error('unavailable'))
  const start = vi.spyOn(identity, 'startPlayback').mockResolvedValue(grant())
  vi.spyOn(identity, 'closePlayback').mockResolvedValue()
  await mount()
  expect(resume).toHaveBeenCalledWith('p1', 'movie', expect.any(AbortSignal))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  expect(start).toHaveBeenCalledWith('p1', 'ep2')
  expect(start).not.toHaveBeenCalledWith('p1', 'movie')
})

it('flushes the completed episode and awaits close before advancing', async () => {
  vi.spyOn(identity, 'startPlayback').mockResolvedValue({ ...grant(), writeEpoch: 'epoch' })
  vi.spyOn(identity, 'watchProgress').mockResolvedValue({ movieId: 'ep', sessionId: 'session', writeEpoch: 'epoch', positionSeconds: 0, durationSeconds: 100, completed: false, updatedAt: '' })
  const save = vi.spyOn(identity, 'saveProgress').mockResolvedValue()
  let closed!: () => void
  const close = vi.spyOn(identity, 'closePlayback').mockReturnValue(new Promise(done => { closed = done }))
  const advance = vi.fn()
  render(<MemoryRouter><Playback movieId="ep" profileId="p2" mode="FULL" verified onEnded={advance} /></MemoryRouter>)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start Premium playback' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Finish media' })) })
  expect(save).toHaveBeenCalledWith('p2', 'ep', expect.objectContaining({ positionSeconds: 100, durationSeconds: 100 }))
  expect(save.mock.invocationCallOrder[0]).toBeLessThan(close.mock.invocationCallOrder[0])
  expect(advance).not.toHaveBeenCalled()
  await act(async () => { closed() })
  expect(advance).toHaveBeenCalledOnce()
})
it('shows cross-season links with autoplay off and the same profile', async () => {
  vi.mocked(catalog.movie).mockResolvedValue({ id: 'movie', title: 'Episode', contentType: 'EPISODE', synopsis: '', releaseYear: 2026, genres: [], createdAt: '' })
  const episode = { id: 'movie', seriesId: 'show', seasonId: 's1', seasonNumber: 1, number: 9, title: 'Finale', synopsis: '', releaseYear: 2026, published: true, poster: null }
  vi.spyOn(series, 'context').mockResolvedValue({ episode, series: { id: 'show', title: 'The Show', poster: null, backdrop: null }, previous: null, next: { ...episode, id: 's2ep1', seasonId: 's2', seasonNumber: 2, number: 1 } })
  const start = vi.spyOn(identity, 'startPlayback')
  await mount()
  expect(screen.getByLabelText('Autoplay next episode')).not.toBeChecked()
  expect(screen.getByRole('link', { name: 'Next episode' })).toHaveAttribute('href', '/watch/s2ep1?profile=p1')
  expect(start).not.toHaveBeenCalled()
})
it('shows the series episode picker only in the viewing page and preserves the profile', async () => {
  vi.mocked(catalog.movie).mockResolvedValue({ id: 'movie', title: 'Return', contentType: 'EPISODE', synopsis: '', releaseYear: 2026, genres: [], createdAt: '' })
  const episode = { id: 'movie', seriesId: 'show', seasonId: 's2', seasonNumber: 2, number: 3, title: 'Return', synopsis: '', releaseYear: 2026, published: true, poster: null }
  vi.spyOn(series, 'context').mockResolvedValue({ episode, series: { id: 'show', title: 'The Show', poster: null, backdrop: null }, previous: null, next: null })
  vi.spyOn(series, 'seasons').mockResolvedValue({ seriesId: 'show', seasons: [{ id: 's1', seriesId: 'show', number: 1, title: 'First', episodes: [{ ...episode, id: 'pilot', seasonId: 's1', seasonNumber: 1, number: 1, title: 'Pilot' }] }, { id: 's2', seriesId: 'show', number: 2, title: 'Second', episodes: [episode] }] })
  vi.spyOn(identity, 'seriesResume').mockResolvedValue({ seriesId: 'show', episodeId: 'movie', positionSeconds: 0, progress: [] })
  await mount()
  expect(await screen.findByRole('region', { name: 'Episodes' })).toBeVisible()
  expect(screen.getByLabelText('Season')).toHaveValue('s2')
  expect(screen.getByRole('link', { name: 'Episode 3: Return' })).toHaveAttribute('aria-current', 'true')
  fireEvent.change(screen.getByLabelText('Season'), { target: { value: 's1' } })
  expect(screen.getByRole('link', { name: 'Episode 1: Pilot' })).toHaveAttribute('href', '/watch/pilot?profile=p1')
})
