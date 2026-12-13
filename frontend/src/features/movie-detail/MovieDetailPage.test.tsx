// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ApiError, identity, type Account } from '../../services/identity'
import { catalog } from '../../services/catalog'
import { MovieDetailExperience } from './MovieDetailPage'
import type { MovieDetails } from './detailModel'
vi.mock('../media/MediaPlayer', () => ({ MediaPlayer: () => <div>Trailer media</div> }))
const movie: MovieDetails = { id: 'film', title: 'Signal', synopsis: 'A signal from home.', releaseYear: 2026, genres: [], kind: 'movie', createdAt: '' }
const account: Account = { id: 'a', email: 'a@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
const subscription = { premium: true, status: 'active', periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false, sandbox: true }
const progress = { movieId: 'film', sessionId: 's', writeEpoch: 'e', positionSeconds: 60, durationSeconds: 120, completed: false, updatedAt: '' }
afterEach(async () => { await act(async () => cleanup()); vi.restoreAllMocks() })
function setup(viewer: Account | null = account) {
  vi.spyOn(catalog, 'movies').mockResolvedValue({ items: [], nextCursor: null })
  return render(<MemoryRouter><MovieDetailExperience movie={movie} account={viewer} /></MemoryRouter>)
}
it('reads paginated membership, removes saved films, and changes progress/profile ownership', async () => {
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue(subscription)
  vi.spyOn(identity, 'watchProgress').mockImplementation(async profile => { if (profile === 'p1') return progress; throw new ApiError(404, 'No progress') })
  let saved = true
  const list = vi.spyOn(identity, 'myList').mockImplementation(async (profile, cursor) => ({ items: profile === 'p1' && cursor && saved ? [{ movieId: 'film', title: 'Signal', releaseYear: 2026, savedAt: '' }] : [], nextCursor: profile === 'p1' && !cursor && saved ? 'next' : null }))
  const remove = vi.spyOn(identity, 'removeMovie').mockImplementation(async () => { saved = false })
  setup()
  expect(await screen.findByRole('link', { name: 'Resume Watching' })).toHaveAttribute('href', '/watch/film?profile=p1')
  await userEvent.click(await screen.findByRole('button', { name: 'In My List' }))
  expect(remove).toHaveBeenCalledWith('p1', 'film')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add to Watchlist' })).toBeEnabled())
  await userEvent.selectOptions(screen.getByLabelText('Viewing profile'), 'p2')
  expect(await screen.findByRole('link', { name: 'Watch Now' })).toHaveAttribute('href', '/watch/film?profile=p2')
  expect(list).toHaveBeenCalledWith('p1', 'next')
  expect(list).toHaveBeenCalledWith('p2', null)
})
it('preserves membership on failed writes and refreshes state on window focus', async () => {
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue({ ...subscription, premium: false })
  vi.spyOn(identity, 'watchProgress').mockRejectedValue(new ApiError(404, 'No progress'))
  let saved = false
  vi.spyOn(identity, 'myList').mockImplementation(async () => ({ items: saved ? [{ movieId: 'film', title: 'Signal', releaseYear: 2026, savedAt: '' }] : [], nextCursor: null }))
  vi.spyOn(identity, 'saveMovie').mockRejectedValue(new Error('offline'))
  setup()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add to Watchlist' })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: 'Add to Watchlist' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Your previous state is preserved')
  expect(screen.getByRole('button', { name: 'Add to Watchlist' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('link', { name: 'Get Premium to watch' })).toHaveAttribute('href', '/pricing')
  saved = true; fireEvent(window, new Event('focus'))
  expect(await screen.findByRole('button', { name: 'In My List' })).toBeEnabled()
})
it('sets and restores metadata and keeps guest actions authentication aware', () => {
  const before = document.title; const { unmount } = setup(null)
  expect(document.title).toBe('Signal (2026) | Movie Platform')
  expect(document.head.querySelector('meta[name="description"]')).toHaveAttribute('content', movie.synopsis)
  expect(screen.getByRole('link', { name: 'Sign in to watch' })).toHaveAttribute('href', '/login')
  expect(screen.getByRole('link', { name: 'Watch Trailer' })).toHaveAttribute('href', '/login')
  unmount(); expect(document.title).toBe(before)
})
it('keeps the profile from a personal library detail link', async () => {
  vi.spyOn(catalog, 'movies').mockResolvedValue({ items: [], nextCursor: null })
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue(subscription)
  vi.spyOn(identity, 'myList').mockResolvedValue({ items: [], nextCursor: null })
  const positions = vi.spyOn(identity, 'watchProgress').mockResolvedValue(progress)
  render(<MemoryRouter initialEntries={['/movies/film?profile=p2']}><MovieDetailExperience movie={movie} account={account} /></MemoryRouter>)
  expect(await screen.findByRole('link', { name: 'Resume Watching' })).toHaveAttribute('href', '/watch/film?profile=p2')
  expect(positions).toHaveBeenCalledWith('p2', 'film')
  expect(screen.getByLabelText('Viewing profile')).toHaveValue('p2')
})
