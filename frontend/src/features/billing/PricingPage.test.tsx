// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { Pricing } from './PricingPage'
import { ApiError, identity } from '../../services/identity'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const account = { id: 'viewer', email: 'viewer@example.test', role: 'VIEWER' as const, emailVerified: true, profiles: [] }
const free = { status: 'free', periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false, premium: false, sandbox: true }
const catalog = { sandbox: true, available: true, notice: 'SANDBOX ONLY - No real charges. Use Stripe test cards only.', plan: 'legacy', plans: [
  { id: 'free', name: 'Free', amountMinor: 0, currency: 'usd', interval: null, simultaneousStreams: 2, quality: 'Available source quality', features: ['Available trailers'], fullFilmPlayback: false },
  { id: 'premium', name: 'Premium', amountMinor: 2375, currency: 'usd', interval: 'month' as const, simultaneousStreams: 2, quality: 'Available source quality', features: ['Full-film playback'], fullFilmPlayback: true },
] }
function setup(viewer: typeof account | null = account) {
  vi.spyOn(identity, 'billingPlans').mockResolvedValue(catalog)
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue(free)
  return render(<MemoryRouter><Pricing account={viewer} /></MemoryRouter>)
}
it('renders backend prices and facts without inventing annual billing or recommendations', async () => {
  setup(null)
  expect(await screen.findByText('$23.75')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Select Premium' })).toHaveAttribute('href', '/login?next=%2Fpricing')
  expect(identity.billingSubscription).not.toHaveBeenCalled()
  expect(screen.queryByText(/recommended|save 20%|4K/i)).not.toBeInTheDocument()
})
it('blocks checkout until verification and successfully loading the current subscription', async () => {
  setup({ ...account, emailVerified: false })
  expect(await screen.findByRole('button', { name: /Checkout/ })).toBeDisabled()
  expect(screen.getByText(/Verify your email/)).toBeInTheDocument()
})
it('does not offer duplicate checkout to an active subscriber', async () => {
  setup()
  vi.mocked(identity.billingSubscription).mockResolvedValue({ ...free, status: 'active', premium: true })
  expect(await screen.findByRole('link', { name: 'Manage Premium' })).toHaveAttribute('href', '/account/subscription')
  expect(screen.getByRole('link', { name: 'Return to Free' })).toHaveAttribute('href', '/account/subscription')
  expect(screen.queryByRole('button', { name: /Checkout/ })).not.toBeInTheDocument()
})
it('fails closed when subscription validation fails and can retry', async () => {
  setup()
  vi.mocked(identity.billingSubscription).mockRejectedValueOnce(new Error('offline'))
  expect(await screen.findByText(/Could not verify your current subscription/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Checkout/ })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Retry subscription check' }))
  await waitFor(() => expect(screen.getByRole('button', { name: /Checkout/ })).toBeEnabled())
})
it('revalidates the current subscription immediately before any checkout mutation', async () => {
  setup()
  const checkout = vi.spyOn(identity, 'billingCheckout')
  await waitFor(() => expect(screen.getByRole('button', { name: /Checkout/ })).toBeEnabled())
  vi.mocked(identity.billingSubscription).mockResolvedValue({ ...free, status: 'active', premium: true })
  await userEvent.click(screen.getByRole('button', { name: /Checkout/ }))
  expect(await screen.findByRole('link', { name: 'Manage Premium' })).toBeInTheDocument()
  expect(checkout).not.toHaveBeenCalled()
})
it('clears stale application identity before navigating to reauthentication', async () => {
  vi.spyOn(identity, 'billingPlans').mockResolvedValue(catalog)
  vi.spyOn(identity, 'billingSubscription').mockRejectedValue(new ApiError(401, 'Expired'))
  const clear = vi.spyOn(identity, 'clear'), expired = vi.fn()
  render(<MemoryRouter><Pricing account={account} onSessionExpired={expired} /></MemoryRouter>)
  const link = await screen.findByRole('link', { name: 'Sign in again' })
  expect(link).toHaveAttribute('href', '/login?session=expired&next=%2Fpricing')
  await userEvent.click(link)
  expect(clear).toHaveBeenCalledOnce()
  expect(expired).toHaveBeenCalledOnce()
})
it('never guesses a price when the server only returns the legacy display label', async () => {
  vi.spyOn(identity, 'billingPlans').mockResolvedValue({ sandbox: true, available: true, notice: 'SANDBOX ONLY', plan: 'Premium - USD 10.00 / month (test)' })
  render(<MemoryRouter><Pricing account={null} /></MemoryRouter>)
  expect(await screen.findByRole('heading', { name: 'Plans unavailable' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Select Premium' })).not.toBeInTheDocument()
})
it('requires review of a changed price instead of silently checking out another amount', async () => {
  setup()
  const checkout = vi.spyOn(identity, 'billingCheckout')
  await waitFor(() => expect(screen.getByRole('button', { name: /Checkout/ })).toBeEnabled())
  vi.mocked(identity.billingPlans).mockResolvedValue({ ...catalog, plans: catalog.plans.map(plan => ({ ...plan, amountMinor: plan.amountMinor + 100 })) })
  await userEvent.click(screen.getByRole('button', { name: /Checkout/ }))
  expect(await screen.findByText(/Plan availability or pricing changed/)).toBeInTheDocument()
  expect(checkout).not.toHaveBeenCalled()
})
