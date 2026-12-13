import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultNavigationTimeout(90_000)
const errors = [], writes = []
page.on('pageerror', error => errors.push(error.message))
let signedIn = true, failRemove = true
const account = { id: 'library-viewer', email: 'library@example.test', emailVerified: true, role: 'VIEWER', profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Family' }] }
const titles = ['The Quiet Signal', 'After the Rain', 'The Last Light', 'City of Echoes', 'Night Passenger', 'North of Here']
const initial = titles.map((title, n) => ({ movieId: `film-${n}`, title, releaseYear: 2026 - n % 3, savedAt: new Date(Date.now() - n * 86400_000).toISOString() }))
let saved = [...initial]
const progressing = initial.slice(0, 3).map((movie, n) => ({ ...movie, positionSeconds: n === 2 ? 3590 : 600 + n * 300, durationSeconds: 3600, updatedAt: movie.savedAt }))
let history = [...progressing], continuing = progressing.slice(0, 2)
await page.route('**/api/v1/**', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname
  let data = { items: [], nextCursor: null }, status = 200
  if (path.endsWith('/auth/csrf')) data = { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/auth/refresh')) { status = signedIn ? 200 : 401; data = { accessToken: 'browser-test-access' } }
  else if (path.endsWith('/auth/me')) { status = signedIn ? 200 : 401; data = account }
  else if (path.endsWith('/genres')) data = { items: [], nextCursor: null }
  else {
    const family = path.includes('/p2/'), last = path.split('/').at(-1)
    if (req.method() === 'DELETE') {
      writes.push(path)
      if (path.includes('/my-list/')) {
        await new Promise(resolve => setTimeout(resolve, 350))
        if (failRemove) { failRemove = false; status = 503 }
        else { saved = saved.filter(item => item.movieId !== last); status = 204 }
      } else if (path.includes('/continue-watching/')) { continuing = continuing.filter(item => item.movieId !== last); status = 204 }
      else if (path.endsWith('/watch-history')) { history = []; continuing = []; status = 204 }
      else if (path.includes('/watch-history/')) { history = history.filter(item => item.movieId !== last); continuing = continuing.filter(item => item.movieId !== last); status = 204 }
    } else if (path.endsWith('/my-list')) data = { items: family ? [] : saved, nextCursor: null }
    else if (path.endsWith('/continue-watching')) data = { items: family ? [] : continuing, nextCursor: null }
    else if (path.endsWith('/watch-history')) data = { items: family ? [] : history, nextCursor: null }
  }
  await route.fulfill({ status, contentType: 'application/json', body: status === 204 ? undefined : JSON.stringify(data) })
})
try {
  await page.goto('http://localhost:5173/my-list')
  await expect(page.getByRole('heading', { name: 'My Watchlist', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: titles[0], exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: `Play ${titles[0]}`, exact: true })).toHaveAttribute('href', '/watch/film-0?profile=p1')
  await page.getByRole('button', { name: `Remove ${titles[0]}`, exact: true }).click()
  await expect(page.getByRole('heading', { name: titles[0], exact: true })).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('Could not remove')
  await expect(page.getByRole('heading', { name: titles[0], exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Dismiss Could not remove/ }).click()
  await page.getByRole('button', { name: `Remove ${titles[0]}`, exact: true }).click()
  await expect(page.getByRole('heading', { name: titles[0], exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /Dismiss The Quiet Signal removed/ }).click()
  await page.getByLabel('Sort by').selectOption('az')
  await expect(page.locator('article h2').first()).toHaveText('After the Rain')
  await page.getByLabel('Search your library').fill('echoes')
  await expect(page.locator('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
  await mkdir('.artifacts/library', { recursive: true })
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0) })
  await page.screenshot({ path: '.artifacts/library/watchlist-desktop.png', fullPage: true })
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Watchlist overflow at ${width}`)
    if (width === 390) {
      const links = await page.getByRole('navigation', { name: 'Personal library' }).getByRole('link').all()
      for (const link of links) {
        const box = await link.boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= width, 'All library tabs fit the mobile viewport')
      }
    }
  }
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0) })
  await page.screenshot({ path: '.artifacts/library/watchlist-mobile.png', fullPage: true })
  await page.getByLabel('Viewing profile').selectOption('p2')
  await expect(page.getByRole('heading', { name: 'Your watchlist is empty' })).toBeVisible()
  await page.getByLabel('Viewing profile').selectOption('p1')
  await page.getByRole('navigation', { name: 'Personal library' }).getByRole('link', { name: 'Continue Watching' }).click()
  await expect(page.getByText('50 min left')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: `${titles[0]} progress` })).toHaveAttribute('aria-valuenow', '600')
  await page.getByRole('button', { name: `Remove ${titles[0]}`, exact: true }).click()
  await expect(page.getByRole('heading', { name: titles[0], exact: true })).toHaveCount(0)
  assert.equal(history.length, 3, 'Continue dismissal preserves history')
  await page.getByRole('button', { name: /Dismiss Removed from Continue/ }).click()
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0) })
  await page.screenshot({ path: '.artifacts/library/continue-mobile.png', fullPage: true })
  await page.getByRole('navigation', { name: 'Personal library' }).getByRole('link', { name: 'Watch History' }).click()
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Yesterday', exact: true })).toBeVisible()
  await page.getByLabel('Viewing status').selectOption('finished')
  await expect(page.locator('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${titles[0]}`, exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Remove from watch history?' })).toBeVisible()
  assert.equal(history.length, 3)
  await page.keyboard.press('Escape')
  assert.equal(history.length, 3)
  await page.getByRole('button', { name: 'Clear history', exact: true }).click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(history.length, 3)
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0) })
  await page.screenshot({ path: '.artifacts/library/history-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.screenshot({ path: '.artifacts/library/history-desktop.png', fullPage: true })
  await page.getByRole('button', { name: 'Clear history', exact: true }).click()
  await page.getByRole('button', { name: 'Clear this profile’s history', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your watch history is empty', exact: true })).toBeVisible()
  assert.equal(history.length, 0)
  assert.equal(saved.length, 5, 'Clear history preserves watchlist')
  signedIn = false
  await page.goto('http://localhost:5173/watch-history', { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveURL(/\/login\?next=%2Fwatch-history$/)
  assert.equal(errors.length, 0, errors.join('\n'))
  assert(writes.every(path => path.startsWith('/api/v1/profiles/p1/')), 'Only explicitly selected profile is mutated')
  console.log('PASS: library navigation, real service request shapes, optimistic rollback, watchlist sort/search, profile isolation, progress, hide/history separation, confirmations, auth guard and responsive layouts. API data mocked in this browser test.')
} finally { await browser.close() }
