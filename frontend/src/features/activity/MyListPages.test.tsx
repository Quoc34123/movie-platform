// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { MyListPage, SaveMovie } from './MyListPages'
import { identity } from '../../services/identity'

beforeEach(() => { sessionStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const account = { id: 'a', email: 'a@example.test', role: 'VIEWER' as const, emailVerified: false, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
const movie = { movieId: 'm1', title: 'Sintel', releaseYear: 2010, savedAt: '2026-12-10T00:00:00Z' }
function mount() { render(<MemoryRouter><MyListPage account={account} /></MemoryRouter>) }

it('loads owned profile entries, removes one and shows the empty state', async () => {
  vi.spyOn(identity, 'myList').mockResolvedValue({ items: [movie], nextCursor: null })
  vi.spyOn(identity, 'removeMovie').mockResolvedValue()
  mount()
  expect(await screen.findByRole('link', { name: 'Sintel' })).toHaveAttribute('href', '/movies/m1?profile=p1')
  await userEvent.click(screen.getByRole('button', { name: 'Remove Sintel' }))
  expect(await screen.findByText('Your list is empty. Save films from their detail pages.')).toBeInTheDocument()
})

it('ignores a late response when switching profiles', async () => {
  let resolve!: (page: { items: typeof movie[]; nextCursor: null }) => void
  vi.spyOn(identity, 'myList').mockImplementation(profile => profile === 'p1' ? new Promise(done => { resolve = done }) : Promise.resolve({ items: [{ ...movie, movieId: 'm2', title: 'Family film' }], nextCursor: null }))
  mount()
  await userEvent.selectOptions(screen.getByLabelText('Viewing profile'), 'p2')
  expect(await screen.findByRole('heading', { name: 'Family film' })).toBeInTheDocument()
  resolve({ items: [movie], nextCursor: null })
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Sintel' })).not.toBeInTheDocument())
})

it('allows loading past an empty page caused by hidden movies', async () => {
  vi.spyOn(identity, 'myList').mockResolvedValueOnce({ items: [], nextCursor: 'cursor' }).mockResolvedValue({ items: [movie], nextCursor: null })
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
  expect(await screen.findByRole('heading', { name: 'Sintel' })).toBeInTheDocument()
})

it('keeps entries on failed removal and offers retry for failed loads', async () => {
  vi.spyOn(identity, 'myList').mockRejectedValueOnce(new Error('internal')).mockResolvedValue({ items: [movie], nextCursor: null })
  vi.spyOn(identity, 'removeMovie').mockRejectedValue(new Error('internal'))
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Remove Sintel' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not remove this film. Please try again.')
  expect(screen.getByRole('heading', { name: 'Sintel' })).toBeInTheDocument()
})

it('saves to the explicitly selected owned profile and confirms the operation', async () => {
  const save = vi.spyOn(identity, 'saveMovie').mockResolvedValue()
  render(<MemoryRouter><SaveMovie account={account} movieId="m1" /></MemoryRouter>)
  await userEvent.selectOptions(screen.getByLabelText('Save for profile'), 'p2')
  await userEvent.click(screen.getByRole('button', { name: 'Save to My List' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Saved to Family')
  expect(save).toHaveBeenCalledWith('p2', 'm1')
})

it('retries the failed page without discarding films already loaded', async () => {
  vi.spyOn(identity, 'myList').mockResolvedValueOnce({ items: [movie], nextCursor: 'cursor' })
    .mockRejectedValueOnce(new Error('temporary'))
    .mockResolvedValue({ items: [{ ...movie, movieId: 'm2', title: 'Another film' }], nextCursor: null })
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: 'Another film' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Sintel' })).toBeInTheDocument()
})

it('ignores removal completion after switching to another profile with the same movie', async () => {
  let resolve!: () => void
  vi.spyOn(identity, 'myList').mockResolvedValue({ items: [movie], nextCursor: null })
  vi.spyOn(identity, 'removeMovie').mockReturnValue(new Promise(done => { resolve = done }))
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Remove Sintel' }))
  await userEvent.selectOptions(screen.getByLabelText('Viewing profile'), 'p2')
  expect(await screen.findByRole('heading', { name: 'Sintel' })).toBeInTheDocument()
  resolve()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Sintel' })).toBeEnabled())
  expect(screen.getByRole('heading', { name: 'Sintel' })).toBeInTheDocument()
})

it('does not show a stale save acknowledgement under a different profile', async () => {
  let resolve!: () => void
  vi.spyOn(identity, 'saveMovie').mockReturnValue(new Promise(done => { resolve = done }))
  render(<MemoryRouter><SaveMovie account={account} movieId="m1" /></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: 'Save to My List' }))
  await userEvent.selectOptions(screen.getByLabelText('Save for profile'), 'p2')
  resolve()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save to My List' })).toBeEnabled())
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
