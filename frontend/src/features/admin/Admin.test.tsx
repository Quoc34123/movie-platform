// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AdminShell } from './AdminShell'
import { DataTable } from './AdminComponents'
import { inDateRange, loadAdminSnapshot } from '../../services/admin'
import { ApiError, identity } from '../../services/identity'
import { AdminDashboard } from './AdminPages'
import { AdminContext } from './useAdminData'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
it('reads existing dashboard registration and subscriber metrics without fabricating revenue', async () => {
  vi.spyOn(identity, 'adminBillingAnalytics').mockResolvedValue({ sandbox: true, observedAt: '2026-12-13T00:00:00Z', from: '2026-11-14', to: '2026-12-13', registrations: { total: 17, daily: [] }, subscriptions: { activeSubscribers: 9, scheduledCancellations: 2, cancellationRequests: 0, statusCounts: [] } })
  render(<MemoryRouter><AdminContext value={{ snapshot: { movies: [], genres: [], moviesComplete: true, genresComplete: true, loadedAt: '2026-12-13T00:00:00Z' }, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><AdminDashboard /></AdminContext></MemoryRouter>)
  expect(await screen.findByText('17')).toBeInTheDocument()
  expect(screen.getAllByRole('article').find(article => article.textContent?.includes('Active subscribers'))).toHaveTextContent('9')
  expect(screen.getAllByRole('article').find(article => article.textContent?.includes('Total revenue'))).toHaveTextContent('Metric API unavailable')
  expect(screen.getByRole('link', { name: 'Open analytics' })).toHaveAttribute('href', '/admin/analytics')
})
it('never fetches admin records or renders private children for a viewer', () => {
  const movies = vi.spyOn(identity, 'adminMovies')
  render(<MemoryRouter><AdminShell account={{ id: 'viewer', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [] }}><p>Private content</p></AdminShell></MemoryRouter>)
  expect(screen.getByRole('heading', { name: 'Admin access required' })).toBeInTheDocument()
  expect(screen.queryByText('Private content')).not.toBeInTheDocument()
  expect(movies).not.toHaveBeenCalled()
})
it('follows catalog cursors and distinguishes bounded counts from totals', async () => {
  const movie = { id: 'a', title: 'A', synopsis: '', releaseYear: 2026, published: false, genres: [], createdAt: '2026-12-13T00:00:00Z' }
  vi.spyOn(identity, 'adminMovies').mockResolvedValueOnce({ items: [movie], nextCursor: 'a' }).mockResolvedValueOnce({ items: [{ ...movie, id: 'b' }], nextCursor: null })
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  const result = await loadAdminSnapshot(new AbortController().signal)
  expect(result.movies).toHaveLength(2)
  expect(result.moviesComplete).toBe(true)
  vi.mocked(identity.adminMovies).mockResolvedValue({ items: [movie], nextCursor: 'more' })
  const bounded = await loadAdminSnapshot(new AbortController().signal, 1)
  expect(bounded.moviesComplete).toBe(false)
})
it('sorts table rows by column without changing source records', () => {
  const rows = [{ id: 'b', name: 'Bravo' }, { id: 'a', name: 'Alpha' }]
  render(<DataTable caption="Test records" rows={rows} rowKey={row => row.id} columns={[{ id: 'name', label: 'Name', render: row => row.name, sortValue: row => row.name }]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Sort by Name' }))
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('Alpha')
  expect(rows[0].name).toBe('Bravo')
})
it('rejects repeated cursors instead of silently reporting complete totals', async () => {
  vi.spyOn(identity, 'adminMovies').mockResolvedValue({ items: [], nextCursor: 'same' })
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  await expect(loadAdminSnapshot(new AbortController().signal)).rejects.toThrow('pagination did not advance')
})
it('filters creation dates inclusively by UTC calendar day', () => {
  const range = { from: '2026-12-13', to: '2026-12-13' }
  expect(inDateRange('2026-12-13T23:59:59.999Z', range)).toBe(true)
  expect(inDateRange('2026-12-14T00:00:00Z', range)).toBe(false)
  expect(inDateRange('invalid', range)).toBe(false)
})
it('stops before reading an already aborted snapshot', async () => {
  const movies = vi.spyOn(identity, 'adminMovies')
  const controller = new AbortController(); controller.abort()
  await expect(loadAdminSnapshot(controller.signal)).rejects.toThrow()
  expect(movies).not.toHaveBeenCalled()
})
it.each([401, 403])('hides private content when the server rejects admin access with %s', async status => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(identity, 'adminMovies').mockRejectedValue(new ApiError(status, 'Access denied'))
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  render(<MemoryRouter initialEntries={['/admin']}><AdminShell account={{ id: 'admin', email: 'admin@example.test', role: 'ADMIN', emailVerified: true, profiles: [] }}><p>Private content</p></AdminShell></MemoryRouter>)
  expect(await screen.findByRole('heading', { name: status === 401 ? 'Administrator session ended' : 'Admin access required' })).toBeInTheDocument()
  expect(screen.queryByText('Private content')).not.toBeInTheDocument()
})

const administrator = { id: 'admin-demand', email: 'admin@example.test', role: 'ADMIN' as const, emailVerified: true, profiles: [] }
it.each(['/admin/settings', '/admin/subscriptions', '/admin/users', '/admin/media'])('does not eagerly load catalog records on %s', route => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const movies = vi.spyOn(identity, 'adminMovies')
  const genres = vi.spyOn(identity, 'adminGenres')
  render(<MemoryRouter initialEntries={[route]}><AdminShell account={administrator}><p>Private workspace</p></AdminShell></MemoryRouter>)
  expect(screen.getByText('Private workspace')).toBeInTheDocument()
  expect(movies).not.toHaveBeenCalled()
  expect(genres).not.toHaveBeenCalled()
})
it('loads the bounded snapshot when entering the dashboard', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const movies = vi.spyOn(identity, 'adminMovies').mockResolvedValue({ items: [], nextCursor: null })
  const genres = vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  render(<MemoryRouter initialEntries={['/admin']}><AdminShell account={administrator}><p>Dashboard</p></AdminShell></MemoryRouter>)
  await waitFor(() => expect(movies).toHaveBeenCalledTimes(1))
  expect(genres).toHaveBeenCalledTimes(1)
})
it('loads catalog search on demand and reuses its account-scoped snapshot', async () => {
  const prototype = HTMLDialogElement.prototype
  const originalShow = Object.getOwnPropertyDescriptor(prototype, 'showModal')
  const originalClose = Object.getOwnPropertyDescriptor(prototype, 'close')
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value() { this.setAttribute('open', '') } },
    close: { configurable: true, value() { this.removeAttribute('open') } },
  })
  try {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const movies = vi.spyOn(identity, 'adminMovies').mockResolvedValue({ items: [{ id: 'demand-film', title: 'Demand film', synopsis: '', releaseYear: null, genres: [], createdAt: '', published: true }], nextCursor: null })
  vi.spyOn(identity, 'adminGenres').mockResolvedValue({ items: [], nextCursor: null })
  const view = render(<MemoryRouter initialEntries={['/admin/settings']}><AdminShell account={administrator}><p>Settings</p></AdminShell></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Search administration' }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Admin search' }), { target: { value: 'Demand' } })
  expect(await screen.findByRole('link', { name: /Demand film/ })).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Admin search' }), { target: { value: 'film' } })
  expect(movies).toHaveBeenCalledTimes(1)
  view.rerender(<MemoryRouter initialEntries={['/admin/settings']}><AdminShell account={{ ...administrator, id: 'another-admin' }}><p>Settings</p></AdminShell></MemoryRouter>)
  expect(movies).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Search administration' }))
  await waitFor(() => expect(movies).toHaveBeenCalledTimes(2))
  } finally {
    cleanup()
    if (originalShow) Object.defineProperty(prototype, 'showModal', originalShow)
    else Reflect.deleteProperty(prototype, 'showModal')
    if (originalClose) Object.defineProperty(prototype, 'close', originalClose)
    else Reflect.deleteProperty(prototype, 'close')
  }
})
