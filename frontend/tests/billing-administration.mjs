import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] }), context = await browser.newContext({ reducedMotion: 'reduce' }), page = await context.newPage(), errors = []
page.on('pageerror', error => errors.push(error.message))
const base = process.env.BILLING_ADMIN_APP_URL || 'http://localhost:8080', ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'], now = '2026-12-13T00:00:00Z'
const rows = ids.map((accountId, index) => ({ accountId, customer: { id: accountId, name: ['Alice', 'Bob'][index], email: ['alice@example.test', 'bob@example.test'][index] }, reference: ['sub_alpha', 'sub_bravo'][index], status: index ? 'past_due' : 'active', periodEnd: '2099-01-01T00:00:00Z', cancelAtPeriodEnd: !index, cancellationPending: false, premium: !index, updatedAt: now }))
const checkouts = rows.map((row, index) => ({ accountId: row.accountId, customer: row.customer, reference: `cs_test_${index ? 'bravo' : 'alpha'}`, reservationId: row.accountId, reservedAt: `2026-12-${index ? '01' : '12'}T00:00:00Z`, expiresAt: '2000-01-01T00:00:00Z', paymentStatus: null, amountMinor: null, currency: null, paymentMethod: null }))
let role = 'ADMIN', reads = 0, failAnalytics = false
const queries = []
await page.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname
  let body = {}, status = 200
  if (request.method() !== 'GET' && path.includes('/admin/')) throw new Error('Administration must be read only')
  if (path.endsWith('/csrf')) body = { token: 'fixture-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) body = { accessToken: 'fixture-access' }
  else if (path.endsWith('/me')) body = { id: 'fixture-admin', email: 'admin@example.test', role, emailVerified: true, profiles: [] }
  else if (path.includes('/admin/')) {
    reads++; queries.push({ path, ...Object.fromEntries(url.searchParams) })
    if (path.endsWith('/movies') || path.endsWith('/genres')) body = { items: [], nextCursor: null }
    else if (path.endsWith('/billing/plans')) body = { sandbox: true, available: true, observedAt: now, plans: [
      { id: 'free', name: 'Free', amountMinor: 0, currency: 'usd', interval: null, quality: 'Available source quality', simultaneousStreams: 1, features: ['Fixture free feature'], fullFilmPlayback: false, activeSubscribers: null, status: 'configured' },
      { id: 'premium', name: 'Premium', amountMinor: 1750, currency: 'usd', interval: 'month', quality: 'Available source quality', simultaneousStreams: 1, features: ['Feature from backend'], fullFilmPlayback: true, activeSubscribers: 2, status: 'configured' },
    ] }
    else if (path.endsWith('/billing/analytics')) {
      const from = url.searchParams.get('from') || '2026-12-01', to = url.searchParams.get('to') || '2026-12-13', daily = [{ date: '2026-12-01', count: 3 }, { date: '2026-12-12', count: 1 }].filter(item => item.date >= from && item.date <= to)
      body = { sandbox: true, observedAt: now, from, to, registrations: { total: daily.reduce((sum, item) => sum + item.count, 0), daily }, subscriptions: { activeSubscribers: 2, scheduledCancellations: 1, cancellationRequests: 0, statusCounts: [{ status: 'active', count: 2 }] } }; if (failAnalytics) status = 503
    } else if (path.endsWith('/billing/subscriptions') || path.endsWith('/billing/checkouts')) {
      const source = path.endsWith('/subscriptions') ? rows : checkouts, q = (url.searchParams.get('q') || '').toLowerCase()
      const filtered = source.filter(row => (!q || `${row.reference} ${row.accountId}`.toLowerCase().includes(q)) && (!url.searchParams.get('status') || row.status === url.searchParams.get('status')) && (!url.searchParams.get('from') || row.reservedAt?.slice(0, 10) >= url.searchParams.get('from')) && (!url.searchParams.get('to') || row.reservedAt?.slice(0, 10) <= url.searchParams.get('to')))
      const offset = url.searchParams.has('before') ? 1 : 0
      body = { items: filtered.slice(offset, offset + 1), nextCursor: filtered.length > offset + 1 ? filtered[offset].accountId : null }
    } else if (path.includes('/billing/subscriptions/')) body = rows.find(row => path.endsWith(row.accountId))
    else if (path.includes('/billing/checkouts/')) body = checkouts.find(row => path.endsWith(row.accountId))
  }
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
})
try {
  await mkdir('../.artifacts/billing-administration', { recursive: true })
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto(`${base}/admin/subscriptions`)
    await expect(page.getByText(/17.50/)).toBeVisible(); await expect(page.getByText('Feature from backend')).toBeVisible()
    await expect(page.getByRole('button', { name: /create plan|edit plan/i })).toHaveCount(0)
    await page.screenshot({ path: `../.artifacts/billing-administration/subscriptions-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByLabel('Subscription status').selectOption('past_due'); await expect(page.getByText('sub_bravo', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await page.getByLabel('Search subscriptions').fill('sub_alpha'); await expect(page.getByText('sub_alpha', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Inspect sub_alpha' }).click()
    const subscription = page.getByRole('dialog', { name: 'Subscription details' }); await expect(subscription.getByText('Cancellation scheduled at period end')).toBeVisible()
    await subscription.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('button', { name: 'Clear filters' }).click(); await page.getByRole('button', { name: 'Next page' }).click(); await expect(page.getByText('sub_bravo', { exact: true })).toBeVisible()
    await page.goto(`${base}/admin/transactions`); await page.getByRole('button', { name: 'Inspect cs_test_alpha' }).click()
    const detail = page.getByRole('dialog', { name: 'Checkout record details' }); await expect(detail.getByText('Payment status is not recorded', { exact: true })).toBeVisible(); await expect(detail.getByText('Amount unavailable')).toBeVisible()
    await expect(detail).not.toContainText(/paid|succeeded/i); await detail.getByRole('button', { name: 'Close dialog' }).click()
    await expect(page.getByRole('button', { name: /refund|export/i })).toHaveCount(0)
    await page.screenshot({ path: `../.artifacts/billing-administration/checkouts-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByLabel('From date', { exact: true }).fill('2026-12-12'); await page.getByLabel('To date', { exact: true }).fill('2026-12-13'); await page.getByRole('button', { name: 'Apply dates' }).click()
    await expect.poll(() => queries.filter(query => query.path.endsWith('/checkouts')).at(-1)?.from).toBe('2026-12-12')
    await page.goto(`${base}/admin/analytics`); await expect(page.getByText('Retained account registrations', { exact: true })).toBeVisible()
    await page.getByText('View daily data', { exact: true }).click(); await expect(page.getByRole('table', { name: 'Daily registrations data' })).toContainText('2026-12-01')
    await expect(page.getByText('Revenue trends', { exact: true })).toBeVisible()
    await page.screenshot({ path: `../.artifacts/billing-administration/analytics-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  }
  await page.getByLabel('From date', { exact: true }).fill('2026-12-12'); await page.getByLabel('To date', { exact: true }).fill('2026-12-13'); await page.getByRole('button', { name: 'Apply dates' }).click()
  await expect(page.getByRole('article').filter({ hasText: 'Retained registrations in range' }).getByText('1', { exact: true })).toBeVisible()
  await expect(page.getByRole('article').filter({ hasText: 'Active Premium subscribers' }).getByText('2', { exact: true })).toBeVisible()
  failAnalytics = true; await page.getByRole('button', { name: 'Refresh analytics' }).click(); await expect(page.getByText('Analytics unavailable', { exact: true })).toBeVisible()
  failAnalytics = false; await page.getByRole('button', { name: 'Try again', exact: true }).click(); await expect(page.getByText('Retained account registrations', { exact: true })).toBeVisible()
  role = 'VIEWER'; const previous = reads; await page.goto(`${base}/admin/transactions`); await expect(page.getByRole('heading', { name: 'Admin access required' })).toBeVisible(); assert.equal(reads, previous)
  assert.deepEqual(errors, [])
  console.log('PASS: backend-priced plans, subscription search/status/cursor/fresh details, unknown checkout payments/date filters, accessible exact analytics/snapshot semantics/error retry, no mutations, viewer guard and 1440/1024/390 layouts (intercepted fixtures).')
} finally { await browser.close() }
