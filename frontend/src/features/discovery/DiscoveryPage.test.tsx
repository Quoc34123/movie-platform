// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { catalog } from '../../services/catalog'
import { DiscoveryExperience, DiscoveryPage } from './DiscoveryPage'
const movie = { id: 'one', title: 'First story', synopsis: 'A journey.', releaseYear: 2024, genres: [{ id: 'g', name: 'Drama' }], createdAt: '' }
afterEach(() => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks() })
it('uses the profile chosen before discovery for details and playback links', async () => {
  vi.spyOn(catalog, 'genres').mockResolvedValue({ items: movie.genres, nextCursor: null })
  vi.spyOn(catalog, 'movies').mockResolvedValue({ items: [movie], nextCursor: null })
  sessionStorage.setItem('movie:viewing-profile:discovery-viewer', 'family')
  render(<MemoryRouter><DiscoveryPage mode="movies" account={{ id: 'discovery-viewer', email: 'a@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'main', name: 'Main' }, { id: 'family', name: 'Family' }] }} /></MemoryRouter>)
  expect(screen.queryByLabelText('Viewing profile')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Open My List' })).not.toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'View First story details' })).toHaveAttribute('href', '/movies/one')
  expect(screen.getByRole('link', { name: 'Play First story' })).toHaveAttribute('href', '/watch/one?profile=family')
})
function setup(url = '/movies') {
  vi.spyOn(catalog, 'genres').mockResolvedValue({ items: movie.genres, nextCursor: null })
  render(<MemoryRouter initialEntries={[url]}><DiscoveryPage mode="movies" account={null} /></MemoryRouter>)
}
it('keeps public discovery usable while waiting to enable account actions', async () => {
  vi.spyOn(catalog, 'genres').mockResolvedValue({ items: movie.genres, nextCursor: null })
  vi.spyOn(catalog, 'movies').mockResolvedValue({ items: [movie], nextCursor: null })
  render(<MemoryRouter><DiscoveryPage mode="movies" account={null} restoring /></MemoryRouter>)
  expect(await screen.findByRole('link', { name: 'First story' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Restoring session to save First story' })).toBeDisabled()
  expect(screen.queryByRole('link', { name: 'Sign in to save First story' })).not.toBeInTheDocument()
})
it('keeps pagination available when a URL year filter excludes loaded titles', async () => {
  const load = vi.spyOn(catalog, 'movies').mockResolvedValueOnce({ items: [movie], nextCursor: 'next' }).mockResolvedValueOnce({ items: [{ ...movie, id: 'two', title: 'New story', releaseYear: 2025 }], nextCursor: null })
  setup('/movies?year=2025')
  await screen.findByRole('heading', { name: 'No matching titles' })
  await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
  expect(await screen.findByRole('link', { name: 'New story' })).toBeInTheDocument()
  expect(load.mock.calls[1][1]).toBe('next')
  expect(screen.getByLabelText('Country')).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('1 result · 2 loaded')
})
it('retries initial failures and preserves loaded records after pagination failures', async () => {
  vi.spyOn(catalog, 'movies').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ items: [movie], nextCursor: 'next' }).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ items: [movie], nextCursor: null })
  setup()
  await userEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' }))
  await screen.findByRole('link', { name: 'First story' })
  await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
  const error = await screen.findByRole('alert')
  expect(screen.getByRole('link', { name: 'First story' })).toBeInTheDocument()
  await userEvent.click(within(error).getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('1 result · 1 loaded')).toBeInTheDocument()
})
it('retains both criteria when URL filters change within the same render', () => {
  render(<MemoryRouter><DiscoveryExperience mode="discover" account={null} demo items={[{ ...movie, kind: 'movie', country: 'Japan', language: 'Japanese' }]} genres={movie.genres} loading={false} error={false} hasMore={false} loadMore={() => {}} retry={() => {}} /></MemoryRouter>)
  act(() => {
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'Japan' } })
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'Japanese' } })
  })
  expect(screen.getByRole('button', { name: 'Remove Country filter' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Remove Language filter' })).toBeInTheDocument()
})

it('loads the real series catalog for TV and preserves series cards', async () => {
  const load = vi.spyOn(catalog, 'movies').mockResolvedValue({ items: [{ ...movie, contentType: 'SERIES' }], nextCursor: null })
  vi.spyOn(catalog, 'genres').mockResolvedValue({ items: [], nextCursor: null })
  render(<MemoryRouter><DiscoveryPage mode="tv" account={null} /></MemoryRouter>)
  expect(await screen.findByRole('link', { name: 'First story' })).toBeInTheDocument()
  expect(load).toHaveBeenCalledWith(expect.any(AbortSignal), undefined, undefined, 'SERIES')
  expect(screen.queryByText('TV series are coming soon')).not.toBeInTheDocument()
})
