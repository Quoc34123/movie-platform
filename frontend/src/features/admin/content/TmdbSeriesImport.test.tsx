// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { ApiError, identity } from '../../../services/identity'
import { AdminContext } from '../useAdminData'
import { TmdbSeriesImport } from './TmdbSeriesImport'

HTMLDialogElement.prototype.showModal = function () { this.open = true }
HTMLDialogElement.prototype.close = function () { this.open = false }

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const details = { tmdbId: 77, title: 'Fixture series', synopsis: 'Series overview', releaseYear: 2020, releaseDate: '2020-01-02', runtimeMinutes: null, genres: [], poster: null, backdrop: null, voteAverage: null }
const preview = { series: details, seasons: [{ tmdbId: 771, number: 1, title: 'First season', episodeCount: 2 }], specialsExcluded: true, importable: true, importedSeriesId: null }
const job = { jobId: 'a3644d64-0147-4a08-8218-e0473ad1c83c', tmdbId: 77, status: 'queued' as const, seriesId: null, seasonCount: 0, episodeCount: 0 }
function Location() { return <output aria-label="Current URL">{useLocation().search}</output> }
function show(path = '/admin/tv/import') {
  render(<MemoryRouter initialEntries={[path]}><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><TmdbSeriesImport /><Location /></AdminContext></MemoryRouter>)
}
async function select() {
  vi.spyOn(identity, 'tmdbSeriesSearch').mockResolvedValue({ items: [details], page: 1, totalPages: 1 })
  vi.spyOn(identity, 'tmdbSeries').mockResolvedValue(preview)
  fireEvent.change(screen.getByLabelText('Series title or TMDB ID'), { target: { value: 'Fixture' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search TMDB' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview Fixture series' }))
  await screen.findByText('First season')
}
it('previews seasons, explains specials, and enqueues one draft import with a reloadable URL', async () => {
  const enqueue = vi.spyOn(identity, 'tmdbSeriesImport').mockResolvedValue(job)
  vi.spyOn(identity, 'tmdbSeriesImportStatus').mockResolvedValue({ ...job, status: 'succeeded', seriesId: 'series-id', seasonCount: 1, episodeCount: 2 })
  show(); await select()
  expect(screen.getByText(/Season 0.*excluded/)).toBeVisible()
  const button = screen.getByRole('button', { name: 'Import series as drafts' })
  fireEvent.click(button); fireEvent.click(button)
  expect(await screen.findByRole('link', { name: 'Open series and upload episodes' }, { timeout: 5000 })).toHaveAttribute('href', '/admin/movies/series-id')
  expect(screen.getByLabelText('Current URL')).toHaveTextContent(`job=${job.jobId}`)
  expect(enqueue).toHaveBeenCalledTimes(1)
})
it('restores a saved job and offers a safe retry after failure', async () => {
  vi.spyOn(identity, 'tmdbSeriesImportStatus').mockResolvedValue({ ...job, status: 'failed' })
  const enqueue = vi.spyOn(identity, 'tmdbSeriesImport').mockResolvedValue(job)
  show(`/admin/tv/import?job=${job.jobId}`)
  fireEvent.click(await screen.findByRole('button', { name: 'Retry import' }))
  await waitFor(() => expect(enqueue).toHaveBeenCalledWith(77))
})
it('lets an administrator dismiss an unavailable saved job and start another import', async () => {
  vi.spyOn(identity, 'tmdbSeriesImportStatus').mockRejectedValue(new ApiError(404, 'Not found'))
  show(`/admin/tv/import?job=${job.jobId}`)
  fireEvent.click(await screen.findByRole('button', { name: 'Dismiss task' }, { timeout: 5000 }))
  await select()
  expect(screen.getByRole('button', { name: 'Import series as drafts' })).toBeEnabled()
})
it('prevents import when the hierarchy exceeds limits or the series already exists', async () => {
  vi.spyOn(identity, 'tmdbSeries').mockResolvedValue({ ...preview, importable: false })
  show()
  fireEvent.change(screen.getByLabelText('Search by'), { target: { value: 'id' } })
  fireEvent.change(screen.getByLabelText('Series title or TMDB ID'), { target: { value: '77' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search TMDB' }))
  expect(await screen.findByRole('button', { name: 'Import series as drafts' })).toBeDisabled()
  expect(screen.getByText(/50 seasons and 1,000 episodes/)).toBeVisible()
})
it('rejects invalid IDs locally and cancels preview reads when leaving', async () => {
  const request = vi.spyOn(identity, 'tmdbSeries').mockImplementation(() => new Promise(() => {}))
  show()
  fireEvent.change(screen.getByLabelText('Search by'), { target: { value: 'id' } })
  fireEvent.change(screen.getByLabelText('Series title or TMDB ID'), { target: { value: '-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search TMDB' }))
  expect(request).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Series title or TMDB ID'), { target: { value: '77' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search TMDB' }))
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
  const signal = request.mock.calls[0][1]!
  cleanup(); expect(signal.aborted).toBe(true)
})
