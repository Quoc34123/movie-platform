// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { catalog } from '../../services/catalog'
import { identity } from '../../services/identity'
import { HomePage } from './HomePage'
const films = ['First film', 'Second film'].map((title, index) => ({ id: `film-${index}`, title, synopsis: 'A remarkable journey.', releaseYear: 2025, genres: [{ id: 'adventure', name: 'Adventure' }], createdAt: '' }))
afterEach(() => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks() })
function setup() { vi.spyOn(catalog, 'movies').mockResolvedValue({ items: films, nextCursor: null }); vi.spyOn(catalog, 'genres').mockResolvedValue({ items: films[0].genres, nextCursor: null }); vi.spyOn(catalog, 'lists').mockResolvedValue({ items: [], nextCursor: null }); vi.spyOn(catalog, 'rankings').mockResolvedValue({ trending: [], popular: [] }) }
it('uses live film data, navigates hero slides and explains empty real rankings', async () => {
  setup(); render(<MemoryRouter><HomePage account={null} /></MemoryRouter>)
  expect(await screen.findByRole('heading', { level: 1, name: 'First film' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Next featured film' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Second film' })).toBeInTheDocument()
  expect(await screen.findByText('No films have viewing activity in the last 7 days yet.')).toBeInTheDocument()
  expect(screen.queryByText(/IMDb/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Development preview/)).not.toBeInTheDocument()
})
it('renders independently ranked movie and series cards in server order', async () => {
  setup()
  const ranked = [{ ...films[1], id: 'ranked-series', title: 'A ranked series', contentType: 'SERIES' as const, poster: '/series-poster.jpg' }, { ...films[0], id: 'ranked-film', title: 'A ranked film', contentType: 'MOVIE' as const, poster: '/film-poster.jpg' }]
  vi.mocked(catalog.rankings).mockResolvedValue({ trending: ranked, popular: [ranked[1]] })
  render(<MemoryRouter><HomePage account={null} /></MemoryRouter>)
  const trending = within(screen.getByRole('heading', { name: 'Trending Now' }).closest('section')!)
  expect(await trending.findAllByRole('heading', { level: 3 })).toHaveLength(2)
  expect(trending.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['A ranked series', 'A ranked film'])
  expect(trending.getByRole('link', { name: 'View A ranked series details' })).toHaveAttribute('href', '/movies/ranked-series')
  expect(trending.getByRole('link', { name: 'A ranked series' }).closest('article')!.querySelector('img')).toHaveAttribute('src', '/series-poster.jpg')
  const popular = within(screen.getByRole('heading', { name: 'Popular Movies' }).closest('section')!)
  expect(popular.getByRole('heading', { name: 'A ranked film' })).toBeInTheDocument()
  expect(popular.queryByRole('heading', { name: 'A ranked series' })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: 'First film' })).toBeInTheDocument()
})
it('keeps the catalog visible when rankings fail and recovers with retry', async () => {
  setup()
  vi.mocked(catalog.rankings).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ trending: [films[1]], popular: [films[1]] })
  render(<MemoryRouter><HomePage account={null} /></MemoryRouter>)
  const trending = within(screen.getByRole('heading', { name: 'Trending Now' }).closest('section')!)
  expect(await trending.findByRole('alert')).toHaveTextContent('Could not load rankings.')
  expect(screen.getByRole('heading', { level: 1, name: 'First film' })).toBeInTheDocument()
  await userEvent.click(trending.getByRole('button', { name: 'Try again' }))
  expect(await trending.findByRole('heading', { name: 'Second film' })).toBeInTheDocument()
})
it('uses the owned selected profile for resume and watchlist writes', async () => {
  setup(); vi.spyOn(identity, 'continueWatching').mockResolvedValue({ items: [{ movieId: 'film-0', title: 'First film', releaseYear: 2025, positionSeconds: 60, durationSeconds: 180, updatedAt: '' }], nextCursor: null })
  const save = vi.spyOn(identity, 'saveMovie').mockResolvedValue()
  render(<MemoryRouter><HomePage account={{ id: 'a', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Kids' }] }} /></MemoryRouter>)
  expect(await screen.findByRole('link', { name: 'Resume First film' })).toHaveAttribute('href', '/watch/film-0?profile=p1')
  expect(screen.getByText('2 min left')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Viewing profile'), 'p2')
  await userEvent.click(within(screen.getByRole('region', { name: 'Featured films' })).getByRole('button', { name: /Add First film to My List/ }))
  expect(save).toHaveBeenCalledWith('p2', 'film-0')
  expect(identity.continueWatching).toHaveBeenLastCalledWith('p2')
})
it('keeps catalog failures separate from live rankings', async () => {
  setup(); vi.mocked(catalog.movies).mockRejectedValue(new Error('offline'))
  vi.mocked(catalog.rankings).mockResolvedValue({ trending: [films[1]], popular: [] })
  render(<MemoryRouter><HomePage account={null} /></MemoryRouter>)
  expect(await screen.findByText('Could not load films.')).toBeInTheDocument()
  const trending = within(screen.getByRole('heading', { name: 'Trending Now' }).closest('section')!)
  expect(await trending.findByRole('heading', { name: 'Second film' })).toBeInTheDocument()
})
it('shows public films while disabling watchlist writes until session restoration finishes', async () => {
  setup()
  const save = vi.spyOn(identity, 'saveMovie')
  const { rerender } = render(<MemoryRouter><HomePage account={null} restoring /></MemoryRouter>)
  expect(await screen.findByRole('heading', { level: 1, name: 'First film' })).toBeInTheDocument()
  const button = within(screen.getByRole('region', { name: 'Featured films' })).getByRole('button', { name: /Add First film to My List/ })
  expect(button).toBeDisabled()
  await userEvent.click(button)
  expect(save).not.toHaveBeenCalled()
  rerender(<MemoryRouter><HomePage account={null} /></MemoryRouter>)
  expect(button).toBeEnabled()
})
