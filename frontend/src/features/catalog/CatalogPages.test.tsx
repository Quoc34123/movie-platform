// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../App'
import { ApiError, identity } from '../../services/identity'

const first = { id: 'film-1', title: 'Interstellar', synopsis: '<img src=x onerror=alert(1)> A space journey.', releaseYear: 2014, published: true, genres: [{ id: 'g1', name: 'Sci-Fi' }], createdAt: '2026-01-01T00:00:00Z' }
const second = { ...first, id: 'film-2', title: 'Sintel' }
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  vi.spyOn(identity, 'refresh').mockRejectedValue(new ApiError(401, 'Unauthorized'))
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost')
    if (url.pathname === '/api/v1/genres') return reply({ items: first.genres, nextCursor: null })
    if (url.pathname === '/api/v1/lists') return reply({ items: [{ id: 'l1', slug: 'space', name: 'Space stories', description: 'Beyond the horizon' }], nextCursor: null })
    if (url.pathname === '/api/v1/lists/space') return reply({ id: 'l1', slug: 'space', name: 'Space stories', description: 'Beyond the horizon', movies: [first] })
    if (url.pathname === '/api/v1/movies/film-1') return reply(first)
    if (url.pathname.startsWith('/api/v1/movies/')) return reply({ title: 'Not found' }, 404)
    if (url.searchParams.has('before')) return reply({ items: [second], nextCursor: null })
    return reply({ items: [first], nextCursor: 'film-1' })
  }))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('discovers recent films and curated lists from home and opens movie detail safely', async () => {
  render(<App />)
  // Wait for the async catalog response with a cheap text query before scanning the hero's roles.
  await screen.findByText('Interstellar', { selector: 'h1' })
  await userEvent.click(await screen.findByRole('link', { name: 'Interstellar' }))
  await screen.findByRole('link', { name: /Back to the collection/ }, { timeout: 10_000 })
  expect(await screen.findByRole('heading', { level: 1, name: 'Interstellar' })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Interstellar' })).getByText(first.synopsis)).toBeInTheDocument()
  expect(document.querySelector('img[src="x"]')).toBeNull()
  expect(screen.getByText(/2014/)).toBeInTheDocument()
})

it('opens a curated list from home', async () => {
  render(<App />)
  await userEvent.click(await screen.findByRole('link', { name: /Space stories/i }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Space stories' })).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Interstellar' })).toBeInTheDocument()
})

it('browses genres and loads the next keyset page', async () => {
  window.history.replaceState(null, '', '/browse')
  render(<App />)
  await screen.findByRole('link', { name: 'Interstellar' })
  await userEvent.selectOptions(await screen.findByLabelText('Genre'), 'g1')
  await waitFor(() => expect(window.location.search).toBe('?genre=g1'))
  await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
  expect(await screen.findByRole('link', { name: 'Sintel' })).toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Interstellar' })).toHaveLength(1)
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('genre=g1') && String(url).includes('before=film-1'))).toBe(true)
})

it('submits search in the URL and renders results without signing in', async () => {
  window.history.replaceState(null, '', '/search')
  render(<App />)
  await userEvent.type(await screen.findByRole('searchbox', { name: 'Search films' }), 'intersteller')
  await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Search' }))
  expect(await screen.findByRole('link', { name: 'Interstellar' })).toBeInTheDocument()
  expect(window.location.search).toBe('?q=intersteller')
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/api/v1/search?q=intersteller'))).toBe(true)
})

it('offers retry after a failed request and reports an empty result', async () => {
  window.history.replaceState(null, '', '/search?q=nothing')
  const defaultFetch = vi.mocked(fetch).getMockImplementation()!
  let failSearch = true
  vi.mocked(fetch).mockImplementation(async (...args) => {
    if (String(args[0]).includes('/api/v1/search') && failSearch) { failSearch = false; throw new Error('offline') }
    return defaultFetch(...args)
  })
  render(<App />)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/could not load/i)
  vi.mocked(fetch).mockResolvedValue(reply({ items: [], nextCursor: null }))
  await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText(/no films found/i)).toBeInTheDocument()
})

it('shows a missing movie state with a path back to browsing', async () => {
  window.history.replaceState(null, '', '/movies/missing')
  render(<App />)
  expect(await screen.findByText('Film not found')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Browse films' })).toHaveAttribute('href', '/browse')
})

it('discards a slow search response when the URL query changes', async () => {
  window.history.replaceState(null, '', '/search?q=old')
  let resolveOld!: (response: Response) => void
  vi.mocked(fetch).mockImplementation(async (input) => {
    if (String(input).includes('q=old')) return new Promise<Response>(resolve => { resolveOld = resolve })
    return reply({ items: [second], nextCursor: null })
  })
  render(<App />)
  const search = await screen.findByRole('searchbox', { name: 'Search films' })
  await waitFor(() => expect(resolveOld).toBeDefined())
  await userEvent.clear(search)
  await userEvent.type(search, 'new')
  await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Search' }))
  expect(await screen.findByRole('link', { name: 'Sintel' })).toBeInTheDocument()
  resolveOld(reply({ items: [first], nextCursor: null }))
  await waitFor(() => expect(screen.queryByRole('link', { name: /Interstellar/i })).not.toBeInTheDocument())
})

it('discards an old Load more response when the genre changes', async () => {
  window.history.replaceState(null, '', '/browse')
  let resolvePage!: (response: Response) => void
  vi.mocked(fetch).mockImplementation(async input => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname.endsWith('/genres')) return reply({ items: first.genres, nextCursor: null })
    if (url.searchParams.has('before')) return new Promise<Response>(resolve => { resolvePage = resolve })
    return reply(url.searchParams.has('genre') ? { items: [second], nextCursor: null } : { items: [first], nextCursor: 'film-1' })
  })
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
  await waitFor(() => expect(resolvePage).toBeDefined())
  await userEvent.selectOptions(await screen.findByLabelText('Genre'), 'g1')
  expect(await screen.findByRole('link', { name: 'Sintel' })).toBeInTheDocument()
  resolvePage(reply({ items: [{ ...first, title: 'Late old genre film' }], nextCursor: null }))
  await waitFor(() => expect(screen.queryByRole('link', { name: /Late old genre film/i })).not.toBeInTheDocument())
})
