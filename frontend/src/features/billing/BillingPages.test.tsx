// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { Pricing, SubscriptionPage } from './BillingPages'
import { identity } from '../../services/identity'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const account = { id: 'account', email: 'viewer@example.test', role: 'VIEWER' as const, emailVerified: true, profiles: [] }
const free = { status: 'free', periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false, premium: false, sandbox: true }

it('shows a persistent sandbox warning and does not offer checkout before email verification', async () => {
  vi.spyOn(identity, 'billingPlans').mockResolvedValue({ sandbox: true, available: true, notice: 'SANDBOX ONLY - No real charges', plan: 'Premium - USD 10.00 / month (test)', plans: [{ id: 'premium', name: 'Premium', amountMinor: 1000, currency: 'usd', interval: 'month', quality: 'Available source quality', simultaneousStreams: 2, features: ['Full-film playback'], fullFilmPlayback: true }] })
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue(free)
  render(<MemoryRouter><Pricing account={{ ...account, emailVerified: false }} /></MemoryRouter>)
  expect(await screen.findByText('$10.00')).toBeInTheDocument()
  expect(screen.getByRole('note')).toHaveTextContent('No real charges')
  expect(screen.getByRole('button', { name: /Checkout/ })).toBeDisabled()
  expect(screen.getByText(/Verify your email/)).toBeInTheDocument()
})

it('does not interpret a checkout return query as an active subscription', async () => {
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue(free)
  render(<MemoryRouter initialEntries={['/subscription?checkout=returned']}><SubscriptionPage /></MemoryRouter>)
  expect(await screen.findByText('Free')).toBeInTheDocument()
  expect(screen.queryByText('Premium active')).not.toBeInTheDocument()
  expect(screen.getByRole('note')).toHaveTextContent('SANDBOX ONLY')
  expect(screen.getByText(/Activation waits for verified provider confirmation/)).toBeInTheDocument()
})

it('removes the checkout waiting message after Premium activates', async () => {
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue({ ...free, status: 'active', premium: true, periodEnd: '2027-01-01T00:00:00Z' })
  render(<MemoryRouter initialEntries={['/subscription?checkout=returned']}><SubscriptionPage /></MemoryRouter>)
  expect(await screen.findByText('Premium active')).toBeInTheDocument()
  expect(screen.queryByText(/Activation waits for verified provider confirmation/)).not.toBeInTheDocument()
})

it('shows cancellation pending until the provider has confirmed it', async () => {
  vi.spyOn(identity, 'billingSubscription').mockResolvedValueOnce({ ...free, status: 'active', premium: true, periodEnd: '2027-01-01T00:00:00Z' })
    .mockResolvedValue({ ...free, status: 'active', premium: true, cancellationPending: true, periodEnd: '2027-01-01T00:00:00Z' })
  vi.spyOn(identity, 'billingCancel').mockResolvedValue({ message: 'Requested' })
  render(<MemoryRouter><SubscriptionPage /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel at period end' }))
  expect(await screen.findByText(/Cancellation pending/)).toBeInTheDocument()
  expect(screen.getByText('Premium active')).toBeInTheDocument()
})
