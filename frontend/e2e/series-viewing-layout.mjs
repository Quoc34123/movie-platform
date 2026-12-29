// Controlled metadata only. Does not create playback, upload or modify catalog records.
import { chromium, expect } from '@playwright/test'
const base = process.env.UI_BASE || 'http://127.0.0.1:8080'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Use an owned loopback frontend')
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const parent = '11111111-1111-4111-8111-111111111111', episodeId = '22222222-2222-4222-8222-222222222222'
const profile = { id: '33333333-3333-4333-8333-333333333333', name: 'Main' }
const movie = { id: parent, title: 'The Series', synopsis: 'A series for viewing layout checks.', contentType: 'SERIES', published: true, releaseYear: 2026, genres: [], createdAt: '2026-12-29T00:00:00Z' }
const episode = { id: episodeId, seriesId: parent, seasonId: 'season', seasonNumber: 2, number: 3, title: 'Return', synopsis: '', releaseYear: 2026, published: true, poster: null }
const errors = []
let playbackRequests = 0
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(30000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    let body = { items: [], nextCursor: null }, status = 200
    if (path === '/auth/csrf') body = { token: 'fixture', headerName: 'X-CSRF-TOKEN' }
    else if (path === '/auth/refresh') body = { accessToken: 'fixture', tokenType: 'Bearer', expiresIn: 600 }
    else if (path === '/auth/me') body = { id: 'admin', email: 'fixture@example.test', role: 'ADMIN', emailVerified: true, profiles: [profile] }
    else if (path === '/billing/subscription') body = { premium: true, status: 'active' }
    else if (path === `/movies/${parent}` || path === `/admin/movies/${parent}`) body = movie
    else if (path === `/movies/${episodeId}`) body = { ...movie, id: episodeId, contentType: 'EPISODE', title: episode.title }
    else if (path === `/movies/${parent}/seasons` || path === `/admin/movies/${parent}/seasons`) body = { seriesId: parent, seasons: [{ id: 'season', seriesId: parent, number: 2, title: 'Second', episodes: [episode] }] }
    else if (path === `/movies/${episodeId}/episode-context`) body = { episode, series: { id: parent, title: movie.title, poster: null, backdrop: null }, previous: null, next: null }
    else if (path.includes(`/series/${parent}/resume`)) body = { seriesId: parent, episodeId, positionSeconds: 0, progress: [] }
    else if (path.includes('/playback')) { playbackRequests++; status = 503 }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto(`${base}/movies/${parent}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: movie.title, exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Episodes', exact: true })).toHaveCount(0)
  await page.goto(`${base}/watch/${episodeId}?profile=${profile.id}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('region', { name: 'Episodes', exact: true })).toBeVisible()
  await expect(page.getByLabel('Season', { exact: true })).toHaveValue('season')
  await expect(page.getByRole('link', { name: 'Episode 3: Return', exact: true })).toHaveAttribute('aria-current', 'true')
  const room = page.getByRole('region', { name: 'Video screening room', exact: true })
  const desktop = await room.boundingBox()
  expect(desktop.width).toBeLessThanOrEqual(1040)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('link', { name: 'Episode 3: Return', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.goto(`${base}/admin/movies/${parent}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('region', { name: 'Video source', exact: true })).toBeVisible()
  await expect(page.getByText('No source', { exact: true })).toHaveCount(2)
  expect(playbackRequests).toBe(0)
  expect(errors).toEqual([])
  console.log('PASS: compact desktop/mobile viewing page, episode picker only on watch, active season/episode/profile, admin source status; controlled metadata, no playback or writes.')
} finally { await browser.close() }
