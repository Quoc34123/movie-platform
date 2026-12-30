// Browser acceptance against the deployed frontend with controlled API responses.
// Creates no real catalog records, media sources, or authentication sessions.
import { chromium, expect } from '@playwright/test'

const base = process.env.UI_BASE || 'http://127.0.0.1:8080'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Use an owned loopback web server')
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const seriesId = '11111111-1111-4111-8111-111111111111'
const seasonId = '22222222-2222-4222-8222-222222222222'
const episodeId = '33333333-3333-4333-8333-333333333333'
const series = { id: seriesId, title: 'Series UI acceptance', synopsis: '', contentType: 'SERIES', releaseYear: null, published: false, genres: [], createdAt: '2026-12-25T00:00:00Z' }
const account = { id: '44444444-4444-4444-8444-444444444444', email: 'fixture@example.test', role: 'ADMIN', emailVerified: false, profiles: [] }
let created = false
const seasons = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(20000)
  page.setDefaultNavigationTimeout(45000)
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    let body = { items: [], nextCursor: null }
    if (path === '/auth/csrf') body = { token: 'fixture', headerName: 'X-CSRF-TOKEN' }
    else if (path === '/auth/refresh') body = { accessToken: 'ui-fixture', tokenType: 'Bearer', expiresIn: 600 }
    else if (path === '/auth/me') body = account
    else if (path === '/admin/movies' && request.method() === 'POST') {
      expect(request.postDataJSON().contentType).toBe('SERIES')
      created = true
      body = series
    } else if (path === '/admin/movies') body = { items: created ? [series] : [], nextCursor: null }
    else if (path === `/admin/movies/${seriesId}`) body = series
    else if (path === `/admin/movies/${seriesId}/seasons` && request.method() === 'POST') {
      const season = { id: seasonId, seriesId, ...request.postDataJSON(), episodes: [] }
      seasons.push(season)
      body = season
    } else if (path === `/admin/movies/${seriesId}/seasons`) body = { seriesId, seasons }
    else if (path === `/admin/seasons/${seasonId}/episodes` && request.method() === 'POST') {
      const episode = { id: episodeId, seriesId, seasonId, seasonNumber: 1, ...request.postDataJSON() }
      seasons[0].episodes.push(episode)
      body = episode
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto(`${base}/admin/tv`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'TV Series', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Seasons and Episodes', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Seasons and Episodes', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'TV Series', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'TV Series', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Create series', exact: true }).click()
  await expect(page.getByLabel('Content type')).toHaveValue('SERIES')
  await page.getByLabel('Title', { exact: true }).fill(series.title)
  await page.getByRole('button', { name: 'Create series', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Seasons and episodes' })).toBeVisible()
  await page.getByLabel('Season title', { exact: true }).fill('First season')
  await page.getByRole('button', { name: 'Create season', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Season 1: First season' })).toBeVisible()
  await page.getByLabel('Episode title', { exact: true }).fill('Pilot')
  await page.getByRole('button', { name: 'Create episode', exact: true }).click()
  const upload = page.getByRole('link', { name: 'Upload episode 1', exact: true })
  await expect(upload).toBeVisible()
  await expect(upload).toHaveAttribute('href', `/admin/uploads?movieId=${episodeId}&kind=FULL`)
  await page.screenshot({ path: '../.artifacts/series-admin-ui.png', fullPage: true })
  await upload.click()
  await expect(page).toHaveURL(`${base}/admin/uploads?movieId=${episodeId}&kind=FULL`)
  await expect(page.getByLabel('Movie ID', { exact: true })).toHaveValue(episodeId)
  await expect(page.getByRole('combobox', { name: 'Source type', exact: true })).toHaveValue('FULL')
  console.log('PASS deployed frontend: Create series -> season -> episode -> visible per-episode upload. API responses controlled; no real writes.')
} finally { await browser.close() }
