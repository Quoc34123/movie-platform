// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { ApiError, identity } from './services/identity'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  vi.spyOn(identity, 'refresh').mockRejectedValue(new ApiError(401, 'Unauthorized'))
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('shows TMDB attribution and its unmodified logo in Credits', async () => {
  render(<App />)
  await userEvent.click(await screen.findByRole('link', { name: 'Credits' }))
  expect(await screen.findByRole('heading', { name: 'Credits' })).toBeInTheDocument()
  expect(screen.getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'TMDB logo' }).getAttribute('src')).toMatch(/^data:image\/svg\+xml,/)
  expect(screen.getByRole('link', { name: 'The Movie Database' })).toHaveAttribute('href', 'https://www.themoviedb.org')
})

it('registers with a generic acknowledgement and never reveals whether an email exists', async () => {
  const register = vi.spyOn(identity, 'register').mockResolvedValue({ message: 'Processed' })
  render(<App />)
  await screen.findByRole('link', { name: /join now/i })
  await userEvent.click(screen.getByRole('link', { name: /join now/i }))
  await userEvent.type(screen.getByRole('textbox', { name: /profile name/i }), 'Viewer')
  await userEvent.type(screen.getByRole('textbox', { name: /email address/i }), 'viewer@example.com')
  await userEvent.type(screen.getByLabelText(/password/i), 'password12345')
  await userEvent.click(screen.getByRole('button', { name: /create account/i }))
  await waitFor(() => expect(register).toHaveBeenCalledWith('viewer@example.com', 'password12345', 'Viewer'))
  expect(await screen.findByRole('status')).toHaveTextContent('If this address can be registered')
})

it('consumes a verification token from the URL fragment and removes it from browser history', async () => {
  window.history.replaceState(null, '', '/verify#token=one-use-secret')
  const confirm = vi.spyOn(identity, 'confirmEmail').mockResolvedValue()
  render(<App />)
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
  await userEvent.click(await screen.findByRole('link', { name: /profiles/i }))
  await userEvent.type(screen.getByRole('textbox', { name: /new profile name/i }), 'Kids')
  await userEvent.click(screen.getByRole('button', { name: /add profile/i }))
  await waitFor(() => expect(create).toHaveBeenCalledWith('Kids'))
  expect(await screen.findByText('Kids')).toBeInTheDocument()
})

it('denies a Viewer opening the Admin upload route and hides its navigation link', async () => {
  window.history.replaceState(null, '', '/admin/uploads')
  vi.mocked(identity.refresh).mockResolvedValue()
  vi.spyOn(identity, 'me').mockResolvedValue({ id: 'account', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [] })
  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Administrator access required')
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
  expect(await screen.findByRole('heading', { name: 'My List' })).toBeInTheDocument()
  expect(await screen.findByText('Your list is empty. Save films from their detail pages.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'My List' })).toHaveAttribute('href', '/my-list')
})

it('shows the accepted deletion receipt when clearing account state on Settings', async () => {
  window.history.replaceState(null, '', '/settings')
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
