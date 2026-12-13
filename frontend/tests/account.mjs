import { chromium, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultNavigationTimeout(90000)
const baseURL = process.env.ACCOUNT_APP_URL || 'http://localhost:5173'
const errors = [], writes = []
let signedIn = true, failSave = true
const account = { id: 'account-browser-test', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
let subscription = { status: 'active', premium: true, periodEnd: '2027-01-12T00:00:00Z', cancelAtPeriodEnd: false, cancellationPending: false, sandbox: true }
page.on('pageerror', error => errors.push(error.message))
await page.route('**/api/v1/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname
  let status = 200, body = { items: [], nextCursor: null }
  if (req.method() !== 'GET') writes.push(path)
  if (path.endsWith('/csrf')) body = { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) { status = signedIn ? 200 : 401; body = { accessToken: 'test-access' } }
  else if (path.endsWith('/me')) body = account
  else if (path.match(/\/profiles\/p[12]$/) && req.method() === 'PATCH') {
    if (failSave) { failSave = false; status = 503; body = { detail: 'Unavailable' } }
    else { const profile = account.profiles.find(item => path.endsWith(item.id)); profile.name = req.postDataJSON().name; body = profile }
  } else if (path.endsWith('/billing/subscription')) body = subscription
  else if (path.endsWith('/subscription/cancel')) { subscription = { ...subscription, cancellationPending: true }; body = { message: 'Pending' } }
  else if (path.endsWith('/password/change')) { signedIn = false; status = 204 }
  await route.fulfill({ status, contentType: 'application/json', body: status === 204 ? undefined : JSON.stringify(body) })
})
const nav = () => page.getByRole('navigation', { name: 'Account sections' })
const discard = () => page.getByRole('dialog', { name: 'Discard unsaved changes?' })
async function capture(name) {
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
  await page.screenshot({ path: `../.artifacts/account/${name}.png`, fullPage: true })
}
try {
  await mkdir('../.artifacts/account', { recursive: true })
  await page.goto(`${baseURL}/account/profile`)
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible()
  await capture('profile-desktop')
  await page.getByLabel('Full name').fill('Draft name')
  assert(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), 'Dirty forms warn on reload/close')
  await page.getByRole('button', { name: 'Open search', exact: true }).click()
  const searchDialog = page.getByRole('dialog', { name: 'Find your next film' })
  await searchDialog.getByRole('combobox', { name: 'Search films' }).fill('signal')
  await searchDialog.getByRole('combobox', { name: 'Search films' }).press('Enter')
  await expect(discard()).toBeVisible()
  await discard().getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(searchDialog).toBeVisible()
  await searchDialog.getByRole('combobox', { name: 'Search films' }).press('Escape')
  await expect(page.getByLabel('Full name')).toHaveValue('Draft name')
  assert.equal(await page.evaluate(() => document.body.style.overflow), '')
  await nav().getByRole('link', { name: 'Security', exact: true }).click()
  await expect(discard()).toBeVisible()
  await discard().getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByLabel('Full name')).toHaveValue('Draft name')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable')
  await expect(page.getByLabel('Full name')).toHaveValue('Draft name')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status')).toContainText('Profile saved')
  await page.getByLabel('Full name').fill('Discard this')
  await page.getByLabel('Viewing profile').selectOption('p2')
  await discard().getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.getByLabel('Viewing profile')).toHaveValue('p2')
  await expect(page.getByLabel('Full name')).toHaveValue('Family')
  await nav().getByRole('link', { name: 'Security', exact: true }).click()
  await nav().getByRole('link', { name: 'Profile', exact: true }).click()
  await page.getByLabel('Full name').fill('Back button draft')
  await page.evaluate(() => window.history.back())
  await expect(discard()).toBeVisible()
  await discard().getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByLabel('Full name')).toHaveValue('Back button draft')
  await page.evaluate(() => window.history.back())
  await expect(discard()).toBeVisible()
  await discard().getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.getByRole('heading', { name: 'Security', exact: true })).toBeVisible()
  await page.getByLabel('Current password', { exact: true }).fill('Forward-draft-42')
  await page.evaluate(() => window.history.forward())
  await expect(discard()).toBeVisible()
  await discard().getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByLabel('Current password', { exact: true })).toHaveValue('Forward-draft-42')
  await page.evaluate(() => window.history.forward())
  await discard().getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible()
  await nav().getByRole('link', { name: 'Preferences', exact: true }).click()
  await page.getByLabel('Default playback speed').selectOption('1.5')
  await page.getByLabel('Default subtitle language').selectOption('en')
  await page.getByRole('switch', { name: 'Start muted' }).check()
  await page.getByRole('button', { name: 'Save preferences' }).click()
  await expect(page.getByRole('status')).toContainText('Preferences saved')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('movie:playback-defaults:v1:account-browser-test')))
  assert.equal(stored.speed, 1.5); assert.equal(stored.subtitle, 'en'); assert.equal(stored.muted, true)
  await page.reload()
  await expect(page.getByLabel('Default playback speed')).toHaveValue('1.5')
  await capture('preferences-desktop')
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow')
    await capture(`preferences-${width}`)
  }
  await nav().getByRole('link', { name: 'Subscription', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Premium', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel subscription' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  assert(!writes.some(path => path.endsWith('/subscription/cancel')))
  await page.getByRole('button', { name: 'Cancel subscription' }).click()
  await page.getByRole('button', { name: 'Cancel at period end', exact: true }).click()
  await expect(page.getByText('Cancellation pending', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel subscription' })).toBeDisabled()
  await capture('subscription-mobile')
  await nav().getByRole('link', { name: 'Billing', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Billing history unavailable' })).toBeVisible()
  await nav().getByRole('link', { name: 'Privacy', exact: true }).click()
  await page.getByRole('button', { name: 'Clear browser preferences' }).click()
  await page.getByRole('button', { name: 'Clear preferences', exact: true }).click()
  assert.equal(await page.evaluate(() => localStorage.getItem('movie:playback-defaults:v1:account-browser-test')), null)
  await nav().getByRole('link', { name: 'Security', exact: true }).click()
  await page.getByLabel('Current password', { exact: true }).fill('Current-password-42')
  await page.getByLabel('New password', { exact: true }).fill('New-password-42')
  await page.getByLabel('Confirm new password', { exact: true }).fill('Different-password-42')
  await page.getByRole('button', { name: 'Update password' }).click()
  await expect(page.getByText('Passwords do not match.', { exact: true })).toBeVisible()
  assert(!writes.some(path => path.endsWith('/password/change')))
  await page.getByLabel('Confirm new password', { exact: true }).fill('New-password-42')
  await page.getByRole('button', { name: 'Update password' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Password changed')
  assert.equal(writes.filter(path => path.endsWith('/password/change')).length, 1)
  assert.deepEqual(errors, [])
  console.log('PASS: account profile ownership, validation, save failure recovery, dirty link/search/profile/back/forward/reload guards, browser-local defaults, cancellation confirmation/provider pending, privacy reset, password validation/session receipt; 1440/768/390px. Identity API intercepted.')
} finally { await browser.close() }
