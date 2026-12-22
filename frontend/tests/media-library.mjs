import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const context = await browser.newContext({ reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] })
const page = await context.newPage(), errors = []
page.on('pageerror', error => errors.push(error.message))
const base = process.env.MEDIA_LIBRARY_APP_URL || 'http://localhost:8080', movieId = '11111111-1111-4111-8111-111111111111'
const ids = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
const assets = ids.map((id, index) => ({ id, movieId, fileName: ['Feature.mp4', 'Trailer.mp4'][index], kind: index ? 'TRAILER' : 'FULL', state: index ? 'failed' : 'ready', bytes: 1024, contentType: 'video/mp4', createdAt: '2026-12-13T00:00:00Z', uploadedAt: '2026-12-13T00:01:00Z', expiresAt: '2099-01-01T00:00:00Z' }))
let role = 'ADMIN', reads = 0, previews = 0, writes = 0, completes = 0, failComplete = false, transferDelay = 0, uploaded, queries = []
await page.route('https://storage.example.test/**', async route => {
  if (route.request().method() !== 'OPTIONS' && transferDelay) await new Promise(resolve => setTimeout(resolve, transferDelay))
  await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'PUT, OPTIONS', 'access-control-allow-headers': 'content-type,if-none-match' }, body: '' }).catch(() => {})
})
await page.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname
  let status = 200, body = {}
  if (path.endsWith('/csrf')) body = { token: 'fixture-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) body = { accessToken: 'fixture-access' }
  else if (path.endsWith('/me')) body = { id: 'fixture-admin', email: 'admin@example.test', role, emailVerified: true, profiles: [] }
  else if (path.includes('/admin/')) {
    reads++
    if (path.endsWith('/genres')) body = { items: [], nextCursor: null }
    else if (path.endsWith('/movies')) body = { items: [{ id: movieId, title: 'Fixture film', synopsis: '', genres: [], published: true, createdAt: '2026-12-13T00:00:00Z' }], nextCursor: null }
    else if (path.endsWith('/media/assets')) {
      queries.push(Object.fromEntries(url.searchParams))
      const filtered = assets.filter(asset => (!url.searchParams.get('q') || asset.fileName.toLowerCase().includes(url.searchParams.get('q').toLowerCase())) && (!url.searchParams.get('state') || asset.state === url.searchParams.get('state')) && (!url.searchParams.get('kind') || asset.kind === url.searchParams.get('kind')) && (!url.searchParams.get('movieId') || asset.movieId === url.searchParams.get('movieId')))
      const offset = url.searchParams.has('before') ? 1 : 0
      body = { items: filtered.slice(offset, offset + 1), nextCursor: filtered.length > offset + 1 ? filtered[offset].id : null }
    } else if (path.endsWith('/uploads')) {
      const input = request.postDataJSON(); writes++
      assert.deepEqual(Object.keys(input).sort(), ['bytes', 'contentType', 'fileName', 'movieId'])
      uploaded = { ...assets[0], id: '44444444-4444-4444-8444-444444444444', state: 'pending_upload', fileName: input.fileName, bytes: input.bytes }
      body = { asset: uploaded, uploadUrl: 'https://storage.example.test/source', headers: { 'content-type': 'video/mp4', 'if-none-match': '*' } }
    } else if (path.endsWith('/complete')) { completes++; status = failComplete ? 503 : 200; body = { ...uploaded, state: 'uploaded' } }
    else if (path.endsWith('/preview')) { previews++; status = 503 }
    else body = assets.find(asset => path.endsWith(asset.id)) || uploaded
  }
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
})
async function uploadForm() {
  await page.getByRole('button', { name: 'Upload media', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Upload media', exact: true })
  await dialog.getByLabel('Movie UUID', { exact: true }).fill(movieId)
  await dialog.getByLabel('Choose video file').setInputFiles({ name: 'Source.mp4', mimeType: 'video/mp4', buffer: Buffer.from('video') })
  return dialog
}
try {
  await mkdir('../.artifacts/media-library', { recursive: true })
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto(`${base}/admin/media`)
    await expect(page.getByRole('heading', { name: 'Feature.mp4', exact: true })).toBeVisible()
    assert.equal(previews, 0)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: `../.artifacts/media-library/grid-${width}.png`, fullPage: true })
    await page.getByRole('button', { name: 'List view' }).click(); await expect(page.getByRole('table')).toBeVisible()
    await page.getByRole('button', { name: 'Next page', exact: true }).click(); await expect(page.getByText('Trailer.mp4', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Inspect Trailer.mp4' }).click()
    const drawer = page.getByRole('dialog', { name: 'Media details' }); await expect(drawer.getByText('failed', { exact: true })).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'Preview video' })).toHaveCount(0)
    await drawer.getByRole('button', { name: 'Close dialog' }).click()
    await page.getByRole('button', { name: 'Newest page' }).click()
    await page.getByLabel('Search media', { exact: true }).fill('Missing'); await expect(page.getByText('No matching media')).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click(); await expect(page.getByText('Feature.mp4', { exact: true })).toBeVisible()
  }
  await page.getByLabel('Filter by movie UUID').fill(movieId); await page.getByRole('button', { name: 'Apply movie filter' }).click()
  await expect.poll(() => queries.at(-1)?.movieId).toBe(movieId)
  await page.getByRole('button', { name: 'Inspect Feature.mp4' }).click()
  const drawer = page.getByRole('dialog', { name: 'Media details' })
  await drawer.getByRole('button', { name: 'Copy asset reference' }).click()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), ids[0])
  await drawer.getByRole('button', { name: 'Preview video' }).click(); await expect(drawer.getByText(/Action could not be completed/)).toBeVisible()
  await drawer.getByRole('button', { name: 'Close dialog' }).click()
  failComplete = true
  let dialog = await uploadForm(); await dialog.getByRole('button', { name: 'Upload source' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible(); assert.equal(writes, 1)
  failComplete = false
  await dialog.getByRole('button', { name: 'Check and confirm upload' }).click(); await expect(dialog.getByText('Queued', { exact: true })).toBeVisible()
  assert.equal(writes, 1); assert.equal(completes, 2)
  await dialog.getByRole('button', { name: 'Return to library' }).click()
  transferDelay = 2500
  dialog = await uploadForm(); await dialog.getByRole('button', { name: 'Upload source' }).click()
  await expect(dialog.getByRole('progressbar')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel transfer' }).click(); await expect(dialog.getByRole('alert')).toBeVisible(); assert.equal(completes, 2)
  await dialog.getByRole('button', { name: 'Return to library' }).click()
  role = 'VIEWER'; const previous = reads; await page.goto(`${base}/admin/media`)
  await expect(page.getByRole('heading', { name: 'Admin access required' })).toBeVisible(); assert.equal(reads, previous)
  assert.deepEqual(errors, [])
  console.log('PASS: media grid/list, cursor/search/movie filter, drawer/copy/private preview failure, confirmation retry, transfer cancellation, responsive layouts and viewer protection (intercepted API/storage fixtures).')
} finally { await browser.close() }
