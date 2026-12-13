// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { identity, ApiError } from '../../../services/identity'
import { AdminContext } from '../useAdminData'
import { GenreManager } from './GenreManager'
import { UserManager } from './UserManager'
import { genreName } from './managementModel'
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const id = '11111111-1111-4111-8111-111111111111', genre = { id, name: 'Drama' }
const user = { id, name: 'Alex', email: 'alex@example.test', role: 'VIEWER' as const, emailVerified: true, createdAt: '2026-12-13T00:00:00Z' }
function renderPage(children: React.ReactNode) { return render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}>{children}</AdminContext></MemoryRouter>) }
function genres(count = 0) { vi.spyOn(identity, 'adminGenrePage').mockResolvedValue({ items: [genre], nextCursor: null }); vi.spyOn(identity, 'adminGenreUsage').mockResolvedValue({ ...genre, associatedContentCount: count }) }
it('validates only the supported genre name by Unicode codepoints', () => {
  expect(genreName(' Drama ')).toBe('Drama')
  expect(genreName('\u{1f3ac}'.repeat(60))).toHaveLength(120)
  for (const name of ['', 'x'.repeat(61), 'Bad\nname', '\ud800']) expect(() => genreName(name)).toThrow()
})
it('creates one genre with the exact name-only payload despite duplicate submits', async () => {
  genres(); let done!: (value: typeof genre) => void
  const create = vi.spyOn(identity, 'adminCreateGenre').mockImplementation(() => new Promise(resolve => { done = resolve }))
  renderPage(<GenreManager />); await screen.findByText('Drama')
  fireEvent.click(screen.getByRole('button', { name: 'Create genre' }))
  fireEvent.change(screen.getByLabelText('Genre name'), { target: { value: ' Comedy ' } })
  const form = screen.getByRole('button', { name: 'Save genre' }).closest('form')!
  fireEvent.submit(form); fireEvent.submit(form)
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1)); expect(create).toHaveBeenCalledWith({ name: 'Comedy' })
  await act(async () => done({ id, name: 'Comedy' }))
})
it('blocks deletion when a fresh dependency read finds associated content', async () => {
  genres(2); const remove = vi.spyOn(identity, 'adminDeleteGenre')
  renderPage(<GenreManager />); await screen.findByText('Drama')
  fireEvent.click(screen.getByRole('button', { name: 'Delete Drama' }))
  await screen.findByText(/2 associated movies/)
  expect(screen.getByRole('button', { name: 'Delete genre' })).toBeDisabled(); expect(remove).not.toHaveBeenCalled()
})
it('keeps a raced deletion conflict inside the confirmation dialog', async () => {
  genres(); vi.spyOn(identity, 'adminDeleteGenre').mockRejectedValue(new ApiError(409, 'Conflict'))
  renderPage(<GenreManager />); await screen.findByText('Drama')
  fireEvent.click(screen.getByRole('button', { name: 'Delete Drama' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete genre' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Delete genre' }))
  await screen.findByRole('alert'); expect(screen.getByRole('dialog')).toHaveTextContent(/associated content|changed/i)
})
it('renames with only a name after checking the fresh original', async () => {
  genres(); const rename = vi.spyOn(identity, 'adminRenameGenre').mockResolvedValue({ id, name: 'Dramatic' })
  renderPage(<GenreManager />); await screen.findByText('Drama')
  fireEvent.click(screen.getByRole('button', { name: 'Edit Drama' }))
  fireEvent.change(screen.getByLabelText('Genre name'), { target: { value: 'Dramatic' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save genre' }))
  await waitFor(() => expect(rename).toHaveBeenCalledWith(id, { name: 'Dramatic' }))
})
it('blocks blind create retry when the response may have been lost', async () => {
  genres(); const create = vi.spyOn(identity, 'adminCreateGenre').mockRejectedValue(new Error('Lost response'))
  renderPage(<GenreManager />); await screen.findByText('Drama')
  fireEvent.click(screen.getByRole('button', { name: 'Create genre' }))
  fireEvent.change(screen.getByLabelText('Genre name'), { target: { value: 'Comedy' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save genre' }))
  await screen.findByRole('alert'); expect(screen.getByRole('button', { name: 'Save genre' })).toBeDisabled()
  fireEvent.submit(screen.getByRole('button', { name: 'Save genre' }).closest('form')!)
  expect(create).toHaveBeenCalledTimes(1)
})
it('uses the genre server cursor and does not pretend page search is global', async () => {
  genres(); const read = vi.spyOn(identity, 'adminGenrePage').mockResolvedValue({ items: [genre], nextCursor: id })
  renderPage(<GenreManager />); await screen.findByText('Drama')
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(id, expect.any(AbortSignal)))
  expect(screen.getByLabelText('Search genres on this page')).toBeInTheDocument()
})
it('debounces user search, applies real role/verification filters and server pagination', async () => {
  const read = vi.spyOn(identity, 'adminUsers').mockResolvedValue({ items: [user], nextCursor: id })
  renderPage(<UserManager />); await screen.findByText(user.email)
  fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'Alex' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Alex' }), expect.any(AbortSignal)))
  fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'ADMIN' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'ADMIN' }), expect.any(AbortSignal)))
  fireEvent.change(screen.getByLabelText('Verification status'), { target: { value: 'false' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ verified: 'false' }), expect.any(AbortSignal)))
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ before: id }), expect.any(AbortSignal)))
})
it('shows authorized identity details and never offers unsupported privilege changes', async () => {
  vi.spyOn(identity, 'adminUsers').mockResolvedValue({ items: [user], nextCursor: null })
  vi.spyOn(identity, 'adminUser').mockResolvedValue({ ...user, profiles: [{ id, name: 'Alex' }], recentActivity: [{ event: 'ACCOUNT_CREATED', createdAt: user.createdAt }] })
  renderPage(<UserManager />); fireEvent.click(await screen.findByRole('button', { name: 'Inspect alex@example.test' }))
  await screen.findByText('Account created')
  expect(screen.getByRole('link', { name: 'View subscriptions' })).toHaveAttribute('href', `/admin/subscriptions?q=${id}`)
  expect(screen.getByRole('link', { name: 'View checkout records' })).toHaveAttribute('href', `/admin/transactions?q=${id}`)
  expect(screen.queryByRole('button', { name: /suspend|delete account|change role/i })).not.toBeInTheDocument()
})
