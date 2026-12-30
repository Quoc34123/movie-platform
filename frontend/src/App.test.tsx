// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { ApiError, identity } from './services/identity'
import { catalog } from './services/catalog'

beforeEach(() => {
  sessionStorage.clear()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  window.history.replaceState(null, '', '/')
  vi.spyOn(identity, 'refresh').mockRejectedValue(new ApiError(401, 'Unauthorized'))
  vi.spyOn(catalog, 'rankings').mockResolvedValue({ trending: [], popular: [] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

for (const [path, heading] of [['/admin/tv', 'TV Series'], ['/admin/episodes', 'Seasons and Episodes']]) {
  it(`opens the working series catalog at ${path} instead of a capability placeholder`, async () => {
    window.history.replaceState(null, '', path)
    vi.mocked(identity.refresh).mockResolvedValue()
    vi.spyOn(identity, 'me').mockResolvedValue({ id: 'admin', email: 'admin@example.test', role: 'ADMIN', emailVerified: false, profiles: [] })
    const read = vi.spyOn(identity, 'adminMovies').mockResolvedValue({ items: [], nextCursor: null })
    render(<App />)
    expect(await screen.findByRole('heading', { name: heading }, { timeout: 5000 })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Create series' })).toHaveAttribute('href', '/admin/movies/new?contentType=SERIES')
    expect(screen.queryByText('Backend integration required')).not.toBeInTheDocument()
    await waitFor(() => expect(read).toHaveBeenCalledWith(null, expect.any(AbortSignal), 'SERIES'))
  })
}

it('renders public movie discovery while session restoration is pending', async () => {
  vi.mocked(identity.refresh).mockImplementation(() => new Promise(() => {}))
  vi.spyOn(catalog, 'movies').mockResolvedValue({ items: [], nextCursor: null })
  vi.spyOn(catalog, 'genres').mockResolvedValue({ items: [], nextCursor: null })
  vi.spyOn(catalog, 'lists').mockResolvedValue({ items: [], nextCursor: null })
  render(<App />)
  expect(await screen.findByRole('heading', { name: /Stories worth/ })).toBeInTheDocument()
  expect(screen.queryByText('Restoring your session…')).not.toBeInTheDocument()
})

it('shows TMDB attribution and its unmodified logo in Credits', async () => {
  render(<App />)
  await userEvent.click(await screen.findByRole('link', { name: 'Credits' }))
  expect(await screen.findByRole('heading', { name: 'Credits' })).toBeInTheDocument()
  expect(screen.getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'TMDB logo' }).getAttribute('src')).toMatch(/^data:image\/svg\+xml,/)
  expect(screen.getByRole('link', { name: 'The Movie Database' })).toHaveAttribute('href', 'https://www.themoviedb.org')
})

it('shows wildcard recovery without waiting for session restoration', async () => {
  window.history.replaceState(null, '', '/missing-page')
  vi.mocked(identity.refresh).mockImplementation(() => new Promise(() => {}))
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'A scene we could not find' })).toBeInTheDocument()
  expect(screen.queryByText('Restoring your session…')).not.toBeInTheDocument()
})

it('registers with a generic acknowledgement and never reveals whether an email exists', async () => {
  const register = vi.spyOn(identity, 'register').mockResolvedValue({ message: 'Processed' })
  render(<App />)
  await screen.findByRole('link', { name: /join now/i })
  await userEvent.click(screen.getByRole('link', { name: /join now/i }))
  await userEvent.type(await screen.findByRole('textbox', { name: /full name/i }), 'Viewer')
  await userEvent.type(screen.getByRole('textbox', { name: /email address/i }), 'viewer@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'password12345')
  await userEvent.type(screen.getByLabelText('Confirm password'), 'password12345')
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree/i }))
  await userEvent.click(screen.getByRole('button', { name: /create account/i }))
  await waitFor(() => expect(register).toHaveBeenCalledWith('viewer@example.com', 'password12345', 'Viewer'))
  expect(await screen.findByRole('status')).toHaveTextContent('If this address can be registered')
})

it('consumes a verification token from the URL fragment and removes it from browser history', async () => {
  window.history.replaceState(null, '', '/verify#token=one-use-secret')
  const confirm = vi.spyOn(identity, 'confirmEmail').mockResolvedValue()
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Verify email' }))
  expect(await screen.findByText('Email verified')).toBeInTheDocument()
  expect(confirm).toHaveBeenCalledWith('one-use-secret')
  expect(window.location.hash).toBe('')
})

it('restores an authenticated viewer and offers owned profile management', async () => {
  vi.mocked(identity.refresh).mockResolvedValue()
  vi.spyOn(identity, 'me').mockResolvedValue({ id: 'account', email: 'viewer@example.com', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }] })
  const create = vi.spyOn(identity, 'createProfile').mockResolvedValue({ id: 'p2', name: 'Kids' })
  vi.spyOn(identity, 'profiles').mockResolvedValue([{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Kids' }])
  render(<App />)
  await userEvent.click(await screen.findByLabelText('Account menu'))
  await userEvent.click(screen.getByRole('link', { name: 'Profiles' }))
  await userEvent.type(screen.getByRole('textbox', { name: /new profile name/i }), 'Kids')
  await userEvent.click(screen.getByRole('button', { name: /add profile/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith('Kids'))
  expect(await screen.findByText('Kids')).toBeInTheDocument()
})

it('chooses a profile before browsing and keeps it for movie playback after reload', async () => {
  window.history.replaceState(null, '', '/profiles')
  vi.mocked(identity.refresh).mockResolvedValue()
  vi.spyOn(identity, 'me').mockResolvedValue({ id: 'profile-picker-account', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] })
  const film = { id: 'film', title: 'Profile selection film', synopsis: 'A story.', releaseYear: 2026, genres: [], createdAt: '' }
  vi.spyOn(catalog, 'movies').mockResolvedValue({ items: [film], nextCursor: null })
  vi.spyOn(catalog, 'movie').mockResolvedValue(film)
  vi.spyOn(catalog, 'genres').mockResolvedValue({ items: [], nextCursor: null })
  vi.spyOn(catalog, 'lists').mockResolvedValue({ items: [], nextCursor: null })
  vi.spyOn(identity, 'continueWatching').mockResolvedValue({ items: [], nextCursor: null })
  const start = vi.spyOn(identity, 'startPlayback').mockImplementation(() => new Promise(() => {}))
  const view = render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: 'Watch as Family' }))
  expect(window.location.pathname).toBe('/')
  expect(await screen.findByLabelText('Viewing profile')).toHaveValue('p2')
  expect(await screen.findByRole('link', { name: 'Watch Now' })).toHaveAttribute('href', '/watch/film?profile=p2')
  view.unmount()
  window.history.replaceState(null, '', '/movies')
  const discovery = render(<App />)
  expect(await screen.findByRole('link', { name: 'Play Profile selection film' })).toHaveAttribute('href', '/watch/film?profile=p2')
  expect(await screen.findByRole('link', { name: 'View Profile selection film details' })).toHaveAttribute('href', '/movies/film')
  discovery.unmount()
  window.history.replaceState(null, '', '/watch/film')
  render(<App />)
  expect(await screen.findByLabelText('Viewing profile')).toHaveValue('p2')
  await userEvent.click(await screen.findByRole('button', { name: 'Start Premium playback' }))
  expect(start).toHaveBeenCalledWith('p2', 'film')
})

it('denies a Viewer opening the Admin upload route and hides its navigation link', async () => {
  window.history.replaceState(null, '', '/admin/uploads')
  vi.mocked(identity.refresh).mockResolvedValue()
  vi.spyOn(identity, 'me').mockResolvedValue({ id: 'account', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [] })
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Admin access required' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Upload studio' })).not.toBeInTheDocument()
})

it('provides the upload studio route and navigation to Admins', async () => {
  window.history.replaceState(null, '', '/admin/uploads')
  vi.mocked(identity.refresh).mockResolvedValue()
  vi.spyOn(identity, 'me').mockResolvedValue({ id: 'admin', email: 'admin@example.test', role: 'ADMIN', emailVerified: true, profiles: [] })
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Upload studio' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Upload studio' })).toHaveAttribute('href', '/admin/uploads')
})

it('restores an authenticated viewer on the My List route', async () => {
  window.history.replaceState(null, '', '/my-list')
  vi.mocked(identity.refresh).mockResolvedValue()
  vi.spyOn(identity, 'me').mockResolvedValue({ id: 'account', email: 'viewer@example.test', role: 'VIEWER', emailVerified: false, profiles: [{ id: 'main', name: 'Main' }] })
  vi.spyOn(identity, 'myList').mockResolvedValue({ items: [], nextCursor: null })
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'My Watchlist' }, { timeout: 5000 })).toBeInTheDocument()
  expect(await screen.findByText('Your list is empty. Save films from their detail pages.')).toBeInTheDocument()
  expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'My List' })).toHaveAttribute('href', '/my-list')
})

it('shows the accepted deletion receipt after deleting from Account Privacy', async () => {
  window.history.replaceState(null, '', '/account/privacy')
  vi.mocked(identity.refresh).mockResolvedValue()
  vi.spyOn(identity, 'me').mockResolvedValue({ id: 'account', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'main', name: 'Main' }] })
  vi.spyOn(identity, 'deleteAccount').mockResolvedValue({ message: 'Deleted', providerCleanup: 'pending' })
  render(<App />)
  await userEvent.click(await screen.findByRole('button', { name: /delete my account/i }))
  await userEvent.type(screen.getByLabelText('Current password'), 'A-long-test-password-42')
  await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE')
  await userEvent.click(screen.getByRole('button', { name: 'Permanently delete account' }))
  expect(await screen.findByRole('heading', { name: 'Account deleted' })).toBeInTheDocument()
  expect(window.location.pathname).toBe('/account-deleted')
  expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
})
