// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { catalog } from '../../services/catalog'
import { SearchPage } from './SearchPage'
const movies = [{ id: 'a', title: 'A search signal', synopsis: 'A signal from home.', releaseYear: 2024, genres: [{ id: 'g', name: 'Drama' }], createdAt: '' }, { id: 'z', title: 'Z search signal', synopsis: 'A journey.', releaseYear: 2025, genres: [], createdAt: '' }]
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear() })
it('highlights matches, filters loaded results, sorts and exposes only supported tabs', async () => {
  vi.spyOn(catalog, 'search').mockResolvedValue({ items: movies, nextCursor: null })
  vi.spyOn(catalog, 'genres').mockResolvedValue({ items: movies[0].genres, nextCursor: null })
  render(<MemoryRouter initialEntries={['/search?q=signal']}><SearchPage /></MemoryRouter>)
  const grid = await screen.findByLabelText('Catalog results')
  expect(await within(grid).findByRole('link', { name: 'A search signal' })).toBeInTheDocument()
  expect(grid.querySelector('mark')).toHaveTextContent('signal')
  expect(screen.getByRole('option', { name: 'Newest added' })).toHaveProperty('selected', true)
  expect(screen.getByRole('tab', { name: 'People (unavailable)' })).toBeDisabled()
  await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'za')
  expect(grid.querySelector('h3')).toHaveTextContent('Z search signal')
  await userEvent.selectOptions(screen.getByLabelText('Release year'), '2024')
  expect(within(grid).queryByRole('link', { name: 'Z search signal' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('tab', { name: 'Movies' }))
  expect(screen.getByRole('tab', { name: 'Movies' })).toHaveAttribute('aria-selected', 'true')
  expect(catalog.search).toHaveBeenCalledTimes(1)
})
