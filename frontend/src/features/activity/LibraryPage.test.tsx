// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { LibraryPage } from './LibraryPage'
import { identity } from '../../services/identity'
import { catalog } from '../../services/catalog'

const account = { id: 'a', email: 'a@example.test', role: 'VIEWER' as const, emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
const saved = { movieId: 'm1', title: 'The Quiet Signal', releaseYear: 2026, savedAt: '2026-12-12T12:00:00Z' }
const progress = { movieId: 'm1', title: 'The Quiet Signal', releaseYear: 2026, positionSeconds: 600, durationSeconds: 3600, updatedAt: new Date().toISOString() }
beforeEach(() => {
  sessionStorage.clear()
  vi.spyOn(catalog, 'movie').mockResolvedValue({ id: 'm1', title: 'The Quiet Signal', synopsis: '', releaseYear: 2026, genres: [], createdAt: '2026-12-12T12:00:00Z', poster: '/posters/quiet.jpg', backdrop: '/backdrops/quiet.jpg' })
  vi.spyOn(identity, 'myList').mockResolvedValue({ items: [saved], nextCursor: null })
  vi.spyOn(identity, 'continueWatching').mockResolvedValue({ items: [progress], nextCursor: null })
  vi.spyOn(identity, 'watchHistory').mockResolvedValue({ items: [progress], nextCursor: null })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
function mount(kind: 'watchlist' | 'continue' | 'history' = 'watchlist') { render(<MemoryRouter><LibraryPage kind={kind} account={account} /></MemoryRouter>) }

it.each(['watchlist', 'continue', 'history'] as const)('shows catalog artwork on %s cards', async kind => {
  mount(kind)
  const card = (await screen.findByRole('heading', { name: saved.title })).closest('article')!
  await waitFor(() => expect(card.querySelector('img')).toHaveAttribute('src', '/posters/quiet.jpg'))
  fireEvent.load(card.querySelector('img')!)
  expect(card).not.toHaveTextContent('Artwork unavailable')
})

it('uses the backdrop when a saved film has no poster', async () => {
  vi.mocked(catalog.movie).mockResolvedValue({ id: 'm1', title: saved.title, synopsis: '', releaseYear: 2026, genres: [], createdAt: saved.savedAt, poster: null, backdrop: '/backdrops/quiet.jpg' })
  mount()
  const card = (await screen.findByRole('heading', { name: saved.title })).closest('article')!
  await waitFor(() => expect(card.querySelector('img')).toHaveAttribute('src', '/backdrops/quiet.jpg'))
})

it('keeps saved films usable when their catalog artwork cannot be loaded', async () => {
  vi.mocked(catalog.movie).mockRejectedValue(new Error('offline'))
  mount()
  const card = (await screen.findByRole('heading', { name: saved.title })).closest('article')!
  expect(card).toHaveTextContent('Artwork unavailable')
  expect(screen.getByRole('link', { name: 'Play The Quiet Signal' })).toHaveAttribute('href', '/watch/m1?profile=p1')
  expect(screen.getByRole('button', { name: 'Remove The Quiet Signal' })).toBeEnabled()
})

it('removes optimistically and restores a failed removal', async () => {
  let reject!: (error: Error) => void
  vi.spyOn(identity, 'removeMovie').mockReturnValue(new Promise((_, fail) => { reject = fail }))
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Remove The Quiet Signal' }))
  expect(screen.queryByRole('heading', { name: 'The Quiet Signal' })).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByLabelText('Search your library')).toHaveFocus())
  reject(new Error('offline'))
  expect(await screen.findByRole('heading', { name: 'The Quiet Signal' })).toBeInTheDocument()
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not remove')
})
it('filters and sorts loaded watchlist content without new requests', async () => {
  vi.mocked(identity.myList).mockResolvedValue({ items: [saved, { ...saved, movieId: 'm2', title: 'After the Rain', releaseYear: 2024 }], nextCursor: null })
  mount()
  await screen.findByRole('heading', { name: 'The Quiet Signal' })
  await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'az')
  expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('After the Rain')
  await userEvent.type(screen.getByLabelText('Search your library'), 'quiet')
  expect(screen.queryByRole('heading', { name: 'After the Rain' })).not.toBeInTheDocument()
  expect(identity.myList).toHaveBeenCalledTimes(1)
})
it('keeps profile responses isolated', async () => {
  let finish!: (value: { items: typeof saved[]; nextCursor: null }) => void
  vi.mocked(identity.myList).mockImplementation(profile => profile === 'p1' ? new Promise(resolve => { finish = resolve }) : Promise.resolve({ items: [], nextCursor: null }))
  mount()
  await userEvent.selectOptions(screen.getByLabelText('Viewing profile'), 'p2')
  finish({ items: [saved], nextCursor: null })
  expect(await screen.findByText('Your list is empty. Save films from their detail pages.')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: saved.title })).not.toBeInTheDocument()
})
it('uses real progress and preserves history when dismissing continue watching', async () => {
  const hide = vi.spyOn(identity, 'hideContinueWatching').mockResolvedValue()
  mount('continue')
  expect(await screen.findByRole('link', { name: 'Resume The Quiet Signal' })).toHaveAttribute('href', '/watch/m1?profile=p1')
  expect(screen.getByText('50 min left')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remove The Quiet Signal' }))
  expect(hide).toHaveBeenCalledWith('p1', 'm1')
})
it('groups history by day and clears only after confirmation', async () => {
  const clear = vi.spyOn(identity, 'clearWatchHistory').mockResolvedValue()
  mount('history')
  expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Clear history' }))
  expect(clear).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Clear this profile’s history' }))
  await waitFor(() => expect(clear).toHaveBeenCalledWith('p1'))
  expect(await screen.findByText('Your watch history is empty')).toBeInTheDocument()
})
it('does not clear history when the server rejects the request', async () => {
  vi.spyOn(identity, 'clearWatchHistory').mockRejectedValue(new Error('offline'))
  mount('history')
  await screen.findByRole('heading', { name: 'The Quiet Signal' })
  await userEvent.click(screen.getByRole('button', { name: 'Clear history' }))
  await userEvent.click(screen.getByRole('button', { name: 'Clear this profile’s history' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not clear')
  expect(screen.getByRole('heading', { name: 'The Quiet Signal' })).toBeInTheDocument()
})
it('confirms individual history removal and leaves focus on a persistent control', async () => {
  const remove = vi.spyOn(identity, 'removeWatchHistory').mockResolvedValue()
  mount('history')
  await userEvent.click(await screen.findByRole('button', { name: 'Remove The Quiet Signal' }))
  expect(remove).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Remove history item' }))
  await waitFor(() => expect(remove).toHaveBeenCalledWith('p1', 'm1'))
  await waitFor(() => expect(screen.getByLabelText('Search your library')).toHaveFocus())
})
it('offers load more when no loaded items match a filter', async () => {
  vi.mocked(identity.myList).mockResolvedValueOnce({ items: [saved], nextCursor: 'next' }).mockResolvedValue({ items: [{ ...saved, title: 'A new match', movieId: 'm2' }], nextCursor: null })
  mount()
  await screen.findByRole('heading', { name: saved.title })
  await userEvent.type(screen.getByLabelText('Search your library'), 'match')
  await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
  expect(await screen.findByRole('heading', { name: 'A new match' })).toBeInTheDocument()
})
