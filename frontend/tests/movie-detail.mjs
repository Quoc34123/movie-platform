import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []; const writes = []
page.on('pageerror', error => errors.push(error.message))
const movie = { id: 'detail-film', title: 'A Signal from Home', synopsis: 'A small team discovers an unexpected transmission.', releaseYear: 2026, genres: [{ id: 'g', name: 'Science Fiction' }], createdAt: '' }
let signedIn = false; let saved = true; let deleted = 0; let starts = 0; let premium = true
const account = { id: 'viewer', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
await page.route('**/api/v1/**', async route => {
  const request = route.request(); const url = new URL(request.url()); const path = url.pathname
  let data = { items: [], nextCursor: null }; let status = 200
  if (request.method() !== 'GET' && !path.includes('/auth/')) writes.push(path)
  if (path.endsWith('/auth/refresh')) { status = signedIn ? 200 : 401; data = { accessToken: 'test-access', tokenType: 'Bearer', expiresIn: 300 } }
  else if (path.endsWith('/auth/csrf')) data = { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/auth/me')) data = account
  else if (path.endsWith('/billing/subscription')) data = { premium, status: premium ? 'active' : 'free', periodEnd: null, cancelAtPeriodEnd: false, cancellationPending: false, sandbox: true }
  else if (path.endsWith('/my-list/detail-film')) { saved = request.method() === 'PUT'; status = 204 }
  else if (path.includes('/my-list')) data = { items: saved && path.includes('/p1/') ? [{ movieId: movie.id, title: movie.title, releaseYear: 2026, savedAt: '' }] : [], nextCursor: null }
  else if (path.includes('/watch-progress/')) data = { movieId: movie.id, positionSeconds: path.includes('/p1/') ? 300 : 0, durationSeconds: 7200, completed: false, sessionId: 'old', writeEpoch: 'epoch', updatedAt: '' }
  else if (path === '/api/v1/playback/sessions') { starts++; data = { id: '11111111-1111-4111-8111-111111111111', movieId: movie.id, assetId: '22222222-2222-4222-8222-222222222222', mode: 'TRAILER', manifestUrl: '/media/hls/22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111/master.m3u8', expiresAt: new Date(Date.now() + 120_000).toISOString() } }
  else if (path.startsWith('/api/v1/playback/sessions/') && request.method() === 'DELETE') { deleted++; status = 204 }
  else if (path.endsWith('/genres')) data = { items: movie.genres, nextCursor: null }
  else if (path.endsWith('/movies/detail-film')) data = movie
  else if (path.includes('/movies/')) status = 404
  else if (path.endsWith('/movies')) data = { items: [movie, { ...movie, id: 'another-film', title: 'Another Story' }], nextCursor: null }
  await route.fulfill({ status, contentType: 'application/json', body: status === 204 ? undefined : JSON.stringify(data) })
})
await page.route('**/media/hls/**', async route => { await new Promise(resolve => setTimeout(resolve, 2000)); await route.fulfill({ status: 404, body: '' }).catch(() => {}) })
try {
  await page.goto('http://localhost:5173/movies/preview-film-0?preview=cinema')
  await page.getByRole('heading', { level: 1, name: 'The Quiet Signal' }).waitFor()
  await expect(page).toHaveTitle(/The Quiet Signal.*Preview/)
  await page.getByRole('button', { name: 'Read more', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('button', { name: 'Watch Trailer', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('No media sessions are created')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Add to Watchlist' }).click()
  await expect(page.getByRole('button', { name: 'In My List' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Open gallery image 1:/ }).click()
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Show less' }).click()
  await page.getByRole('button', { name: 'Dismiss Watchlist updated in this preview only' }).click()
  await mkdir('.artifacts/movie-detail', { recursive: true })
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0) })
  await page.screenshot({ path: '.artifacts/movie-detail/desktop.png', fullPage: true })
  assert.equal(writes.length, 0, 'Preview must not write to account or playback APIs')
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Overflow at ${width}`)
  }
  await page.screenshot({ path: '.artifacts/movie-detail/mobile.png', fullPage: true })
  await page.goto('http://localhost:5173/movies/detail-film')
  await expect(page.getByRole('link', { name: 'Sign in to watch' })).toHaveAttribute('href', '/login')
  await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }) })
  signedIn = true
  await page.reload()
  await expect(page.getByRole('link', { name: 'Resume Watching' })).toHaveAttribute('href', '/watch/detail-film?profile=p1')
  await expect(page.getByRole('button', { name: 'In My List' })).toBeEnabled()
  await page.getByRole('button', { name: 'In My List' }).click()
  await expect(page.getByRole('button', { name: 'Add to Watchlist' })).toBeEnabled()
  assert.equal(saved, false)
  await page.getByLabel('Viewing profile').selectOption('p2')
  await expect(page.getByRole('link', { name: 'Watch Now', exact: true })).toHaveAttribute('href', '/watch/detail-film?profile=p2')
  await page.getByRole('button', { name: 'Share Movie' }).click()
  await expect(page.getByRole('dialog').getByLabel('Movie link')).toHaveValue('http://localhost:5173/movies/detail-film')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Watch Trailer', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start trailer' }).click()
  await expect.poll(() => starts).toBe(1)
  await page.keyboard.press('Escape')
  await expect.poll(() => deleted).toBe(1)
  premium = false; await page.reload()
  await expect(page.getByRole('link', { name: 'Get Premium to watch' })).toHaveAttribute('href', '/pricing')
  await expect(page.locator('head meta[name="description"]')).toHaveAttribute('content', movie.synopsis)
  await page.goto('http://localhost:5173/movies/missing')
  await page.getByRole('heading', { name: 'Film not found' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Movie detail browser checks passed: preview isolation, synopsis/gallery/trailer dialogs, responsive layout, membership/profile sync, resume, Premium gate, sharing, trailer cleanup and metadata.')
} finally { await browser.close() }
