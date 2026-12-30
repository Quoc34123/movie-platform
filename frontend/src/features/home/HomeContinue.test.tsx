// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { HomeContinue } from './HomeContinue'
import { catalog } from '../../services/catalog'
import { identity } from '../../services/identity'
import { series } from '../../services/series'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const movie = { id: 'episode', contentType: 'EPISODE' as const, title: 'Episode 2', synopsis: '', releaseYear: 2021, genres: [], createdAt: '', poster: '/series-poster.jpg', backdrop: null }
function mount() {
  vi.spyOn(identity, 'continueWatching').mockResolvedValue({ items: [{ movieId: 'episode', title: 'Episode 2', releaseYear: 2021, positionSeconds: 60, durationSeconds: 900, updatedAt: '' }], nextCursor: null })
  return render(<MemoryRouter><HomeContinue profile={{ id: 'p1', name: 'Main' }} movies={[]} onDemo={() => {}} /></MemoryRouter>)
}
it('uses the series backdrop for an episode missing from the home catalog', async () => {
  vi.spyOn(catalog, 'movie').mockResolvedValue(movie)
  vi.spyOn(series, 'context').mockResolvedValue({ episode: { id: 'episode', seriesId: 'series', seasonId: 'season', seasonNumber: 1, number: 2, title: 'Episode 2', synopsis: '', releaseYear: 2021, published: true, poster: null }, series: { id: 'series', title: 'Series', poster: '/series-poster.jpg', backdrop: '/series-backdrop.jpg' }, previous: null, next: null })
  const { container } = mount()
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/series-backdrop.jpg'))
  expect(screen.getByRole('link', { name: 'Resume Episode 2' })).toHaveAttribute('href', '/watch/episode?profile=p1')
})
it('keeps the episode poster when series context is unavailable', async () => {
  vi.spyOn(catalog, 'movie').mockResolvedValue(movie)
  vi.spyOn(series, 'context').mockRejectedValue(new Error('offline'))
  const { container } = mount()
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/series-poster.jpg'))
})
it('keeps resume available when catalog artwork cannot be loaded', async () => {
  vi.spyOn(catalog, 'movie').mockRejectedValue(new Error('offline'))
  mount()
  expect(await screen.findByRole('link', { name: 'Resume Episode 2' })).toHaveAttribute('href', '/watch/episode?profile=p1')
  expect(screen.getByText('Artwork unavailable')).toBeInTheDocument()
})
