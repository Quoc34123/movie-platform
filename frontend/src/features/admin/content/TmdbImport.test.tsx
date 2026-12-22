// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { identity, ApiError } from '../../../services/identity'
import { AdminContext } from '../useAdminData'
import { TmdbImport } from './TmdbImport'
const movie = { tmdbId: 45745, title: 'Sintel', synopsis: 'A journey.', releaseYear: 2010, releaseDate: '2010-09-30', runtimeMinutes: 14, genres: [{ tmdbId: 16, name: 'Animation' }], poster: null, backdrop: null, voteAverage: 7.4 }
beforeEach(() => {
 Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
 Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
function mount() { render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><TmdbImport /></AdminContext></MemoryRouter>) }
it('validates searches, previews authoritative metadata and shows an existing import after conflict', async () => {
 const search = vi.spyOn(identity, 'tmdbSearch').mockResolvedValue({ items: [movie], page: 1, totalPages: 2 })
 const detail = vi.spyOn(identity, 'tmdbMovie').mockResolvedValueOnce({ movie, importedMovieId: null }).mockResolvedValueOnce({ movie, importedMovieId: 'existing' })
 const write = vi.spyOn(identity, 'tmdbImport').mockRejectedValue(new ApiError(409, 'Already imported'))
 mount()
 fireEvent.change(screen.getByLabelText('Movie title or TMDB ID'), { target: { value: 'x' } })
 fireEvent.submit(screen.getByRole('button', { name: 'Search TMDB' }).closest('form')!)
 expect(search).not.toHaveBeenCalled()
 fireEvent.change(screen.getByLabelText('Movie title or TMDB ID'), { target: { value: 'Sintel' } })
 fireEvent.submit(screen.getByRole('button', { name: 'Search TMDB' }).closest('form')!)
 fireEvent.click(await screen.findByRole('button', { name: 'Preview Sintel' }))
 expect(await screen.findByText('14 minutes')).toBeInTheDocument()
 expect(detail).toHaveBeenCalledWith(45745, expect.any(AbortSignal))
 fireEvent.click(screen.getByRole('button', { name: 'Import as draft' }))
 await screen.findByRole('link', { name: 'Open existing movie' })
 expect(write).toHaveBeenCalledTimes(1)
 expect(screen.getByRole('button', { name: 'Already imported' })).toBeDisabled()
 await waitFor(() => expect(detail).toHaveBeenCalledTimes(2))
})
it('opens a direct TMDB ID without search and blocks double imports', async () => {
 const search = vi.spyOn(identity, 'tmdbSearch')
 vi.spyOn(identity, 'tmdbMovie').mockResolvedValue({ movie, importedMovieId: null })
 const write = vi.spyOn(identity, 'tmdbImport').mockImplementation(() => new Promise(() => {}))
 mount()
 fireEvent.change(screen.getByLabelText('Search by'), { target: { value: 'id' } })
 fireEvent.change(screen.getByLabelText('Movie title or TMDB ID'), { target: { value: '45745' } })
 fireEvent.submit(screen.getByRole('button', { name: 'Search TMDB' }).closest('form')!)
 const button = await screen.findByRole('button', { name: 'Import as draft' })
 fireEvent.click(button); fireEvent.click(button)
 expect(search).not.toHaveBeenCalled()
 expect(write).toHaveBeenCalledTimes(1)
})
it('aborts an old search and ignores stale results', async () => {
 let oldSignal: AbortSignal | undefined
 let resolveOld!: (value: { items: typeof movie[]; page: number; totalPages: number }) => void
 vi.spyOn(identity, 'tmdbSearch').mockImplementationOnce((_q, _page, signal) => { oldSignal = signal; return new Promise(resolve => { resolveOld = resolve }) }).mockResolvedValueOnce({ items: [{ ...movie, title: 'New result' }], page: 1, totalPages: 1 })
 mount()
 const input = screen.getByLabelText('Movie title or TMDB ID'), form = screen.getByRole('button', { name: 'Search TMDB' }).closest('form')!
 fireEvent.change(input, { target: { value: 'Old title' } }); fireEvent.submit(form)
 fireEvent.change(input, { target: { value: 'New title' } }); fireEvent.submit(form)
 expect(oldSignal?.aborted).toBe(true)
 await screen.findByRole('button', { name: 'Preview New result' })
 resolveOld({ items: [movie], page: 1, totalPages: 1 })
 await waitFor(() => expect(screen.queryByRole('button', { name: 'Preview Sintel' })).not.toBeInTheDocument())
})
it('retries a failed detail read without importing or repeating the search', async () => {
 const search = vi.spyOn(identity, 'tmdbSearch')
 const detail = vi.spyOn(identity, 'tmdbMovie').mockRejectedValueOnce(new ApiError(502, 'Unavailable')).mockResolvedValueOnce({ movie, importedMovieId: null })
 const write = vi.spyOn(identity, 'tmdbImport')
 mount()
 fireEvent.change(screen.getByLabelText('Search by'), { target: { value: 'id' } })
 fireEvent.change(screen.getByLabelText('Movie title or TMDB ID'), { target: { value: '45745' } })
 fireEvent.submit(screen.getByRole('button', { name: 'Search TMDB' }).closest('form')!)
 fireEvent.click(await screen.findByRole('button', { name: 'Retry details' }))
 expect(await screen.findByText('14 minutes')).toBeInTheDocument()
 expect(detail).toHaveBeenCalledTimes(2)
 expect(search).not.toHaveBeenCalled()
 expect(write).not.toHaveBeenCalled()
})
it('stops pagination at the TMDB page limit', async () => {
 vi.spyOn(identity, 'tmdbSearch').mockResolvedValue({ items: [movie], page: 500, totalPages: 900 })
 mount()
 fireEvent.change(screen.getByLabelText('Movie title or TMDB ID'), { target: { value: 'Sintel' } })
 fireEvent.submit(screen.getByRole('button', { name: 'Search TMDB' }).closest('form')!)
 expect(await screen.findByRole('button', { name: 'Next page' })).toBeDisabled()
})

it('searches numeric movie titles without interpreting them as provider identifiers', async () => {
 const search = vi.spyOn(identity, 'tmdbSearch').mockResolvedValue({ items: [], page: 1, totalPages: 0 })
 const detail = vi.spyOn(identity, 'tmdbMovie')
 mount()
 fireEvent.change(screen.getByLabelText('Movie title or TMDB ID'), { target: { value: '1917' } })
 fireEvent.submit(screen.getByRole('button', { name: 'Search TMDB' }).closest('form')!)
 await waitFor(() => expect(search).toHaveBeenCalledWith('1917', 1, expect.any(AbortSignal)))
 expect(detail).not.toHaveBeenCalled()
})
