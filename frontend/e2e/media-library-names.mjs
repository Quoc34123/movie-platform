// Deployed frontend with controlled metadata. Never uploads, deletes or plays videos.
import { chromium, expect as playwrightExpect } from '@playwright/test'
const expect = playwrightExpect.configure({ timeout: 30000 })

const base = process.env.UI_BASE || 'http://127.0.0.1:8080'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Use an owned loopback frontend')
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444']
const movieId = '55555555-5555-4555-8555-555555555555', episodeId = '66666666-6666-4666-8666-666666666666', missingId = '77777777-7777-4777-8777-777777777777'
const source = { state: 'ready', bytes: 1024, contentType: 'video/mp4', createdAt: '2026-12-26T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z', kind: 'FULL' }
const assets = [{ ...source, id: ids[0], movieId, fileName: null }, { ...source, id: ids[1], movieId, fileName: 'alternate-cut.mp4' }, { ...source, id: ids[2], movieId: episodeId, fileName: 'episode.mp4' }, { ...source, id: ids[3], movieId: missingId, fileName: null }]
const title = 'A recognizable feature film', episodeTitle = 'A recognizable series (3)'
const movie = { id: movieId, title, contentType: 'MOVIE', synopsis: '', releaseYear: 2020, published: false, genres: [], createdAt: source.createdAt }
const errors = [], lookups = []
let previews = 0
try {
  const page = await browser.newPage({ viewport: { width: 1365, height: 950 } })
  page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(45000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname.replace('/api/v1', '')
    let status = 200, body = { items: [], nextCursor: null }
    if (path === '/auth/csrf') body = { token: 'fixture', headerName: 'X-CSRF-TOKEN' }
    else if (path === '/auth/refresh') body = { accessToken: 'ui-fixture', tokenType: 'Bearer', expiresIn: 600 }
    else if (path === '/auth/me') body = { id: 'fixture-admin', email: 'fixture@example.test', role: 'ADMIN', emailVerified: true, profiles: [{ id: '88888888-8888-4888-8888-888888888888', name: 'Main' }] }
    else if (path === '/admin/media/assets') body = url.searchParams.has('before') ? { items: [assets[3]], nextCursor: null } : { items: assets.slice(0, 3), nextCursor: ids[2] }
    else if (path.startsWith('/admin/media/assets/') && !path.endsWith('/preview')) body = assets.find(asset => path.endsWith(asset.id))
    else if (path === `/admin/movies/${movieId}`) { lookups.push(movieId); body = movie }
    else if (path === `/admin/movies/${episodeId}/episode-context`) body = { episode: { id: episodeId, number: 3 }, series: { id: 'series', title: 'A recognizable series' }, previous: null, next: null }
    else if (path === `/admin/movies/${episodeId}`) { lookups.push(episodeId); body = { ...movie, id: episodeId, title: episodeTitle, contentType: 'EPISODE' } }
    else if (path === `/admin/movies/${missingId}`) { status = 404; body = { status: 404 } }
    else if (path.endsWith('/preview')) { previews++; status = 503 }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto(`${base}/admin/media`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(2)
  await expect(page.getByRole('heading', { name: episodeTitle, exact: true })).toBeVisible()
  await expect(page.getByText('alternate-cut.mp4', { exact: true })).toBeVisible()
  await expect(page.getByText('Original file name not saved', { exact: true })).toBeVisible()
  expect(lookups.filter(id => id === movieId)).toHaveLength(1)
  await page.screenshot({ path: '../.artifacts/media-library-names-desktop.png', fullPage: true })
  await page.getByRole('button', { name: 'List view', exact: true }).click()
  const row = page.getByRole('row').filter({ has: page.getByText(ids[0], { exact: true }) })
  await expect(row.getByText(title, { exact: true })).toBeVisible()
  await row.getByRole('button', { name: `Inspect ${title}`, exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Media details', exact: true })
  await expect(drawer.getByRole('heading', { name: title, level: 3 })).toBeVisible()
  await expect(drawer.getByRole('link', { name: title, exact: true })).toHaveAttribute('href', `/admin/movies/${movieId}`)
  await drawer.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await page.getByRole('button', { name: 'Next page', exact: true }).click()
  await expect(page.getByRole('button', { name: `Inspect Video ${ids[3]}`, exact: true })).toBeVisible()
  await expect(page.getByText('Name unavailable', { exact: true })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/admin/media`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: episodeTitle, exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: '../.artifacts/media-library-names-mobile.png', fullPage: true })
  expect(previews).toBe(0); expect(errors).toEqual([])
  console.log('PASS deployed media names: legacy sources, catalog/episode names, original filenames, shared-title deduplication, list/detail views, unavailable title fallback and mobile layout. Metadata controlled; no video playback or writes.')
} finally { await browser.close() }
