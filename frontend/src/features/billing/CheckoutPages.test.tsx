// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CheckoutPage } from './CheckoutPage'
import { PaymentResultPage } from './PaymentResultPage'
import { ApiError, identity } from '../../services/identity'

beforeEach(() => { vi.spyOn(window, 'scrollTo').mockImplementation(() => {}) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })
const account = { id: 'checkout-viewer', email: 'viewer@example.test', role: 'VIEWER' as const, emailVerified: true, profiles: [] }
const free = { status: 'free', periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false, premium: false, sandbox: true }
const plan = { id: 'premium', name: 'Premium', amountMinor: 2375, currency: 'usd', interval: 'month' as const, simultaneousStreams: 2, quality: 'Available source quality', features: ['Full-film playback'], fullFilmPlayback: true }
const catalog = { sandbox: true, available: true, notice: 'SANDBOX ONLY - No real charges.', plan: 'legacy', plans: [plan] }
const pendingReceipt = { status: 'pending' as const, sandbox: true, reference: 'cs_test_owned', plan, subtotalMinor: 2375, discountMinor: 0, taxMinor: 0, totalMinor: 2375, currency: 'usd', paymentStatus: 'unpaid', checkoutStatus: 'open', subscription: free }
function setup() {
  vi.spyOn(identity, 'billingPlans').mockResolvedValue(catalog)
  vi.spyOn(identity, 'billingSubscription').mockResolvedValue(free)
  vi.spyOn(identity, 'billingPaymentStatus').mockResolvedValue(pendingReceipt)
}
function showCheckout(viewer: typeof account | null = account, url = '/checkout?plan=premium') {
  return render(<MemoryRouter initialEntries={[url]}><Routes><Route path="/checkout" element={<CheckoutPage account={viewer} />} /><Route path="/login" element={<h1>Sign in first</h1>} /></Routes></MemoryRouter>)
}
function showResult(url = '/payment/success') {
  return render(<MemoryRouter initialEntries={[url]}><PaymentResultPage account={account} /></MemoryRouter>)
}
it('protects checkout and preserves the intended route through login', async () => {
  setup(); showCheckout(null)
  expect(await screen.findByRole('heading', { name: 'Sign in first' })).toBeInTheDocument()
  expect(identity.billingPlans).not.toHaveBeenCalled()
})
it('shows the backend plan and account, leaving unquoted taxes and final totals to Stripe', async () => {
  setup(); showCheckout()
  expect(await screen.findByText('$23.75', { selector: 'strong' })).toBeInTheDocument()
  expect(screen.getByText(account.email)).toBeInTheDocument()
  expect(screen.getByText('Confirmed on Stripe')).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: /card|promo/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Continue securely to Stripe' })).toBeDisabled()
  expect(screen.getByRole('main')).toHaveFocus()
  expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
})
it('requires terms, prevents duplicate submissions and lets the user retry an ambiguous gateway error', async () => {
  setup(); let fail!: (value: unknown) => void
  const checkout = vi.spyOn(identity, 'billingCheckout').mockImplementation(() => new Promise((_resolve, reject) => { fail = reject }))
  showCheckout()
  const button = await screen.findByRole('button', { name: 'Continue securely to Stripe' })
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree/ }))
  await userEvent.click(button); await userEvent.click(button)
  await waitFor(() => expect(checkout).toHaveBeenCalledOnce())
  expect(button).toBeDisabled()
  await act(async () => fail(new ApiError(503, 'Unavailable')))
  expect(await screen.findByText(/The checkout request could not be confirmed/)).toBeInTheDocument()
  expect(button).toBeEnabled()
  expect(screen.getByRole('link', { name: 'Check payment status' })).toHaveAttribute('href', '/payment/pending')
})
it('does not start another payment when a subscription became active in another tab', async () => {
  setup(); const checkout = vi.spyOn(identity, 'billingCheckout'); showCheckout()
  await screen.findByText('$23.75', { selector: 'strong' })
  vi.mocked(identity.billingSubscription).mockResolvedValue({ ...free, status: 'active', premium: true })
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Continue securely to Stripe' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/already has a subscription/)
  expect(checkout).not.toHaveBeenCalled()
})
it('requires renewed agreement when the reviewed price changes', async () => {
  setup(); const checkout = vi.spyOn(identity, 'billingCheckout'); showCheckout()
  await screen.findByText('$23.75', { selector: 'strong' })
  vi.mocked(identity.billingPlans).mockResolvedValue({ ...catalog, plans: [{ ...plan, amountMinor: 2500 }] })
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Continue securely to Stripe' }))
  expect(await screen.findByText(/Plan details changed/)).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /I agree/ })).not.toBeChecked()
  expect(checkout).not.toHaveBeenCalled()
})
it('rejects an unsupported plan instead of charging the one supported tier', async () => {
  setup(); showCheckout(account, '/checkout?plan=annual')
  expect(await screen.findByRole('heading', { name: 'Plan unavailable' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Continue securely to Stripe' })).not.toBeInTheDocument()
})
it('never trusts a successful URL or its amount/reference parameters', async () => {
  setup(); showResult('/payment/success?status=paid&amount=1&reference=forged')
  expect(await screen.findByRole('heading', { name: 'Payment pending' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Payment successful' })).not.toBeInTheDocument()
  expect(screen.queryByText('forged')).not.toBeInTheDocument()
})
it('renders success only from verified receipt fields and server entitlement', async () => {
  setup(); vi.mocked(identity.billingPaymentStatus).mockResolvedValue({ ...pendingReceipt, status: 'succeeded', paymentStatus: 'paid', checkoutStatus: 'complete', subscription: { ...free, status: 'active', premium: true, periodEnd: '2027-01-12T00:00:00Z' } })
  showResult('/payment/failed')
  expect(await screen.findByRole('heading', { name: 'Payment successful' })).toBeInTheDocument()
  expect(screen.getByText('cs_test_owned')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Start watching' })).toHaveAttribute('href', '/browse')
  expect(screen.getByText('$23.75', { selector: 'strong' })).toBeInTheDocument()
})
it('separates payment receipt from subscription activation', async () => {
  setup(); vi.mocked(identity.billingPaymentStatus).mockResolvedValue({ ...pendingReceipt, status: 'succeeded', paymentStatus: 'paid', checkoutStatus: 'complete' })
  showResult()
  expect(await screen.findByRole('heading', { name: 'Activating your membership' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Start watching' })).not.toBeInTheDocument()
})
it('shows verification errors with retry and never calls a failed read a declined payment', async () => {
  setup(); vi.mocked(identity.billingPaymentStatus).mockRejectedValueOnce(new ApiError(503, 'Unavailable'))
  const checkout = vi.spyOn(identity, 'billingCheckout'); showResult()
  expect(await screen.findByRole('heading', { name: 'Payment verification unavailable' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: 'Payment pending' })).toBeInTheDocument()
  expect(checkout).not.toHaveBeenCalled()
})
it('keeps waiting for activation when an incomplete webhook snapshot precedes active', async () => {
  setup(); vi.mocked(identity.billingPaymentStatus)
    .mockResolvedValueOnce({ ...pendingReceipt, status: 'succeeded', paymentStatus: 'paid', checkoutStatus: 'complete', subscription: { ...free, status: 'incomplete' } })
    .mockResolvedValue({ ...pendingReceipt, status: 'succeeded', paymentStatus: 'paid', checkoutStatus: 'complete', subscription: { ...free, status: 'active', premium: true } })
  showResult('/payment/cancelled')
  expect(await screen.findByRole('heading', { name: 'Activating your membership' })).toBeInTheDocument()
  expect(screen.getByText(/Checking automatically for a short time/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Check status again' }))
  expect(await screen.findByRole('heading', { name: 'Payment successful' })).toBeInTheDocument()
})
it('does not mistake returning from checkout for a terminal provider cancellation', async () => {
  setup(); showResult('/payment/cancelled')
  expect(await screen.findByRole('heading', { name: 'You left checkout' })).toBeInTheDocument()
  expect(screen.getByText(/The provider session may still be open/)).toBeInTheDocument()
})
it('renders expired checkout as an unsuccessful session with explicit retry navigation', async () => {
  setup(); vi.mocked(identity.billingPaymentStatus).mockResolvedValue({ ...pendingReceipt, status: 'expired', checkoutStatus: 'expired' })
  showResult()
  expect(await screen.findByRole('heading', { name: 'Checkout expired' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Review checkout' })).toHaveAttribute('href', '/checkout?plan=premium')
})
it('bounds automatic pending checks and stops after six reads without any payment mutation', async () => {
  vi.useFakeTimers(); setup()
  const checkout = vi.spyOn(identity, 'billingCheckout')
  showResult('/payment/pending')
  await act(async () => { await Promise.resolve() })
  for (let index = 0; index < 6; index++) await act(async () => { vi.advanceTimersByTime(5000); await Promise.resolve() })
  expect(identity.billingPaymentStatus).toHaveBeenCalledTimes(6)
  await act(async () => { vi.advanceTimersByTime(300000); await Promise.resolve() })
  expect(identity.billingPaymentStatus).toHaveBeenCalledTimes(6)
  expect(checkout).not.toHaveBeenCalled()
  expect(screen.getByText(/Use the status button to request a fresh check/)).toBeInTheDocument()
})
