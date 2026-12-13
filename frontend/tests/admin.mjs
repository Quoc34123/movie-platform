import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const context = await browser.newContext({ reducedMotion: 'reduce' })
const page = await context.newPage()
const base = process.env.ADMIN_APP_URL || 'http://localhost:8080'
const account = { id: 'fixture-admin', email: 'admin@example.test', role: 'ADMIN', emailVerified: true, profiles: [{ id: 'p', name: 'Operator' }] }
const genres = [{ id: 'g1', name: 'Drama' }, { id: 'g2', name: 'Adventure' }]
const movies = [
  { id: '11111111-1111-4111-8111-111111111111', title: 'Alpha Film', releaseYear: 2026, published: true, genres: [genres[0]], synopsis: 'A browser test fixture.', createdAt: '2026-12-13T00:00:00Z' },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Bravo Film', releaseYear: 2025, published: false, genres: genres, synopsis: 'A draft test fixture.', createdAt: '2026-11-12T00:00:00Z' },
  { id: '33333333-3333-4333-8333-333333333333', title: 'Charlie Film', releaseYear: null, published: true, genres: [genres[1]], synopsis: '', createdAt: '2026-10-11T00:00:00Z' },
]
let role = 'ADMIN', denied = false, expired = false, adminReads = 0, apiFailure = false
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.route('**/api/v1/**', async route => {
  const url = new URL(route.request().url()), path = url.pathname
  let status = 200, body = {}
  if (path.endsWith('/csrf')) body = { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) { status = role === 'GUEST' || expired ? 401 : 200; body = { accessToken: 'fixture-access' } }
  else if (path.endsWith('/me')) body = { ...account, role }
  else if (path.includes('/admin/')) {
    adminReads++
    status = denied ? 403 : expired ? 401 : apiFailure ? 503 : 200
    if (path.endsWith('/movies')) body = url.searchParams.has('before') ? { items: movies.slice(2), nextCursor: null } : { items: movies.slice(0, 2), nextCursor: '22222222-2222-4222-8222-222222222222' }
    else if (path.endsWith('/genres')) body = { items: genres, nextCursor: null }
    else if (path.endsWith('/usage')) { const genre = genres.find(genre => path.endsWith(`/${genre.id}/usage`)); body = { ...genre, associatedContentCount: movies.filter(movie => movie.genres.some(item => item.id === genre?.id)).length } }
    else if (path.endsWith('/users') || path.endsWith('/media/assets')) body = { items: [], nextCursor: null }
    else if (path.endsWith('/admin/billing/plans')) body = { sandbox: true, available: false, observedAt: '2026-12-13T00:00:00Z', plans: [] }
    else if (path.endsWith('/admin/billing/subscriptions') || path.endsWith('/admin/billing/checkouts')) body = { items: [], nextCursor: null }
    else if (path.endsWith('/admin/billing/analytics')) body = { sandbox: true, observedAt: '2026-12-13T00:00:00Z', from: '2026-12-01', to: '2026-12-13', registrations: { total: 0, daily: [] }, subscriptions: { activeSubscribers: 0, scheduledCancellations: 0, cancellationRequests: 0, statusCounts: [] } }
    else if (path.includes('/admin/movies/')) body = movies.find(movie => path.endsWith(movie.id)) || {}
  }
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
})
try {
  await mkdir('../.artifacts/admin', { recursive: true })
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(`${base}/admin`)
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
    await expect(page.getByText('Published and draft catalog records')).toBeVisible()
    await expect(page.getByRole('article').filter({ hasText: 'Total movies' }).getByText('3', { exact: true })).toBeVisible()
    await expect(page.getByRole('article').filter({ hasText: 'Total revenue' }).getByText('Metric API unavailable')).toBeVisible()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: `../.artifacts/admin/dashboard-${width}.png`, fullPage: true })
    if (width > 900) {
      await page.getByRole('button', { name: 'Collapse sidebar' }).click()
      await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
      await page.getByRole('button', { name: 'Expand sidebar' }).click()
    } else {
      await page.getByRole('button', { name: 'Open admin navigation' }).click()
      await page.getByRole('dialog').getByRole('link', { name: 'Movies', exact: true }).click()
      await expect(page).toHaveURL(/\/admin\/movies$/)
    }
    await page.getByRole('button', { name: 'Search administration' }).click()
    await page.getByRole('searchbox', { name: 'Admin search' }).fill('Bravo')
    await page.getByRole('dialog').getByRole('link', { name: /Bravo Film/ }).click()
    await expect(page.getByRole('heading', { name: 'Bravo Film', exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Back to movies', exact: true }).click()
    const search = page.getByRole('searchbox', { name: 'Search records' })
    await search.fill('Alpha')
    await expect(search).toBeFocused()
    await expect(page.getByRole('link', { name: 'Alpha Film', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bravo Film', exact: true })).toHaveCount(0)
    await page.screenshot({ path: `../.artifacts/admin/movies-${width}.png`, fullPage: true })
    for (const [path, heading] of [['genres', 'Genres'], ['media', 'Media Library'], ['users', 'Users'], ['subscriptions', 'Subscriptions'], ['transactions', 'Transactions'], ['tv', 'TV Series'], ['episodes', 'Seasons and Episodes'], ['settings', 'System settings'], ['analytics', 'Analytics']]) {
      await page.goto(`${base}/admin/${path}`)
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
        if (path === 'settings') {
          await expect(page.getByRole('tab')).toHaveCount(9)
          await page.getByRole('tab', { name: 'Audit logs', exact: true }).click()
          await expect(page.getByLabel('Account ID', { exact: true })).toBeVisible()
          await page.getByRole('button', { name: 'Load activity', exact: true }).click()
          await expect(page.getByRole('alert')).toContainText('valid account UUID')
          await page.getByRole('button', { name: 'Clear lookup', exact: true }).click()
          await page.screenshot({ path: `../.artifacts/admin/settings-${width}.png`, fullPage: true })
        }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${path} overflow ${width}`)
    }
  }
  await page.goto(`${base}/admin`)
  await page.getByLabel('From date').fill('2027-01-01')
  await expect(page.getByText('No additions in this range')).toBeVisible()
  await page.getByRole('button', { name: 'All time', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'Alpha Film 2026', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Admin notifications' }).click()
  await expect(page.getByRole('dialog')).toContainText('No unread count is available')
  await page.keyboard.press('Escape')
  apiFailure = true
  await page.getByRole('button', { name: 'Refresh data' }).click()
  await expect(page.getByRole('heading', { name: 'Administration data unavailable' })).toBeVisible()
  apiFailure = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Published and draft catalog records')).toBeVisible()
  denied = true
  await page.getByRole('button', { name: 'Refresh data' }).click()
  await expect(page.getByRole('heading', { name: 'Admin access required' })).toBeVisible()
  denied = false
  for (const identityRole of ['GUEST', 'VIEWER']) {
    role = identityRole; adminReads = 0
    await page.goto(`${base}/admin/movies`)
    await expect(page.getByRole('heading', { name: 'Admin access required' })).toBeVisible()
    assert.equal(adminReads, 0)
  }
  role = 'ADMIN'
  await page.goto(`${base}/admin`)
  await expect(page.getByText('Published and draft catalog records')).toBeVisible()
  expired = true
  await page.getByRole('button', { name: 'Refresh data' }).click()
  await expect(page.getByRole('heading', { name: 'Administrator session ended' })).toBeVisible()
  await page.getByRole('link', { name: 'Sign in again' }).click()
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin$/)
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  assert.deepEqual(errors, [])
  console.log('PASS: admin roles, expired/forbidden sessions, cursor data, search, dates, tables, navigation, dialogs, errors/retry and responsive layouts at 1440/1024/390px; fixture APIs only.')
} finally { await browser.close() }
