import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []; const searches = []
page.on('pageerror', error => errors.push(error.message))
const movie = { id: 'search-film', title: 'The Quiet Signal', synopsis: 'A signal from an abandoned observatory.', releaseYear: 2026, genres: [{ id: 'g', name: 'Science Fiction' }], createdAt: '' }
const second = { ...movie, id: 'search-second', title: 'Another Signal', releaseYear: 2024 }
let failNext = false
await page.route('**/api/v1/**', async route => {
  const url = new URL(route.request().url()); let data = { items: [], nextCursor: null }; let status = 200
  if (url.pathname.includes('/auth/')) status = 401
  else if (url.pathname.endsWith('/search')) {
    searches.push(url.search)
    if (failNext) { failNext = false; status = 503 }
    else if (url.searchParams.get('q') === 'nothing') data = { items: [], nextCursor: null }
    else data = url.searchParams.has('before') ? { items: [movie, second], nextCursor: null } : { items: [movie], nextCursor: 'next' }
  } else if (url.pathname.endsWith('/genres')) data = { items: movie.genres, nextCursor: null }
  else if (url.pathname.endsWith('/movies')) data = { items: [movie], nextCursor: null }
  else if (url.pathname.includes('/movies/')) data = movie
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
})
try {
  await page.goto('http://localhost:5173/search')
  await page.getByRole('button', { name: 'Open search', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Find your next film' })
  let input = dialog.getByRole('combobox', { name: 'Search films' })
  await expect(input).toBeFocused()
  await input.fill('s'); await page.waitForTimeout(400); assert.equal(searches.length, 0)
  await input.fill('si'); await input.fill('sig'); await input.fill('signal')
  await expect(dialog.getByRole('option', { name: /The Quiet Signal/ })).toBeVisible()
  assert.equal(searches.length, 1)
  await input.press('ArrowDown')
  await expect(input).toHaveAttribute('aria-activedescendant', /option-0$/)
  await input.press('Enter')
  await page.waitForURL('**/movies/search-film')
  await page.getByRole('link', { name: 'Watch Trailer' }).waitFor()
  await page.getByRole('button', { name: 'Open search', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Find your next film' })
  await expect(dialog.getByRole('option', { name: /signal/i })).toBeVisible()
  await dialog.getByRole('button', { name: 'Clear search history' }).click()
  await expect(dialog.getByText('Your searches will appear here.', { exact: false })).toBeVisible()
  input = dialog.getByRole('combobox', { name: 'Search films' })
  await input.fill('signal')
  await dialog.getByRole('button', { name: 'Search collection' }).click()
  await page.waitForURL('**/search?q=signal')
  const grid = page.getByLabel('Catalog results', { exact: true })
  await expect(grid.locator('article')).toHaveCount(1)
  await expect(grid.locator('h3 mark')).toHaveText('Signal')
  assert.equal(searches.length, 1, 'The results page reuses the completed autocomplete query')
  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(grid.locator('article')).toHaveCount(2)
  await page.getByLabel('Release year', { exact: true }).selectOption('2024')
  await expect(grid.locator('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
  await expect(grid.locator('article')).toHaveCount(2)
  await page.getByLabel('Sort by').selectOption('az')
  await expect(grid.locator('h3').first()).toHaveText('Another Signal')
  await expect(page.getByRole('tab', { name: 'People (unavailable)' })).toBeDisabled()
  await page.getByRole('tab', { name: 'All', exact: true }).press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Movies', exact: true })).toHaveAttribute('aria-selected', 'true')
  await mkdir('.artifacts/search', { recursive: true })
  await page.screenshot({ path: '.artifacts/search/results-desktop.png', fullPage: true })
  await page.getByRole('button', { name: 'Open search', exact: true }).click()
  await page.getByRole('dialog').getByRole('combobox').fill('signal')
  await expect(page.getByRole('dialog').getByRole('option', { name: /The Quiet Signal/ })).toBeVisible()
  await page.screenshot({ path: '.artifacts/search/overlay-desktop.png' })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open search', exact: true })).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('combobox')).toBeFocused()
  await page.screenshot({ path: '.artifacts/search/overlay-mobile.png' })
  assert.equal(await page.getByRole('dialog').evaluate(node => node.scrollWidth > node.clientWidth), false)
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.goto('http://localhost:5173/search?q=nothing')
  await page.getByRole('heading', { name: 'No films found' }).waitFor()
  failNext = true
  await page.goto('http://localhost:5173/search?q=retry-signal')
  await page.getByRole('heading', { name: 'Could not load search results' }).waitFor()
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(grid.locator('article')).toHaveCount(1)
  assert.deepEqual(errors, [])
  console.log('Search browser checks passed: debounce, autocomplete keyboard selection, history/clear, query route, filters/sort/tabs, pagination, highlights, errors/retry, Escape/focus and mobile.')
} finally { await browser.close() }
