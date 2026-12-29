// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ApiError, identity } from '../../../services/identity'
import { AdminContext } from '../../admin/useAdminData'
import { MediaLibraryPage } from './MediaLibraryPage'
beforeEach(() => {
  configure({ asyncUtilTimeout: 5000 })
  vi.spyOn(identity, 'adminEpisodeContext').mockRejectedValue(new ApiError(404, 'Not found'))
  vi.spyOn(identity, 'adminMovie').mockRejectedValue(new ApiError(404, 'Not found'))
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const asset = { id: '11111111-1111-4111-8111-111111111111', movieId: '22222222-2222-4222-8222-222222222222', fileName: 'Feature.mp4', state: 'processing', kind: 'FULL' as const, bytes: 1024, contentType: 'video/mp4', createdAt: '2026-12-13T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z' }
function page() { return render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><MediaLibraryPage /></AdminContext></MemoryRouter>) }
const movie = { id: asset.movieId, title: 'Recognizable film', synopsis: '', releaseYear: 2020, published: false, genres: [], createdAt: asset.createdAt, contentType: 'MOVIE' as const }
it('names an unpublished episode using its series and episode number in every media view', async () => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [asset], nextCursor: null })
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue(asset)
  vi.mocked(identity.adminMovie).mockResolvedValue({ ...movie, title: 'Pilot', contentType: 'EPISODE' })
  vi.mocked(identity.adminEpisodeContext).mockResolvedValue({
    episode: { id: asset.movieId, seriesId: 'show', seasonId: 'season', seasonNumber: 1, number: 3, title: 'Pilot', synopsis: '', releaseYear: null, published: false, poster: null },
    series: { id: 'show', title: 'The Series', poster: null, backdrop: null }, previous: null, next: null,
  })
  page()
  expect(await screen.findByRole('heading', { name: 'The Series (3)' })).toBeVisible()
  expect(screen.getByText(asset.fileName)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'List view' }))
  expect(within(screen.getByRole('table')).getByText('The Series (3)')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Inspect The Series (3)' }))
  expect(await screen.findByRole('heading', { level: 3, name: 'The Series (3)' })).toBeVisible()
})
it('identifies legacy videos by their catalog title in grid, list and details', async () => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [{ ...asset, fileName: null }], nextCursor: null })
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue({ ...asset, fileName: null })
  vi.mocked(identity.adminMovie).mockResolvedValue(movie)
  page()
  expect(await screen.findByRole('heading', { name: movie.title })).toBeVisible()
  expect(screen.getByText(asset.id)).toBeVisible()
  expect(screen.getByText('Original file name not saved')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'List view' }))
  expect(within(screen.getByRole('table')).getByText(movie.title)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: `Inspect ${movie.title}` }))
  expect(await screen.findByRole('heading', { level: 3, name: movie.title })).toBeVisible()
  expect(screen.getByRole('link', { name: movie.title })).toHaveAttribute('href', `/admin/movies/${asset.movieId}`)
})
it('shows the associated episode title and preserves original file names for multiple uploads', async () => {
  const second = { ...asset, id: '33333333-3333-4333-8333-333333333333', fileName: 'another-cut.mp4' }
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [asset, second], nextCursor: null })
  vi.mocked(identity.adminMovie).mockResolvedValue({ ...movie, title: 'The first episode', contentType: 'EPISODE' })
  page()
  await waitFor(() => expect(screen.getAllByRole('heading', { name: 'The first episode' })).toHaveLength(2))
  expect(screen.getByText(asset.fileName)).toBeVisible()
  expect(screen.getByText(second.fileName)).toBeVisible()
  expect(identity.adminMovie).toHaveBeenCalledTimes(1)
})
it('keeps unnamed videos distinct and inspectable when their catalog names cannot be loaded', async () => {
  const second = { ...asset, id: '33333333-3333-4333-8333-333333333333', fileName: null }
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [{ ...asset, fileName: null }, second], nextCursor: null })
  page()
  expect(await screen.findByRole('heading', { name: `Video ${asset.id}` })).toBeVisible()
  expect(screen.getByRole('heading', { name: `Video ${second.id}` })).toBeVisible()
  expect(screen.getByRole('button', { name: `Inspect Video ${asset.id}` })).toBeEnabled()
  expect(screen.queryByText('Name unavailable')).not.toBeInTheDocument()
})
it('does not wait for a slow title to display another video and cancels lookups when leaving', async () => {
  const second = { ...asset, id: '33333333-3333-4333-8333-333333333333', movieId: '44444444-4444-4444-8444-444444444444' }
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [{ ...asset, fileName: null }, second], nextCursor: null })
  vi.mocked(identity.adminMovie).mockImplementation(id => id === asset.movieId ? new Promise(() => {}) : Promise.resolve({ ...movie, id, title: 'Another film' }))
  const mounted = page()
  expect(await screen.findByRole('heading', { name: 'Another film' })).toBeVisible()
  expect(screen.getByRole('button', { name: `Inspect Video ${asset.id}` })).toBeEnabled()
  const pending = vi.mocked(identity.adminMovie).mock.calls.find(([id]) => id === asset.movieId)![1]!
  mounted.unmount()
  expect(pending.aborted).toBe(true)
})
it('loads renamed catalog titles again when the library is refreshed', async () => {
  vi.spyOn(identity, 'mediaAssets').mockImplementation(async () => ({ items: [{ ...asset }], nextCursor: null }))
  vi.mocked(identity.adminMovie).mockResolvedValueOnce(movie).mockResolvedValue({ ...movie, title: 'Renamed film' })
  page()
  await screen.findByRole('heading', { name: movie.title })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh library' }))
  expect(await screen.findByRole('heading', { name: 'Renamed film' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: movie.title })).not.toBeInTheDocument()
})
it('loads server inventory, switches views and follows the real cursor', async () => {
  const read = vi.spyOn(identity, 'mediaAssets').mockResolvedValueOnce({ items: [asset], nextCursor: asset.id }).mockResolvedValue({ items: [{ ...asset, fileName: 'Trailer.mp4' }], nextCursor: null })
  page(); await screen.findByText('Feature.mp4')
  fireEvent.click(screen.getByRole('button', { name: 'List view' }))
  expect(screen.getByRole('table')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await screen.findByText('Trailer.mp4')
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ before: asset.id }), expect.any(AbortSignal))
})
it('debounces filename search and sends real state filters', async () => {
  const read = vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [], nextCursor: null })
  page(); await screen.findByText('No matching media')
  fireEvent.change(screen.getByLabelText('Search media'), { target: { value: 'Feature' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Feature' }), expect.any(AbortSignal)))
  fireEvent.change(screen.getByLabelText('Processing status'), { target: { value: 'failed' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'failed' }), expect.any(AbortSignal)))
  fireEvent.change(screen.getByLabelText('Filter by movie UUID'), { target: { value: asset.movieId } })
  fireEvent.click(screen.getByRole('button', { name: 'Apply movie filter' }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ movieId: asset.movieId }), expect.any(AbortSignal)))
})
it('inspects real processing state without automatically requesting private playback', async () => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [asset], nextCursor: null })
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue(asset)
  const preview = vi.spyOn(identity, 'mediaPreview')
  page(); fireEvent.click(await screen.findByRole('button', { name: 'Inspect Feature.mp4' }))
  await screen.findByText(asset.movieId)
  expect(screen.getByText('processing')).toBeInTheDocument()
  expect(preview).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Preview video' })).not.toBeInTheDocument()
})
it('reopens pending multipart assets for explicit source reselection', async () => {
  const pending = { ...asset, state: 'pending_upload', uploadMode: 'MULTIPART' as const, bytes: 67_108_864 }
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [pending], nextCursor: null })
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue(pending)
  page(); fireEvent.click(await screen.findByRole('button', { name: 'Inspect Feature.mp4' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Resume upload' }))
  expect(screen.getByRole('dialog', { name: 'Resume media upload' })).toBeInTheDocument()
  expect(screen.getByLabelText('Choose video file')).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Resume upload' })).toBeDisabled()
  expect(screen.getByLabelText('Movie UUID')).toHaveValue(asset.movieId)
})

it('restarts failed preview on an explicit retry even when the grant fields are identical', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [{ ...asset, state: 'ready' }], nextCursor: null })
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue({ ...asset, state: 'ready' })
  const path = `/media/hls/${asset.id}/${asset.movieId}/master.m3u8`
  const grant = { manifestUrl: path, expiresAt: new Date(Date.now() + 60_000).toISOString() }
  const preview = vi.spyOn(identity, 'mediaPreview').mockImplementation(async () => ({ ...grant }))
  page(); fireEvent.click(await screen.findByRole('button', { name: 'Inspect Feature.mp4' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview video' }))
  const failed = await screen.findByLabelText('Private Admin preview')
  fireEvent.error(failed)
  expect(screen.getByRole('alert')).toHaveTextContent('Preview unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Preview video' }))
  await waitFor(() => expect(screen.getByLabelText('Private Admin preview')).toHaveAttribute('src', path))
  expect(screen.getByLabelText('Private Admin preview')).not.toBe(failed)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(preview).toHaveBeenCalledTimes(2)
})

it('requires explicit confirmation before deleting and removes the source from the library after acceptance', async () => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [asset], nextCursor: null })
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue(asset)
  const remove = vi.spyOn(identity, 'mediaDelete').mockResolvedValue({ ...asset, state: 'deleting' })
  page(); fireEvent.click(await screen.findByRole('button', { name: 'Inspect Feature.mp4' }))
  await screen.findByText(asset.movieId)
  fireEvent.click(screen.getByRole('button', { name: 'Delete source' }))
  expect(screen.getByRole('dialog', { name: 'Delete this media source?' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(remove).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Delete source' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete source' })[1]!)
  await screen.findByText('Deletion accepted. Playback is revoked; storage cleanup will finish in the background.')
  await waitFor(() => expect(remove).toHaveBeenCalledWith(asset.id))
  expect(screen.queryByText(asset.movieId)).not.toBeInTheDocument()
})

it('keeps the asset visible and reports an error when deletion is rejected', async () => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [asset], nextCursor: null })
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue(asset)
  const remove = vi.spyOn(identity, 'mediaDelete').mockRejectedValue(new Error('Storage unavailable'))
  page(); fireEvent.click(await screen.findByRole('button', { name: 'Inspect Feature.mp4' }))
  await screen.findByText(asset.movieId)
  fireEvent.click(screen.getByRole('button', { name: 'Delete source' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete source' })[1]!)
  expect(await screen.findByRole('status')).toHaveTextContent('Action could not be completed. Refresh the asset and try again.')
  expect(remove).toHaveBeenCalledWith(asset.id)
  expect(screen.getByText(asset.movieId)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Delete source' })).toBeInTheDocument()
})
