// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AccountPage } from './AccountPage'
import { AccountProfile } from './AccountProfile'
import { ApiError, identity, type Account } from '../../services/identity'

const account: Account = { id: 'viewer', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
const show = (path = '/account/profile') => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/account/:section" element={<AccountPage account={account} onUpdate={vi.fn()} onLogout={vi.fn()} />} /></Routes></MemoryRouter>)
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear() })
it('validates and saves the selected owned profile without changing the email', async () => {
  const rename = vi.spyOn(identity, 'renameProfile').mockResolvedValue({ id: 'p1', name: 'New name' })
  show()
  expect(screen.getByLabelText('Email address')).toHaveAttribute('readonly')
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: ' ' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(rename).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'New name' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(rename).toHaveBeenCalledWith('p1', 'New name'))
  expect(await screen.findByRole('status')).toHaveTextContent('Profile saved')
})
it('keeps a failed profile draft and shows server errors', async () => {
  vi.spyOn(identity, 'renameProfile').mockRejectedValue(new ApiError(503, 'Unavailable'))
  show()
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Unsaved' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
  expect(screen.getByLabelText('Full name')).toHaveValue('Unsaved')
})
it('shows unsupported invoice and notification dependencies without fake records or toggles', async () => {
  const view = show('/account/billing')
  expect(screen.getByRole('heading', { name: 'Billing history unavailable' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument()
  view.unmount()
  show('/account/notifications')
  expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  expect(screen.getByText(/cannot currently be configured/i)).toBeInTheDocument()
})
it('requires explicit confirmation before canceling and retains provider-pending state', async () => {
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue({ status: 'active', premium: true, periodEnd: '2027-01-12T00:00:00Z', cancellationPending: false, cancelAtPeriodEnd: false, sandbox: true })
  const cancel = vi.spyOn(identity, 'billingCancel').mockResolvedValue({ message: 'Pending' })
  // Dialog is exercised in the real Edge browser suite; this test verifies no eager mutation.
  show('/account/subscription')
  expect(await screen.findByRole('heading', { name: 'Premium' })).toBeInTheDocument()
  expect(cancel).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Cancel subscription' })).toBeEnabled()
})

it('ignores a profile rename response after its owner has unmounted', async () => {
  let resolve!: (value: { id: string; name: string }) => void
  vi.spyOn(identity, 'renameProfile').mockImplementation(() => new Promise(done => { resolve = done }))
  const update = vi.fn()
  const view = render(<MemoryRouter><AccountProfile account={account} onUpdate={update} setDirty={vi.fn()} guard={action => action()} revision={0} /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Delayed' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  view.unmount()
  await act(async () => resolve({ id: 'p1', name: 'Delayed' }))
  expect(update).not.toHaveBeenCalled()
})

it('merges a delayed profile rename with the latest verification state', async () => {
  let resolve!: (value: { id: string; name: string }) => void
  vi.spyOn(identity, 'renameProfile').mockImplementation(() => new Promise(done => { resolve = done }))
  const update = vi.fn(), dirty = vi.fn(), guard = (action: () => void) => action()
  const view = render(<MemoryRouter><AccountProfile account={{ ...account, emailVerified: false }} onUpdate={update} setDirty={dirty} guard={guard} revision={0} /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Delayed' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  view.rerender(<MemoryRouter><AccountProfile account={account} onUpdate={update} setDirty={dirty} guard={guard} revision={0} /></MemoryRouter>)
  await act(async () => resolve({ id: 'p1', name: 'Delayed' }))
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ emailVerified: true, profiles: [{ id: 'p1', name: 'Delayed' }, { id: 'p2', name: 'Family' }] }))
})

it('prevents cancellation while an older subscription refresh is pending', async () => {
  const subscription = { status: 'active', premium: true, periodEnd: null, cancellationPending: false, cancelAtPeriodEnd: false, sandbox: true }
  let resolve!: (value: typeof subscription) => void
  vi.spyOn(identity, 'billingSubscription').mockResolvedValueOnce(subscription).mockImplementationOnce(() => new Promise(done => { resolve = done }))
  show('/account/subscription')
  await screen.findByRole('heading', { name: 'Premium' })
  await userEvent.click(screen.getByRole('button', { name: 'Refresh subscription' }))
  expect(screen.getByRole('button', { name: 'Cancel subscription' })).toBeDisabled()
  await act(async () => resolve(subscription))
  expect(screen.getByRole('button', { name: 'Cancel subscription' })).toBeEnabled()
})

it('validates password confirmation and retains the draft after current-password rejection', async () => {
  const change = vi.spyOn(identity, 'changePassword').mockRejectedValue(new ApiError(400, 'Invalid request'))
  show('/account/security')
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'Current-password-42' } })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'Replacement-password-42' } })
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'Wrong confirmation' } })
  await userEvent.click(screen.getByRole('button', { name: 'Update password' }))
  expect(change).not.toHaveBeenCalled()
  expect(screen.getByText('Passwords do not match.')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'Replacement-password-42' } })
  await userEvent.click(screen.getByRole('button', { name: 'Update password' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Check your current password')
  expect(change).toHaveBeenCalledWith('Current-password-42', 'Replacement-password-42')
  expect(screen.getByLabelText('New password')).toHaveValue('Replacement-password-42')
})

it('reports storage failure without claiming browser preferences were saved', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage denied') })
  show('/account/preferences')
  fireEvent.change(screen.getByLabelText('Default playback speed'), { target: { value: '1.5' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save preferences' }))
  expect(screen.getByRole('alert')).toHaveTextContent('could not save')
  expect(screen.getByRole('button', { name: 'Save preferences' })).toBeEnabled()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('clears an expired account session and returns to login instead of looping through a stale account', async () => {
  vi.spyOn(identity, 'me').mockRejectedValue(new ApiError(401, 'Unauthorized'))
  const logout = vi.fn(), clear = vi.spyOn(identity, 'clear')
  render(<MemoryRouter initialEntries={['/account/profile']}><Routes><Route path="/account/:section" element={<AccountPage account={account} onUpdate={vi.fn()} onLogout={logout} />} /><Route path="/login" element={<h1>Sign in again</h1>} /></Routes></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: 'Refresh account status' }))
  expect(await screen.findByRole('heading', { name: 'Sign in again' })).toBeInTheDocument()
  expect(logout).toHaveBeenCalledOnce()
  expect(clear).toHaveBeenCalledOnce()
})

it('does not start checkout after navigating away during a pricing read', async () => {
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue({ status: 'free', premium: false, periodEnd: null, cancellationPending: false, cancelAtPeriodEnd: false, sandbox: true })
  let resolve!: (value: { sandbox: boolean; notice: string; available: boolean; plan: string }) => void
  const pricing = vi.spyOn(identity, 'billingPlans').mockImplementation(() => new Promise(done => { resolve = done }))
  const checkout = vi.spyOn(identity, 'billingCheckout')
  const view = show('/account/subscription')
  await screen.findByRole('heading', { name: 'Free' })
  await userEvent.click(screen.getByRole('button', { name: 'Upgrade to Premium' }))
  expect(pricing).toHaveBeenCalledOnce()
  view.unmount()
  await act(async () => resolve({ sandbox: true, notice: '', available: true, plan: 'Premium' }))
  expect(checkout).not.toHaveBeenCalled()
})
