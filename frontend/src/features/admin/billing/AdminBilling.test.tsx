// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { identity } from '../../../services/identity'
import { AdminContext } from '../useAdminData'
import { SubscriptionManagement } from './SubscriptionManagement'
import { TransactionManagement } from './TransactionManagement'
import { AnalyticsPage } from './AnalyticsPage'
import { pageRangeError } from './billingModel'
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const id = '11111111-1111-4111-8111-111111111111', now = '2026-12-13T00:00:00Z'
const customer = { id, email: 'subscriber@example.test', name: 'Subscriber' }
const subscription = { accountId: id, customer, reference: 'sub_fixture', status: 'active', periodEnd: '2099-01-01T00:00:00Z', cancelAtPeriodEnd: true, cancellationPending: false, premium: true, updatedAt: now }
const checkout = { accountId: id, customer, reference: 'cs_test_fixture', reservationId: id, reservedAt: now, expiresAt: now, paymentStatus: null, amountMinor: null, currency: null, paymentMethod: null }
function page(node: React.ReactNode) { return render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}>{node}</AdminContext></MemoryRouter>) }
it('validates UTC calendar dates and inclusive ranges without issuing intermediate requests', () => {
  expect(pageRangeError('2026-02-30', '2026-03-01')).toBe('Choose valid dates.')
  expect(pageRangeError('2026-12-13', '2026-12-01')).toMatch('ordered')
  expect(pageRangeError('2024-01-01', '2025-01-01')).toMatch('366')
  expect(pageRangeError('2026-01-01', '', true)).toMatch('both dates')
  expect(pageRangeError('2026-01-01', '2026-12-31')).toBe('')
})
it('renders backend plan prices and counts without allowing unsupported edits', async () => {
  vi.spyOn(identity, 'adminBillingPlans').mockResolvedValue({ sandbox: true, available: true, observedAt: now, plans: [{ id: 'premium', name: 'Premium', amountMinor: 1750, currency: 'usd', interval: 'month', quality: 'Source quality', simultaneousStreams: 1, features: ['Feature from backend'], fullFilmPlayback: true, activeSubscribers: 3, status: 'configured' }] })
  vi.spyOn(identity, 'adminSubscriptions').mockResolvedValue({ items: [subscription], nextCursor: null })
  page(<SubscriptionManagement />)
  await screen.findByText(/17.50/); expect(screen.getByText('Feature from backend')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /create plan|edit plan/i })).not.toBeInTheDocument()
})
it('searches subscriptions, filters real status and follows backend pagination', async () => {
  vi.spyOn(identity, 'adminBillingPlans').mockResolvedValue({ sandbox: true, available: true, observedAt: now, plans: [] })
  const read = vi.spyOn(identity, 'adminSubscriptions').mockResolvedValue({ items: [subscription], nextCursor: id })
  page(<SubscriptionManagement />); await screen.findByText('sub_fixture')
  fireEvent.change(screen.getByLabelText('Search subscriptions'), { target: { value: 'sub_' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'sub_' }), expect.any(AbortSignal)))
  fireEvent.change(screen.getByLabelText('Subscription status'), { target: { value: 'canceled' } })
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'canceled' }), expect.any(AbortSignal)))
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ before: id }), expect.any(AbortSignal)))
})
it('reads fresh subscription detail and separates scheduling from cancellation', async () => {
  vi.spyOn(identity, 'adminBillingPlans').mockResolvedValue({ sandbox: true, available: true, observedAt: now, plans: [] })
  vi.spyOn(identity, 'adminSubscriptions').mockResolvedValue({ items: [subscription], nextCursor: null })
  const detail = vi.spyOn(identity, 'adminSubscription').mockResolvedValue(subscription)
  page(<SubscriptionManagement />); fireEvent.click(await screen.findByRole('button', { name: 'Inspect sub_fixture' }))
  await screen.findByText('Cancellation scheduled at period end')
  expect(detail).toHaveBeenCalledWith(id, expect.any(AbortSignal))
})
it('never turns a checkout reference or expired reservation into a successful payment', async () => {
  vi.spyOn(identity, 'adminCheckouts').mockResolvedValue({ items: [checkout], nextCursor: null })
  vi.spyOn(identity, 'adminCheckout').mockResolvedValue(checkout)
  page(<TransactionManagement />); fireEvent.click(await screen.findByRole('button', { name: 'Inspect cs_test_fixture' }))
  const drawer = screen.getByRole('dialog'); await waitFor(() => expect(drawer).toHaveTextContent('Payment status is not recorded'))
  expect(drawer).toHaveTextContent('Amount unavailable'); expect(drawer).not.toHaveTextContent(/paid|succeeded/i)
  expect(screen.queryByRole('button', { name: /refund|export/i })).not.toBeInTheDocument()
})
it('charts exact backend registrations and labels current subscriber snapshots separately', async () => {
  vi.spyOn(identity, 'adminBillingAnalytics').mockResolvedValue({ sandbox: true, observedAt: now, from: '2026-12-01', to: '2026-12-13', registrations: { total: 4, daily: [{ date: '2026-12-01', count: 4 }] }, subscriptions: { activeSubscribers: 2, scheduledCancellations: 1, cancellationRequests: 0, statusCounts: [{ status: 'active', count: 2 }] } })
  page(<AnalyticsPage />); await screen.findByText('Retained account registrations')
  fireEvent.click(screen.getByText('View daily data'))
  expect(screen.getByRole('table', { name: 'Daily registrations data' })).toHaveTextContent('2026-12-01')
  expect(screen.getByText(/Subscription counts are a current snapshot/)).toBeInTheDocument()
  expect(screen.getByText('Revenue trends')).toBeInTheDocument()
})
it('applies checkout date filters on submit and retries backend errors without inventing records', async () => {
  const read = vi.spyOn(identity, 'adminCheckouts').mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValue({ items: [], nextCursor: null })
  page(<TransactionManagement />); await screen.findByText('Checkout records unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText('No matching checkout records')
  fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-01' } })
  expect(read).toHaveBeenCalledTimes(2)
  fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-13' } })
  fireEvent.click(screen.getByRole('button', { name: 'Apply dates' }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ from: '2026-12-01', to: '2026-12-13' }), expect.any(AbortSignal)))
})
