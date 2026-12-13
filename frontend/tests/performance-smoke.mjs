import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'

// Real production application and read APIs; no mocked responses or payment writes.
const base = process.env.PERF_URL || 'http://localhost:8080'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(30_000)
  const errors = [], requests = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => requests.push(new URL(request.url()).pathname))
  await page.goto(base)
  await page.locator('main h1').waitFor()
  await page.waitForLoadState('networkidle')
  assert(!requests.some(path => /\/(?:AdminShell|WatchPage|hls)-/.test(path)), 'Unrelated admin/player engines stay deferred')
  const hero = page.locator('picture img').first()
  await expect(hero).toBeVisible()
  await expect.poll(() => hero.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true)
  assert.match(await hero.evaluate(image => image.currentSrc), /\.webp$/)
  const script = requests.find(path => /\/assets\/index-[^/]+\.js$/.test(path))
  assert(script, 'Production entry chunk requested')
  const asset = await fetch(base + script, { headers: { 'Accept-Encoding': 'gzip' } })
  assert.equal(asset.headers.get('content-encoding'), 'gzip')
  assert.match(asset.headers.get('cache-control'), /max-age=31536000.*immutable/)
  assert.match((await fetch(base)).headers.get('cache-control'), /no-cache/)
  assert.match((await fetch(base + '/api/v1/auth/csrf')).headers.get('cache-control'), /no-store/)
  const initialScripts = requests.filter(path => path.endsWith('.js')).length
  await page.getByRole('button', { name: 'Open search', exact: true }).click()
  const search = page.getByRole('combobox', { name: 'Search films', exact: true })
  await expect(search).toBeFocused()
  await page.waitForTimeout(350)
  const dialog = page.getByRole('dialog', { name: 'Find your next film' })
  const searchHeight = (await dialog.boundingBox()).height
  await search.fill('signal')
  await page.waitForTimeout(700)
  await page.waitForLoadState('networkidle')
  assert(Math.abs((await dialog.boundingBox()).height - searchHeight) < 1, 'Async suggestions retain the search surface height')
  await page.keyboard.press('Escape')
  await expect(search).not.toBeVisible()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Movies', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Movies', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile discovery has no horizontal overflow')
  await page.goto(base + '/login')
  await expect(page.getByLabel('Email address')).toBeVisible()
  const authBackground = await page.locator('[class*="_auth_"]').first().evaluate(node => getComputedStyle(node, '::before').backgroundImage)
  assert.match(authBackground, /home-observatory-[^/]+\.webp/)
  await page.goto(base + '/admin')
  await expect(page.getByRole('heading', { name: 'Admin access required' })).toBeVisible()
  assert(!requests.some(path => path.startsWith('/api/v1/admin/')), 'Anonymous admin entry issues no private reads')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', production: base, initialScripts, assertions: 'Deferred engines, decoded WebP, search autofocus/dismiss, lazy navigation, mobile overflow, auth artwork, role guard, gzip, immutable assets, HTML revalidation, private no-store, no page errors' }))
} finally { await browser.close() }
