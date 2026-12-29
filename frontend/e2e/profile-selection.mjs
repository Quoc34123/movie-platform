// UI acceptance with controlled API responses; creates no accounts or playback sessions.
import { chromium, expect } from '@playwright/test'

const base = process.env.UI_BASE || 'http://127.0.0.1:8080'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Use an owned loopback web server')
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const account = { id: 'profile-ui-fixture', email: 'fixture@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'main', name: 'Main' }, { id: 'family', name: 'Family' }] }
const film = { id: 'fixture-film', title: 'Profile fixture film', synopsis: 'Browser test fixture.', releaseYear: 2026, genres: [], createdAt: '' }
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(45000)
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    let body = { items: [], nextCursor: null }, status = 200
    if (path === '/auth/csrf') body = { token: 'fixture', headerName: 'X-CSRF-TOKEN' }
    else if (path === '/auth/refresh') body = { accessToken: 'ui-fixture', tokenType: 'Bearer', expiresIn: 600 }
    else if (path === '/auth/me') body = account
    else if (path === '/movies') body = { items: [film], nextCursor: null }
    else if (path === '/movies/fixture-film') body = film
    else if (path === '/billing/subscription') body = { premium: true, status: 'active', periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false, sandbox: true }
    else if (path.includes('/watch-progress/')) { body = { detail: 'No saved progress' }; status = 404 }
    else if (path === '/playback/sessions') { body = { detail: 'UI fixture ends before media loading' }; status = 503 }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto(`${base}/profiles`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Watch as Family' }).click()
  console.log('Selected Family')
  await expect(page).toHaveURL(`${base}/`)
  await expect(page.getByLabel('Viewing profile')).toHaveValue('family')
  await page.goto(`${base}/movies`, { waitUntil: 'domcontentloaded' })
  console.log('Opened discovery')
  await expect(page.getByLabel('Viewing profile')).toHaveValue('family')
  await page.getByRole('link', { name: 'View Profile fixture film details' }).click()
  console.log('Opened film detail')
  await expect(page.getByLabel('Viewing profile')).toHaveValue('family')
  await page.getByRole('link', { name: 'Watch Now', exact: true }).click()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByLabel('Viewing profile')).toHaveValue('family')
  const request = page.waitForRequest(request => request.url().endsWith('/api/v1/playback/sessions') && request.method() === 'POST')
  await page.getByRole('button', { name: 'Start Premium playback' }).click()
  expect((await request).postDataJSON()).toEqual({ profileId: 'family', movieId: 'fixture-film' })
  console.log('PASS mobile profile selection → discovery → film detail → reload → correct playback identity')
} finally { await browser.close() }
