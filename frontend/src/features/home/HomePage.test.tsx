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
function setup() { vi.spyOn(catalog, 'movies').mockResolvedValue({ items: films, nextCursor: null }); vi.spyOn(catalog, 'genres').mockResolvedValue({ items: films[0].genres, nextCursor: null }); vi.spyOn(catalog, 'lists').mockResolvedValue({ items: [], nextCursor: null }) }
it('uses live film data, navigates hero slides and leaves unavailable rankings honest', async () => {
  setup(); render(<MemoryRouter><HomePage account={null} /></MemoryRouter>)
  expect(await screen.findByRole('heading', { level: 1, name: 'First film' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Next featured film' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Second film' })).toBeInTheDocument()
  expect(screen.getByText('Trending rankings are not available yet.')).toBeInTheDocument()
  expect(screen.queryByText(/IMDb/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Development preview/)).not.toBeInTheDocument()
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
it('keeps catalog failures separate from genre discovery', async () => {
  setup(); vi.mocked(catalog.movies).mockRejectedValue(new Error('offline'))
  render(<MemoryRouter><HomePage account={null} /></MemoryRouter>)
  expect(await screen.findByText('Could not load films.')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: /Explore Adventure/ })).toHaveAttribute('href', '/browse?genre=adventure')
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
