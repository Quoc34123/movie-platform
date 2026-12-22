import { chromium, expect as baseExpect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Live local application + configured TMDB provider. Imports only Sintel as a draft.
// Supply existing Admin credentials through the process environment, never this file.
const base = process.env.TMDB_APP_URL || 'http://localhost:8080'
const expect = baseExpect.configure({ timeout: 60_000 })
if (!process.env.TMDB_ADMIN_EMAIL || !process.env.TMDB_ADMIN_PASSWORD) throw new Error('Supply existing Admin credentials in the process environment')
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(60_000)
  const errors = [], upstreamBrowserCalls = []
  let privateAuthorization, csrf
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.hostname === 'api.themoviedb.org') upstreamBrowserCalls.push(url.pathname)
    if (url.origin === base && url.pathname.startsWith('/api/v1/admin/')) {
      privateAuthorization = request.headers().authorization || privateAuthorization
      csrf = request.headers()['x-csrf-token'] || csrf
    }
  })
  await page.goto(base + '/login?next=%2Fadmin%2Fmovies%2Fimport')
  await page.getByLabel('Email address').fill(process.env.TMDB_ADMIN_EMAIL)
  await page.getByLabel('Password', { exact: true }).fill(process.env.TMDB_ADMIN_PASSWORD)
  const loginResponse = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/auth/login')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  assert.equal((await loginResponse).status(), 200, 'Existing Admin can sign in')
  await expect(page.getByRole('heading', { name: 'Import from TMDB' })).toBeVisible()
  await page.getByLabel('Movie title or TMDB ID').fill('Sintel')
  const searchResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/admin/tmdb/movies')
  await page.getByRole('button', { name: 'Search TMDB' }).click()
  assert.equal((await searchResponse).status(), 200)
  const previewResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/admin/tmdb/movies/45745')
  await page.getByRole('listitem').filter({ hasText: 'TMDB 45745' }).getByRole('button', { name: 'Preview Sintel', exact: true }).click()
  const preview = await (await previewResponse).json()
  assert.equal(preview.movie.tmdbId, 45745)
  const drawer = page.getByRole('dialog', { name: 'Sintel', exact: true })
  await expect(drawer.getByText('14 minutes', { exact: true })).toBeVisible()
  await mkdir('../.artifacts/tmdb', { recursive: true })
  await page.screenshot({ path: '../.artifacts/tmdb/preview-desktop.png' })
  let movieId = preview.importedMovieId, created = false, duplicateStatus = null
  if (!movieId) {
    const importedResponse = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/admin/tmdb/movies/45745/import')
    await drawer.getByRole('button', { name: 'Import as draft' }).click()
    const response = await importedResponse
    assert.equal(response.status(), 201)
    const movie = await response.json()
    assert.equal(movie.published, false)
    assert.equal(movie.tmdbId, 45745)
    assert.equal(movie.runtimeMinutes, 14)
    assert(movie.poster?.startsWith('https://image.tmdb.org/'))
    movieId = movie.id; created = true
    await page.waitForURL(`**/admin/movies/${movieId}/edit`)
    duplicateStatus = (await page.request.post(base + '/api/v1/admin/tmdb/movies/45745/import', {
      headers: { Authorization: privateAuthorization, 'X-CSRF-TOKEN': csrf },
    })).status()
    assert.equal(duplicateStatus, 409)
  } else await expect(drawer.getByRole('button', { name: 'Already imported' })).toBeDisabled()
  assert.equal((await page.request.get(base + '/api/v1/movies/' + movieId)).status(), 404, 'Imported draft stays private')
  await page.goto(base + '/admin/movies/' + movieId)
  await expect(page.getByRole('heading', { name: 'Sintel', exact: true })).toBeVisible()
  await expect(page.getByText('14 minutes', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile detail has no horizontal overflow')
  await page.screenshot({ path: '../.artifacts/tmdb/draft-mobile.png', fullPage: true })
  assert.deepEqual(upstreamBrowserCalls, [], 'TMDB API is only called by the backend')
  assert.deepEqual(errors, [])
  const result = { result: 'PASS', mode: 'live application and provider', tmdbId: 45745, movieId, created, duplicateStatus, draftPublicStatus: 404, browserProviderApiRequests: 0 }
  await writeFile('../.artifacts/tmdb/browser-result.json', JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result))
} catch (error) {
  // Playwright's unhandled-error object can contain an accessibility snapshot
  // including password values. Print a redacted message rather than that object.
  let message = error instanceof Error ? error.message : 'Browser acceptance failed'
  for (const value of [process.env.TMDB_ADMIN_PASSWORD, process.env.TMDB_ADMIN_EMAIL]) if (value) message = message.replaceAll(value, '[redacted]')
  console.error(message)
  process.exitCode = 1
} finally { await browser.close() }
