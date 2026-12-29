// Deployed frontend, controlled API responses; no real catalog writes or provider calls.
import { chromium, expect } from '@playwright/test'

const base = process.env.UI_BASE || 'http://127.0.0.1:8080'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Use an owned loopback web server')
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const seriesId = '11111111-1111-4111-8111-111111111111', seasonId = '22222222-2222-4222-8222-222222222222'
const episodeId = '33333333-3333-4333-8333-333333333333', jobId = '55555555-5555-4555-8555-555555555555'
const series = { id: seriesId, title: 'TMDB series acceptance', synopsis: 'Authored test metadata', contentType: 'SERIES', releaseYear: 2020, published: false, genres: [], createdAt: '2026-12-26T00:00:00Z', tmdbId: 77 }
const details = { tmdbId: 77, title: series.title, synopsis: series.synopsis, releaseYear: 2020, releaseDate: '2020-01-02', runtimeMinutes: null, genres: [], poster: null, backdrop: null, voteAverage: null }
const episode = { id: episodeId, seriesId, seasonId, seasonNumber: 1, number: 1, title: 'Pilot', synopsis: '', releaseYear: 2020, published: false, poster: null }
let completed = false, writes = 0
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1365, height: 950 } })
  page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(45000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname.replace('/api/v1', '')
    let body = { items: [], nextCursor: null }, status = 200
    if (path === '/auth/csrf') body = { token: 'fixture', headerName: 'X-CSRF-TOKEN' }
    else if (path === '/auth/refresh') body = { accessToken: 'ui-fixture', tokenType: 'Bearer', expiresIn: 600 }
    else if (path === '/auth/me') body = { id: '44444444-4444-4444-8444-444444444444', email: 'fixture@example.test', role: 'ADMIN', emailVerified: true, profiles: [] }
    else if (path === '/admin/tmdb/series') body = { items: [details], page: 1, totalPages: 1 }
    else if (path === '/admin/tmdb/series/77') body = { series: details, seasons: [{ tmdbId: 771, number: 1, title: 'First season', episodeCount: 1 }], specialsExcluded: true, importable: true, importedSeriesId: null }
    else if (path === '/admin/tmdb/series/77/import' && request.method() === 'POST') {
      expect(request.headers()['x-csrf-token']).toBe('fixture')
      expect(request.headers().authorization).toBe('Bearer ui-fixture')
      writes++; status = 202
      body = { jobId, tmdbId: 77, status: 'queued', seriesId: null, seasonCount: 0, episodeCount: 0 }
    } else if (path === `/admin/tmdb/series/imports/${jobId}`) body = { jobId, tmdbId: 77, status: completed ? 'succeeded' : 'processing', seriesId: completed ? seriesId : null, seasonCount: completed ? 1 : 0, episodeCount: completed ? 1 : 0 }
    else if (path === `/admin/movies/${seriesId}`) body = series
    else if (path === `/admin/movies/${seriesId}/seasons`) body = { seriesId, seasons: [{ id: seasonId, seriesId, number: 1, title: 'First season', episodes: [episode] }] }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto(`${base}/admin/tv`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('link', { name: 'Import from TMDB', exact: true }).click()
  await expect(page).toHaveURL(`${base}/admin/tv/import`)
  await page.getByLabel('Series title or TMDB ID').fill('Fixture')
  await page.getByRole('button', { name: 'Search TMDB', exact: true }).click()
  await page.getByRole('button', { name: `Preview ${series.title}`, exact: true }).click()
  await expect(page.getByText('Season 0 (specials) is excluded from this import.')).toBeVisible()
  await page.getByRole('button', { name: 'Import series as drafts', exact: true }).click()
  await expect(page).toHaveURL(`${base}/admin/tv/import?job=${jobId}`)
  await expect(page.getByText(/Importing seasons and episodes/)).toBeVisible()
  completed = true
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText(/Import complete: 1 seasons and 1 episodes/)).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('link', { name: 'Open series and upload episodes', exact: true })).toBeVisible()
  await page.screenshot({ path: '../.artifacts/tmdb-series-import-mobile.png', fullPage: true })
  await page.getByRole('link', { name: 'Open series and upload episodes', exact: true }).click()
  await expect(page.getByRole('link', { name: 'TMDB 77', exact: true })).toHaveAttribute('href', 'https://www.themoviedb.org/tv/77')
  await expect(page.getByRole('link', { name: 'Upload episode 1', exact: true })).toHaveAttribute('href', `/admin/uploads?movieId=${episodeId}&kind=FULL`)
  expect(writes).toBe(1); expect(errors).toEqual([])
  console.log('PASS deployed UI: TV workspace -> TMDB preview -> queued import -> reload progress -> series -> per-episode upload; mobile viewport. API controlled, not a real TMDB import.')
} finally { await browser.close() }
