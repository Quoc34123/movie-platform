import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const context = await browser.newContext({ reducedMotion: 'reduce' }), page = await context.newPage(), errors = []
page.on('pageerror', error => errors.push(error.message))
const base = process.env.MANAGEMENT_APP_URL || 'http://localhost:8080', ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
const genres = new Map([[ids[0], { id: ids[0], name: 'Drama', associatedContentCount: 2 }], [ids[1], { id: ids[1], name: 'Thriller', associatedContentCount: 0 }]])
const users = [{ id: ids[0], name: 'Alex Viewer', email: 'alex@example.test', role: 'VIEWER', emailVerified: false, createdAt: '2026-12-13T00:00:00Z' }, { id: ids[1], name: 'Blair Admin', email: 'blair@example.test', role: 'ADMIN', emailVerified: true, createdAt: '2026-12-12T00:00:00Z' }]
let role = 'ADMIN', creates = 0, renames = 0, removes = 0, adminReads = 0, conflict = false, lostCreate = false
await page.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method()
  let body = {}, status = 200
  if (path.endsWith('/csrf')) body = { token: 'fixture-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/refresh')) body = { accessToken: 'fixture-access' }
  else if (path.endsWith('/me')) body = { id: 'fixture-admin', email: 'admin@example.test', role, emailVerified: true, profiles: [] }
  else if (path.includes('/admin/')) {
    adminReads++
    if (path.endsWith('/movies')) body = { items: [], nextCursor: null }
    else if (path.endsWith('/users')) {
      const q = (url.searchParams.get('q') || '').toLowerCase()
      const filtered = users.filter(user => (!q || `${user.name} ${user.email}`.toLowerCase().includes(q)) && (!url.searchParams.get('role') || url.searchParams.get('role') === user.role) && (!url.searchParams.has('verified') || String(user.emailVerified) === url.searchParams.get('verified')))
      const offset = url.searchParams.has('before') ? 1 : 0
      body = { items: filtered.slice(offset, offset + 1), nextCursor: filtered.length > offset + 1 ? filtered[offset].id : null }
    } else if (path.includes('/users/')) {
      const user = users.find(user => path.endsWith(user.id)); body = { ...user, profiles: [{ id: ids[2], name: 'Primary profile' }], recentActivity: [{ event: 'ACCOUNT_CREATED', createdAt: user.createdAt }] }
    } else if (path.endsWith('/genres') && method === 'GET') {
      const all = [...genres.values()].sort((a, b) => a.name.localeCompare(b.name)), offset = url.searchParams.has('after') ? all.findIndex(genre => genre.id === url.searchParams.get('after')) + 1 : 0
      const limit = url.searchParams.get('limit') === '50' ? 50 : 1, items = all.slice(offset, offset + limit).map(({ id, name }) => ({ id, name }))
      body = { items, nextCursor: all.length > offset + limit ? items.at(-1).id : null }
    } else if (path.endsWith('/genres') && method === 'POST') {
      const input = request.postDataJSON(); assert.deepEqual(Object.keys(input), ['name']); creates++
      const id = creates === 1 ? ids[2] : '44444444-4444-4444-8444-444444444444'
      body = { id, name: input.name }; genres.set(id, { ...body, associatedContentCount: 0 }); status = lostCreate ? 503 : 201
      await new Promise(resolve => setTimeout(resolve, 250))
    } else if (path.endsWith('/usage')) { body = genres.get(path.split('/').at(-2)); if (!body) status = 404 }
    else if (path.includes('/genres/')) {
      const id = path.split('/').at(-1), genre = genres.get(id)
      if (!genre) status = 404
      else if (method === 'PUT') { const input = request.postDataJSON(); assert.deepEqual(Object.keys(input), ['name']); renames++; genre.name = input.name; body = { id, name: genre.name } }
      else if (method === 'DELETE') { removes++; status = genre.associatedContentCount || conflict ? 409 : 204; if (status === 204) genres.delete(id) }
    }
  }
  await route.fulfill({ status, contentType: 'application/json', body: status === 204 ? '' : JSON.stringify(body) })
})
try {
  await mkdir('../.artifacts/user-genre-management', { recursive: true })
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto(`${base}/admin/users`)
    await expect(page.getByText('alex@example.test', { exact: true })).toBeVisible()
    await page.screenshot({ path: `../.artifacts/user-genre-management/users-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByLabel('Role', { exact: true }).selectOption('ADMIN'); await expect(page.getByText('blair@example.test', { exact: true })).toBeVisible()
    await page.getByLabel('Verification status').selectOption('false'); await expect(page.getByText('No matching users')).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await page.getByLabel('Search users').fill('blair'); await expect(page.getByText('blair@example.test', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await page.getByRole('button', { name: 'Inspect alex@example.test' }).click()
    const drawer = page.getByRole('dialog', { name: 'User details' })
    await expect(drawer.getByText('Primary profile', { exact: true })).toBeVisible(); await expect(drawer.getByText('Account created', { exact: true })).toBeVisible()
    await expect(drawer.getByRole('button', { name: /change role|suspend|delete account/i })).toHaveCount(0)
    await page.keyboard.press('Escape'); await expect(drawer).not.toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click(); await expect(page.getByText('blair@example.test', { exact: true })).toBeVisible()
    await page.goto(`${base}/admin/genres`); await expect(page.getByText('Drama', { exact: true })).toBeVisible()
    await page.screenshot({ path: `../.artifacts/user-genre-management/genres-${width}.png`, fullPage: true })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByRole('button', { name: 'Delete Drama' }).click()
    const confirmation = page.getByRole('dialog', { name: 'Delete genre' })
    await expect(confirmation.getByText(/2 associated movies/)).toBeVisible(); await expect(confirmation.getByRole('button', { name: 'Delete genre', exact: true })).toBeDisabled()
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Next page' }).click(); await expect(page.getByText('Thriller', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Edit Thriller' }).click()
  await page.getByLabel('Genre name', { exact: true }).fill('Suspense'); await page.getByRole('button', { name: 'Save genre' }).click()
  await expect(page.getByText('Suspense', { exact: true })).toBeVisible(); assert.equal(renames, 1)
  conflict = true; await page.getByRole('button', { name: 'Delete Suspense' }).click()
  let dialog = page.getByRole('dialog', { name: 'Delete genre' })
  await dialog.getByRole('button', { name: 'Delete genre', exact: true }).click(); await expect(dialog.getByRole('alert')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click(); conflict = false
  await page.getByRole('button', { name: 'Delete Suspense' }).click(); dialog = page.getByRole('dialog', { name: 'Delete genre' })
  await dialog.getByRole('button', { name: 'Delete genre', exact: true }).click(); await expect(dialog).not.toBeVisible(); assert.equal(removes, 2)
  await page.getByRole('button', { name: 'First page' }).click(); await page.getByRole('button', { name: 'Create genre', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Create genre' }); await dialog.getByLabel('Genre name').fill('Comedy')
  await dialog.locator('form').evaluate(form => { form.requestSubmit(); form.requestSubmit() })
  await expect(dialog).not.toBeVisible(); await expect(page.getByText('Comedy', { exact: true })).toBeVisible(); assert.equal(creates, 1)
  lostCreate = true; await page.getByRole('button', { name: 'Create genre', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Create genre' }); await dialog.getByLabel('Genre name').fill('Animation'); await dialog.getByRole('button', { name: 'Save genre' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible(); await expect(dialog.getByRole('button', { name: 'Save genre' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Check genre list' }).click(); await expect(page.getByText('Animation', { exact: true })).toBeVisible(); assert.equal(creates, 2)
  role = 'VIEWER'; const previous = adminReads; await page.goto(`${base}/admin/users`)
  await expect(page.getByRole('heading', { name: 'Admin access required' })).toBeVisible(); assert.equal(adminReads, previous)
  assert.deepEqual(errors, [])
  console.log('PASS: user search/role/verification/cursor/details, genre CRUD/usage protection/raced conflict/duplicate and ambiguous writes; 1440/1024/390 responsive and viewer guard (intercepted fixtures).')
} finally { await browser.close() }
