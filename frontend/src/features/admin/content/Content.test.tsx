// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { identity } from '../../../services/identity'
import { AdminContext } from '../useAdminData'
import { MovieManager } from './MovieManager'
import { MovieForm } from './MovieForm'
import { movieInput, sameEditableMovie } from './movieModel'
import { MovieActions } from './MovieActions'
import { MovieDetail } from './MovieDetail'

beforeEach(() => {
  vi.spyOn(identity, 'mediaAssets').mockResolvedValue({ items: [], nextCursor: null })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const movie = { id: '11111111-1111-4111-8111-111111111111', title: 'Original title', synopsis: 'Original synopsis', releaseYear: 2026, published: false, genres: [], createdAt: '2026-12-13T00:00:00Z' }
function context(children: React.ReactNode, initialEntries = ['/']) { return <MemoryRouter initialEntries={initialEntries}><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}>{children}</AdminContext></MemoryRouter> }
it('opens series creation directly from the catalog and saves a series without changing a hidden selector', async () => {
  vi.spyOn(identity, 'adminMovies').mockResolvedValue({ items: [], nextCursor: null })
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  const create = vi.spyOn(identity, 'adminCreateMovie').mockResolvedValue({ ...movie, contentType: 'SERIES' })
  render(context(<Routes><Route path="/admin/movies" element={<MovieManager />} /><Route path="/admin/movies/new" element={<MovieForm />} /><Route path="/admin/movies/:id" element={<p>Series saved</p>} /></Routes>, ['/admin/movies']))
  fireEvent.click(await screen.findByRole('link', { name: 'Create series' }))
  expect(await screen.findByLabelText('Content type')).toHaveValue('SERIES')
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New episodic series' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create series' }))
  await screen.findByText('Series saved')
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ title: 'New episodic series', contentType: 'SERIES' }))
})
it('validates contract fields by Unicode code points and rejects unsupported years', () => {
  expect(() => movieInput({ title: ' ', synopsis: '', releaseYear: '', genreIds: [], published: false })).toThrow('title')
  expect(() => movieInput({ title: 'Movie', synopsis: '', releaseYear: '2101', genreIds: [], published: false })).toThrow('year')
  expect(movieInput({ title: ' 😀 '.repeat(60), synopsis: '', releaseYear: '', genreIds: [], published: false }).releaseYear).toBeNull()
})
it('compares editable fields independently of genre ordering', () => {
  const first = { ...movie, genres: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }
  expect(sameEditableMovie(first, { ...first, genres: [...first.genres].reverse() })).toBe(true)
  expect(sameEditableMovie(movie, { ...movie, title: 'Changed' })).toBe(false)
})
it('loads the next server cursor instead of filtering a fabricated full catalog', async () => {
  const read = vi.spyOn(identity, 'adminMovies').mockResolvedValueOnce({ items: [movie], nextCursor: movie.id }).mockResolvedValueOnce({ items: [{ ...movie, id: 'next', title: 'Next page movie' }], nextCursor: null })
  render(context(<MovieManager />))
  await screen.findByText('Original title')
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await screen.findByText('Next page movie')
  expect(read).toHaveBeenLastCalledWith(movie.id, expect.any(AbortSignal))
})
it('creates only the supported payload and blocks a duplicate submission', async () => {
  let finish!: (value: typeof movie) => void
  const create = vi.spyOn(identity, 'adminCreateMovie').mockImplementation(() => new Promise(resolve => { finish = resolve }))
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  render(context(<MovieForm />))
  await screen.findByLabelText('Title')
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New movie' } })
  const form = screen.getByRole('button', { name: 'Create movie' }).closest('form')!
  fireEvent.submit(form); fireEvent.submit(form)
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
  expect(create).toHaveBeenCalledWith({ title: 'New movie', synopsis: '', releaseYear: null, genreIds: [], published: false, contentType: 'MOVIE' })
  await act(async () => finish(movie))
})
it('publishes the latest full record without overwriting its other fields', async () => {
  const fresh = { ...movie, title: 'Newer title', synopsis: 'Updated by another editor' }
  vi.spyOn(identity, 'adminMovie').mockResolvedValue(fresh)
  const replace = vi.spyOn(identity, 'adminReplaceMovie').mockResolvedValue({ ...fresh, published: true })
  render(context(<MovieActions movie={movie} onChanged={vi.fn()} />))
  fireEvent.click(screen.getByRole('button', { name: 'Actions for Original title' }))
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
  fireEvent.click(screen.getByRole('button', { name: 'Publish movie' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith(movie.id, { title: 'Newer title', synopsis: 'Updated by another editor', releaseYear: 2026, genreIds: [], published: true }))
})
it('blocks another create when the response is ambiguous', async () => {
  vi.spyOn(identity, 'adminCreateMovie').mockRejectedValue(new Error('Network lost'))
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  render(context(<MovieForm />))
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'New movie' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create movie' }))
  await screen.findByText(/Creation could not be confirmed/)
  expect(screen.getByRole('button', { name: 'Create movie' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Check newest catalog' })).toBeInTheDocument()
})
it('does not overwrite a movie changed since the editor opened', async () => {
  vi.spyOn(identity, 'adminMovie').mockResolvedValueOnce(movie).mockResolvedValueOnce({ ...movie, synopsis: 'Server change' })
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  const replace = vi.spyOn(identity, 'adminReplaceMovie')
  render(<MemoryRouter initialEntries={[`/admin/movies/${movie.id}/edit`]}><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><Routes><Route path="/admin/movies/:id/edit" element={<MovieForm />} /></Routes></AdminContext></MemoryRouter>)
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'My edit' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText(/This movie changed after you opened it/)
  expect(replace).not.toHaveBeenCalled()
})
it('creates series explicitly while keeping existing types immutable during edit', async () => {
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  const create = vi.spyOn(identity, 'adminCreateMovie').mockResolvedValue(movie)
  render(context(<MovieForm />))
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'New series' } })
  fireEvent.change(screen.getByLabelText('Content type'), { target: { value: 'SERIES' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create series' }))
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ contentType: 'SERIES' })))
  cleanup()
  const series = { ...movie, contentType: 'SERIES' as const }
  vi.spyOn(identity, 'adminMovie').mockResolvedValue(series)
  const replace = vi.spyOn(identity, 'adminReplaceMovie').mockResolvedValue(series)
  render(<MemoryRouter initialEntries={[`/admin/movies/${movie.id}/edit`]}><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><Routes><Route path="/admin/movies/:id/edit" element={<MovieForm />} /></Routes></AdminContext></MemoryRouter>)
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Updated series' } })
  expect(screen.queryByLabelText('Content type')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith(movie.id, expect.not.objectContaining({ contentType: expect.anything() })))
})
it('renders the series manager and links parent uploads only to a trailer', async () => {
  vi.spyOn(identity, 'adminMovie').mockResolvedValue({ ...movie, contentType: 'SERIES' })
  vi.spyOn(identity, 'adminSeasons').mockResolvedValue({ seriesId: movie.id, seasons: [] })
  render(<MemoryRouter initialEntries={[`/admin/movies/${movie.id}`]}><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><Routes><Route path="/admin/movies/:id" element={<MovieDetail />} /></Routes></AdminContext></MemoryRouter>)
  expect(await screen.findByRole('link', { name: 'Upload series trailer' })).toHaveAttribute('href', `/admin/uploads?movieId=${movie.id}&kind=TRAILER`)
  expect(screen.getByRole('region', { name: 'Seasons and episodes' })).toBeInTheDocument()
})
