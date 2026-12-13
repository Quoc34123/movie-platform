import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const context = await browser.newContext({ reducedMotion: 'reduce' })
const page = await context.newPage()
const base = process.env.CONTENT_APP_URL || 'http://localhost:8080'
const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
const genre = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Drama' }
let role = 'ADMIN', writes = 0, created = 0, failCreate = false, failDelete = false, lastPut, adminReads = 0, mediaAsset
const films = new Map(ids.map((id, i) => [id, { id, title: ['Alpha Film', 'Bravo Film', 'Charlie Film'][i], synopsis: 'Fixture synopsis', releaseYear: 2026 - i, published: false, genres: [genre], createdAt: `2026-12-${13 - i}T00:00:00Z` }]))
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.route('https://storage.example.test/**', async route => { if (route.request().method() !== 'OPTIONS') await new Promise(resolve => setTimeout(resolve, 1200)); await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'PUT, OPTIONS', 'access-control-allow-headers': 'content-type,if-none-match' }, body: '' }) })
await page.route('**/api/v1/**', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method()
  let status = 200, body = {}
  if (path.endsWith('/csrf')) body = { token: 'fixture-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) body = { accessToken: 'fixture-access' }
  else if (path.endsWith('/me')) body = { id: 'fixture-admin', email: 'admin@example.test', role, emailVerified: true, profiles: [] }
  else if (path.includes('/admin/')) {
    adminReads++
    if (path.endsWith('/genres')) body = { items: [genre], nextCursor: null }
    else if (path.endsWith('/media/uploads')) {
      const input = req.postDataJSON()
      mediaAsset = { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', movieId: input.movieId, state: 'pending_upload', bytes: input.bytes, contentType: 'video/mp4', kind: input.kind || 'FULL', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-12-13T00:00:00Z' }
      body = { asset: mediaAsset, uploadUrl: 'https://storage.example.test/source', headers: { 'content-type': 'video/mp4', 'if-none-match': '*' } }
    } else if (path.endsWith('/complete')) body = { ...mediaAsset, state: 'uploaded' }
    else if (path.endsWith('/movies') && method === 'GET') {
      const all = [...films.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), before = url.searchParams.get('before')
      const offset = before ? all.findIndex(film => film.id === before) + 1 : 0
      const items = all.slice(offset, offset + 2)
      body = { items, nextCursor: offset + 2 < all.length ? items.at(-1).id : null }
    } else if (path.endsWith('/movies') && method === 'POST') {
      const input = req.postDataJSON(); writes++; created++
      assert.deepEqual(Object.keys(input).sort(), ['genreIds', 'published', 'releaseYear', 'synopsis', 'title'])
      const id = `${String(created + 4).repeat(8)}-4444-4444-8444-444444444444`
      body = { ...input, genres: input.genreIds.map(() => genre), id, createdAt: '2026-12-14T00:00:00Z' }
      delete body.genreIds; films.set(id, body)
      await new Promise(resolve => setTimeout(resolve, 250))
      status = failCreate ? 503 : 201
    } else {
      const id = path.split('/').at(-1), film = films.get(id)
      if (!film) status = 404
      else if (method === 'PUT') {
        lastPut = req.postDataJSON(); writes++
        assert.deepEqual(Object.keys(lastPut).sort(), ['genreIds', 'published', 'releaseYear', 'synopsis', 'title'])
        body = { ...film, ...lastPut, genres: lastPut.genreIds.map(() => genre) }; delete body.genreIds; films.set(id, body)
      } else if (method === 'DELETE') { writes++; status = failDelete ? 409 : 204; if (!failDelete) films.delete(id) }
      else body = film
    }
  }
  await route.fulfill({ status, contentType: 'application/json', body: status === 204 ? '' : JSON.stringify(body) })
})
async function action(title, name) {
  await page.getByRole('button', { name: `Actions for ${title}`, exact: true }).click()
  await page.getByRole('dialog', { name: `Actions for ${title}`, exact: true }).getByRole('button', { name, exact: true }).click()
}
try {
  await mkdir('../.artifacts/content', { recursive: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`${base}/admin/movies`)
  await expect(page.getByRole('link', { name: 'Alpha Film', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByRole('link', { name: 'Charlie Film', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Newest page' }).click()
  await page.getByRole('button', { name: 'Search administration' }).click()
  await page.getByRole('searchbox', { name: 'Admin search' }).fill('Charlie')
  await page.getByRole('dialog').getByRole('link', { name: /Charlie Film/ }).click()
  await expect(page.getByRole('heading', { name: 'Charlie Film', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to movies', exact: true }).click()
  await page.getByRole('link', { name: 'Create movie', exact: true }).click()
  await page.getByLabel('Title', { exact: true }).fill('Created fixture')
  await page.getByLabel('Synopsis', { exact: true }).fill('Browser fixture only.')
  await page.getByLabel('Release year', { exact: true }).fill('2026')
  await page.getByRole('tab', { name: 'Genres', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Drama', exact: true }).check()
  await page.getByRole('tab', { name: 'Details', exact: true }).click()
  await page.screenshot({ path: '../.artifacts/content/create-desktop.png', fullPage: true })
  await page.getByRole('button', { name: 'Create movie', exact: true }).evaluate(button => { button.form.requestSubmit(); button.form.requestSubmit() })
  await expect(page.getByRole('heading', { name: 'Created fixture', exact: true })).toBeVisible()
  assert.equal(created, 1)
  const createdId = new URL(page.url()).pathname.split('/').at(-1)
  await page.getByRole('link', { name: 'Edit movie', exact: true }).click()
  await page.getByLabel('Title', { exact: true }).fill('Unsaved fixture')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Unsaved fixture')
  await page.getByLabel('Title', { exact: true }).fill('Edited fixture')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Edited fixture', exact: true })).toBeVisible()
  films.set(createdId, { ...films.get(createdId), synopsis: 'Fresh server synopsis' })
  await action('Edited fixture', 'Publish')
  await page.getByRole('button', { name: 'Publish movie', exact: true }).click()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  assert.equal(lastPut.synopsis, 'Fresh server synopsis')
  await action('Edited fixture', 'Unpublish')
  await page.getByRole('button', { name: 'Unpublish movie', exact: true }).click()
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Edit movie', exact: true }).click()
  await page.getByLabel('Title', { exact: true }).fill('Stale local edit')
  films.set(createdId, { ...films.get(createdId), synopsis: 'Concurrent change' })
  const priorWrites = writes
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('changed after you opened')
  assert.equal(writes, priorWrites)
  await page.getByRole('button', { name: 'Reload latest record' }).click()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.getByLabel('Synopsis', { exact: true })).toHaveValue('Concurrent change')
  await page.getByRole('tab', { name: 'Media', exact: true }).click()
  await page.getByRole('link', { name: 'Upload trailer', exact: true }).click()
  await expect(page.getByLabel('Movie ID', { exact: true })).toHaveValue(createdId)
  await expect(page.getByLabel('Source type')).toHaveValue('TRAILER')
  await page.getByLabel('MP4 source').setInputFiles({ name: 'fixture.mp4', mimeType: 'video/mp4', buffer: Buffer.from('movie') })
  await page.getByRole('button', { name: 'Upload source', exact: true }).click()
  await expect(page.getByRole('progressbar', { name: 'Source upload in progress' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Waiting for processing' })).toBeVisible()
  await page.goto(`${base}/admin/movies/${createdId}`)
  failDelete = true
  await action('Edited fixture', 'Delete')
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('conflicts')
  failDelete = false
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page).toHaveURL(/\/admin\/movies$/)
  assert.equal(films.has(createdId), false)
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(`${base}/admin/movies/new`)
    await page.getByLabel('Title', { exact: true }).fill('Responsive fixture')
    await page.screenshot({ path: `../.artifacts/content/editor-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('button', { name: 'Discard changes' }).click()
    await action('Alpha Film', 'Publish')
    await expect(page.getByRole('button', { name: 'Publish movie' })).toBeInViewport()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  }
  failCreate = true
  await page.goto(`${base}/admin/movies/new`)
  await page.getByLabel('Title', { exact: true }).fill('Ambiguous fixture')
  await page.getByRole('button', { name: 'Create movie', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Creation could not be confirmed')
  await expect(page.getByRole('button', { name: 'Create movie', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Check newest catalog' }).click()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.getByRole('link', { name: 'Ambiguous fixture', exact: true })).toBeVisible()
  role = 'VIEWER'; adminReads = 0
  await page.goto(`${base}/admin/movies/new`)
  await expect(page.getByRole('heading', { name: 'Admin access required' })).toBeVisible()
  assert.equal(adminReads, 0)
  assert.deepEqual(errors, [])
  console.log('PASS: CMS create/edit/view/publish/unpublish/delete, cursor pages, exact contract fields, duplicate/ambiguous/stale protection, unsaved edits, upload prefill/progress, authorization and 1440/1024/390px layouts. Fixture APIs only.')
} finally { await browser.close() }
