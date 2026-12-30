// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { identity } from '../../../services/identity'
import { AdminContext } from '../useAdminData'
import { MovieSources } from './MovieSources'
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const movie = { id: '11111111-1111-4111-8111-111111111111', title: 'A film', synopsis: '', releaseYear: 2026, genres: [], published: true, createdAt: '' }
const asset = { id: 'asset', movieId: movie.id, kind: 'FULL' as const, state: 'processing', bytes: 1024, contentType: 'video/mp4', createdAt: '', expiresAt: '' }
function mount() {
  return render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><MovieSources movie={movie} /></AdminContext></MemoryRouter>)
}
it('keeps a ready source visible when a newer upload is still processing', async () => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValueOnce({ items: [asset], nextCursor: null }).mockResolvedValueOnce({ items: [{ ...asset, state: 'ready' }], nextCursor: null })
  mount()
  expect(await screen.findByText('Source ready')).toBeVisible()
  expect(screen.getByText('New upload: Processing')).toBeVisible()
  expect(identity.mediaAssets).toHaveBeenCalledWith(expect.objectContaining({ movieId: movie.id, kind: 'FULL', state: 'ready' }), expect.any(AbortSignal))
})
it('never treats a trailer as the full video source', async () => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [], nextCursor: null })
  mount()
  expect(await screen.findByText('No source')).toBeVisible()
  expect(identity.mediaAssets).toHaveBeenCalledWith({ movieId: movie.id, kind: 'FULL', limit: 1 }, expect.any(AbortSignal))
})
it('shows an unavailable status when the lookup fails, rather than claiming no source exists', async () => {
  vi.spyOn(identity, 'mediaAssets').mockRejectedValue(new Error('offline'))
  mount()
  await waitFor(() => expect(screen.getByText('Source status unavailable')).toBeVisible())
  expect(screen.queryByText('No source')).not.toBeInTheDocument()
})
