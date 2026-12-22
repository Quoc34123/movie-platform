// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { identity } from '../../../services/identity'
import { AdminContext } from '../../admin/useAdminData'
import { MediaLibraryPage } from './MediaLibraryPage'
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const asset = { id: '11111111-1111-4111-8111-111111111111', movieId: '22222222-2222-4222-8222-222222222222', fileName: 'Feature.mp4', state: 'processing', kind: 'FULL' as const, bytes: 1024, contentType: 'video/mp4', createdAt: '2026-12-13T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z' }
function page() { return render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><MediaLibraryPage /></AdminContext></MemoryRouter>) }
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
