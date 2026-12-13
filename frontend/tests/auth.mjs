import { chromium, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Browser verification uses intercepted identity responses, not real credentials.
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultNavigationTimeout(90000)
const errors = [], writes = []
page.on('pageerror', error => errors.push(error.message))
let signedIn = false
await page.route('**/api/v1/**', async route => {
  const request = route.request(), path = new URL(request.url()).pathname
  let status = 200, data = { items: [], nextCursor: null }
  if (request.method() === 'POST') writes.push(path)
  if (path.endsWith('/csrf')) data = { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) { status = signedIn ? 200 : 401; data = { accessToken: 'test-access' } }
  else if (path.endsWith('/login')) { signedIn = true; data = { accessToken: 'test-access' } }
  else if (path.endsWith('/me')) data = { id: 'viewer', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'main', name: 'Main' }] }
  else if (path.endsWith('/register')) { status = 202; data = { message: 'Processed' } }
  else if (path.endsWith('/reset') || path.endsWith('/confirm') || path.endsWith('/forgot')) status = 204
  await route.fulfill({ status, contentType: 'application/json', body: status === 204 ? undefined : JSON.stringify(data) })
})
const capture = async name => { await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) }); await page.screenshot({ path: `../.artifacts/auth/${name}.png`, fullPage: true }) }
try {
  await mkdir('../.artifacts/auth', { recursive: true })
  await page.goto('http://localhost:5173/login')
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByLabel('Email address')).toBeFocused()
  await capture('login-desktop')
  await page.goto('http://localhost:5173/register')
  await page.getByLabel('Full name').fill('Viewer')
  await page.getByLabel('Email address').fill('viewer@example.test')
  await page.getByLabel('Password', { exact: true }).fill('A-long-password-42')
  await page.getByRole('button', { name: 'Show password', exact: true }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
  await page.getByLabel('Confirm password', { exact: true }).fill('A-long-password-42')
  await page.getByRole('checkbox').check()
  await capture('register-desktop')
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow')
    await capture(`register-${width}`)
  }
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('status')).toContainText('If this address can be registered')
  await page.goto('http://localhost:5173/reset#token=browser-test-token')
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible()
  assert.equal(new URL(page.url()).hash, '')
  await page.getByLabel('New password', { exact: true }).fill('A-new-password-42')
  await page.getByLabel('Confirm password', { exact: true }).fill('A-new-password-42')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByRole('status')).toContainText('Password changed')
  await page.goto('http://localhost:5173/verify#token=verification-test')
  await expect(page.getByRole('button', { name: 'Verify email' })).toBeVisible()
  assert(!writes.some(path => path.endsWith('/confirm')))
  await page.getByRole('button', { name: 'Verify email' }).click()
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()
  await page.goto('http://localhost:5173/settings')
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible()
  assert(new URL(page.url()).searchParams.get('next') === '/settings')
  await page.getByLabel('Email address').fill('viewer@example.test')
  await page.getByLabel('Password', { exact: true }).fill('A-long-password-42')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible()
  assert.equal(new URL(page.url()).pathname, '/settings')
  assert.deepEqual(errors, [])
  console.log('PASS: auth validation, visibility, registration, reset, explicit verification, intended redirect, responsive layouts; intercepted identity API.')
} finally { await browser.close() }
