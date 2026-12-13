import { chromium, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Browser integration against the built UI; API scenarios are explicit fixtures.
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultNavigationTimeout(90000)
const base = process.env.PRICING_APP_URL || 'http://localhost:8080'
const errors = [], writes = []
let signedIn = false, subscriptionFailure = false, checkoutFailure = false, expired = false
const account = { id: 'pricing-browser', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [] }
let subscription = { status: 'free', premium: false, sandbox: true, periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false }
const catalog = { sandbox: true, available: true, notice: 'SANDBOX ONLY - No real charges. Use Stripe test cards only.', plan: 'Legacy label', plans: [
  { id: 'free', name: 'Free', amountMinor: 0, currency: 'usd', interval: null, quality: 'Available source quality', simultaneousStreams: 2, features: ['Browse the published catalog', 'Save titles to your watchlist', 'Watch available trailers'], fullFilmPlayback: false },
  { id: 'premium', name: 'Premium', amountMinor: 2375, currency: 'usd', interval: 'month', quality: 'Available source quality', simultaneousStreams: 2, features: ['Everything in Free', 'Full-film playback when media is available', 'Resume films from saved progress', 'Cancel at the end of the current period'], fullFilmPlayback: true },
] }
page.on('pageerror', error => errors.push(error.message))
await page.route('https://checkout.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Hosted checkout test destination</h1>' }))
await page.route('**/api/v1/**', async route => {
  const path = new URL(route.request().url()).pathname
  let status = 200, body = { items: [], nextCursor: null }
  if (path.endsWith('/csrf')) body = { token: 'fixture-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) { status = signedIn && !expired ? 200 : 401; body = { accessToken: 'fixture-access' } }
  else if (path.endsWith('/me')) { status = signedIn && !expired ? 200 : 401; body = account }
  else if (path.endsWith('/billing/plans')) body = catalog
  else if (path.endsWith('/billing/subscription')) { status = expired ? 401 : subscriptionFailure ? 503 : 200; body = subscription }
  else if (path.endsWith('/billing/checkout')) { writes.push(path); status = checkoutFailure ? 503 : 200; body = { sandbox: true, url: 'https://checkout.stripe.com/c/pay/cs_test_pricing' } }
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
})
try {
  await mkdir('../.artifacts/pricing', { recursive: true })
  await page.goto(`${base}/pricing`)
  await expect(page.getByRole('link', { name: 'Select Premium' })).toBeVisible()
  await expect(page.getByText('$23.75', { exact: true })).toBeVisible()
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `No document overflow at ${width}`)
    await page.screenshot({ path: `../.artifacts/pricing/guest-${width}.png`, fullPage: true })
  }
  await page.getByText('Will I be charged real money?', { exact: true }).click()
  await expect(page.getByText(/No\. This platform currently offers Stripe sandbox/)).toBeVisible()
  await page.getByRole('link', { name: 'Select Premium' }).click()
  await expect(page).toHaveURL(/\/login\?next=%2Fpricing/)

  signedIn = true; subscriptionFailure = true
  await page.goto(`${base}/pricing`)
  await expect(page.getByText(/Could not verify your current subscription/)).toBeVisible()
  const checkout = () => page.getByRole('button', { name: 'Checkout in Stripe test mode' })
  await expect(checkout()).toBeDisabled()
  subscriptionFailure = false
  await page.getByRole('button', { name: 'Retry subscription check' }).click()
  await expect(checkout()).toBeEnabled()
  // A second browser tab already activated a membership: no checkout mutation.
  subscription = { ...subscription, status: 'active', premium: true, periodEnd: '2027-01-12T00:00:00Z' }
  await checkout().click()
  await expect(page.getByRole('link', { name: 'Manage Premium' })).toBeVisible()
  assert.equal(writes.length, 0)
  await page.getByRole('link', { name: 'Return to Free' }).click()
  await expect(page).toHaveURL(/\/account\/subscription/)
  await expect(page.getByRole('button', { name: 'Cancel subscription', exact: true })).toBeVisible()

  subscription = { ...subscription, status: 'free', premium: false, periodEnd: null }
  await page.goto(`${base}/pricing`)
  checkoutFailure = true
  await checkout().click()
  await expect(page).toHaveURL(/\/checkout\?plan=premium/)
  await page.getByRole('checkbox', { name: /I agree/ }).check()
  const proceed = page.getByRole('button', { name: 'Continue securely to Stripe' })
  await proceed.click()
  await expect(page.getByText(/The checkout request could not be confirmed/)).toBeVisible()
  await expect(proceed).toBeEnabled()
  checkoutFailure = false
  await proceed.click()
  await expect(page).toHaveURL('https://checkout.stripe.com/c/pay/cs_test_pricing')

  await page.goto(`${base}/pricing`)
  await expect(checkout()).toBeEnabled()
  expired = true
  await checkout().click()
  await page.getByRole('link', { name: 'Sign in again' }).click()
  await expect(page).toHaveURL(/\/login\?session=expired&next=%2Fpricing/)
  await expect(page.getByRole('heading', { name: 'Welcome back.', exact: true })).toBeVisible()
  assert.deepEqual(errors, [])
  // Separate context, no route interception: public production catalog smoke check.
  const live = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  live.on('response', response => { if (response.url().includes('/api/v1/')) console.log(`LIVE ${new URL(response.url()).pathname}: ${response.status()}`) })
  live.setDefaultNavigationTimeout(90000)
  await live.goto(`${base}/pricing`)
  await expect(live.getByRole('link', { name: 'Select Premium' })).toBeVisible({ timeout: 20000 })
  await expect(live.getByText('$10.00', { exact: true })).toBeVisible()
  await expect(live.getByRole('alert')).toHaveCount(0)
  await live.screenshot({ path: '../.artifacts/pricing/live-desktop.png', fullPage: true })
  await live.setViewportSize({ width: 390, height: 844 })
  assert(await live.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await live.screenshot({ path: '../.artifacts/pricing/live-mobile.png', fullPage: true })
  await live.close()
  console.log('PASS: pricing responsive layouts, guest redirect, FAQ, subscription retry, duplicate prevention, downgrade navigation, checkout failure/retry and session recovery. APIs are intercepted fixtures.')
  console.log('PASS: separate unmocked built pricing page displays the live sandbox catalog, desktop and mobile.')
} finally { await browser.close() }
