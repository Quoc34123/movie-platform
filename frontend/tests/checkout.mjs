import { chromium, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
page.setDefaultNavigationTimeout(90000)
const base = process.env.CHECKOUT_APP_URL || 'http://localhost:8080'
const account = { id: 'checkout-browser', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [] }
const plan = { id: 'premium', name: 'Premium', amountMinor: 2375, currency: 'usd', interval: 'month', quality: 'Available source quality', simultaneousStreams: 2, features: ['Full-film playback when media is available', 'Resume films from saved progress'], fullFilmPlayback: true }
const catalog = { sandbox: true, available: true, notice: 'SANDBOX ONLY - No real charges.', plan: 'legacy', plans: [plan] }
const free = { status: 'free', premium: false, sandbox: true, periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false }
let subscription = { ...free }, failPayment = true, failRead = false, signedIn = true, statusReads = 0
const pendingReceipt = { status: 'pending', sandbox: true, reference: 'cs_test_browser_owned', plan, subtotalMinor: 2375, discountMinor: 0, taxMinor: 0, totalMinor: 2375, currency: 'usd', paymentStatus: 'unpaid', checkoutStatus: 'open', subscription: free }
let receipt = { ...pendingReceipt }, writes = 0
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.route('https://checkout.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Simulated Stripe hosted checkout</h1>' }))
await page.route('**/api/v1/**', async route => {
  const path = new URL(route.request().url()).pathname
  let status = 200, body = { items: [], nextCursor: null }
  if (path.endsWith('/csrf')) body = { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) { status = signedIn ? 200 : 401; body = { accessToken: 'test-access' } }
  else if (path.endsWith('/me')) { status = signedIn ? 200 : 401; body = account }
  else if (path.endsWith('/billing/plans')) body = catalog
  else if (path.endsWith('/billing/subscription')) body = subscription
  else if (path.endsWith('/billing/checkout/status')) { statusReads++; status = failRead ? 503 : 200; body = receipt }
  else if (path.endsWith('/billing/checkout')) {
    writes++; await new Promise(resolve => setTimeout(resolve, 250))
    status = failPayment ? 503 : 200; body = { sandbox: true, url: 'https://checkout.stripe.com/c/pay/cs_test_browser_owned' }
  }
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
})
async function capture(name) { await page.screenshot({ path: `../.artifacts/checkout/${name}.png`, fullPage: true }) }
try {
  await mkdir('../.artifacts/checkout', { recursive: true })
  await page.goto(`${base}/pricing`)
  await page.getByRole('button', { name: 'Checkout in Stripe test mode' }).click()
  await expect(page).toHaveURL(/\/checkout\?plan=premium/)
  const pay = () => page.getByRole('button', { name: 'Continue securely to Stripe' })
  await expect(pay()).toBeDisabled()
  await expect(page.getByText('$23.75', { exact: true }).first()).toBeVisible()
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'Entering checkout starts at its heading, independent of pricing scroll position')
  await expect(page.getByRole('textbox', { name: /card|promo/i })).toHaveCount(0)
  assert.equal(writes, 0)
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `No overflow ${width}`)
    await capture(`review-${width}`)
  }
  await page.getByRole('checkbox', { name: /I agree/ }).check()
  await page.evaluate(() => { const form = document.querySelector('main form'); form.requestSubmit(); form.requestSubmit() })
  await expect(page.getByRole('alert')).toContainText('The checkout request could not be confirmed')
  assert.equal(writes, 1, 'Synchronous duplicate submits create one API mutation')
  await expect(pay()).toBeEnabled()
  await page.getByRole('link', { name: 'Check payment status', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Payment pending', exact: true })).toBeVisible()
  assert.equal(writes, 1, 'Status checks never initiate another payment')
  receipt = { ...pendingReceipt, status: 'succeeded', paymentStatus: 'paid', checkoutStatus: 'complete', subscription: { ...free, status: 'incomplete' } }
  await page.getByRole('button', { name: 'Check status again' }).click()
  await expect(page.getByRole('heading', { name: 'Activating your membership' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Start watching' })).toHaveCount(0)
  receipt = { ...receipt, subscription: { ...free, status: 'active', premium: true, periodEnd: '2027-01-12T00:00:00Z' } }
  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible({ timeout: 12000 })
  await expect(page.getByRole('link', { name: 'Start watching' })).toBeVisible()
  await capture('verified-success-mobile')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await capture('verified-success-desktop')
  await page.setViewportSize({ width: 390, height: 1000 })
  const readsAfterSuccess = statusReads
  await page.waitForTimeout(5500)
  assert.equal(statusReads, readsAfterSuccess, 'Polling stops after activation')

  receipt = { ...pendingReceipt }
  await page.goto(`${base}/payment/success?status=paid&amount=1&reference=forged`)
  await expect(page.getByRole('heading', { name: 'Payment pending', exact: true })).toBeVisible()
  await expect(page.getByText('forged', { exact: true })).toHaveCount(0)
  await page.goto(`${base}/payment/cancelled`)
  await expect(page.getByRole('heading', { name: 'You left checkout' })).toBeVisible()
  await capture('cancelled-mobile')
  receipt = { ...pendingReceipt, status: 'expired', checkoutStatus: 'expired' }
  await page.goto(`${base}/payment/failed`)
  await expect(page.getByRole('heading', { name: 'Checkout expired' })).toBeVisible()
  await capture('expired-mobile')
  failRead = true
  await page.goto(`${base}/payment/pending`)
  await expect(page.getByRole('heading', { name: 'Payment verification unavailable' })).toBeVisible()
  failRead = false; receipt = { ...pendingReceipt }
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Payment pending', exact: true })).toBeVisible()

  await page.goto(`${base}/checkout?plan=premium`)
  await expect(page.getByRole('checkbox', { name: /I agree/ })).toBeVisible()
  subscription = { ...free, status: 'active', premium: true }
  await page.getByRole('checkbox', { name: /I agree/ }).check()
  await pay().click()
  await expect(page.getByRole('alert')).toContainText('already has a subscription')
  assert.equal(writes, 1)
  subscription = { ...free }; failPayment = false
  await page.goto(`${base}/checkout?plan=premium`)
  await page.getByRole('checkbox', { name: /I agree/ }).check()
  await pay().click()
  await expect(page).toHaveURL('https://checkout.stripe.com/c/pay/cs_test_browser_owned')
  signedIn = false
  await page.goto(`${base}/checkout?plan=premium`)
  await expect(page).toHaveURL(/\/login\?next=%2Fcheckout%3Fplan%3Dpremium/)
  assert.deepEqual(errors, [])
  console.log('PASS: built checkout and payment UI, responsive layouts, required agreement, duplicate prevention, ambiguous retry, server-only result verification, incomplete-to-active polling, cancellation, expiry, verification failure/retry, existing subscription block, hosted redirect and guest return. API/gateway responses are explicit fixtures; no real payment made.')
} finally { await browser.close() }
