import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []; const previewWrites = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    if (!new URL(request.url()).pathname.includes('/auth/')) previewWrites.push(request.url())
    return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ detail: 'Unauthorized' }) })
  })
  await page.goto('http://localhost:5173/?preview=cinema')
  await page.getByRole('heading', { level: 1, name: 'The Quiet Signal' }).waitFor()
  for (const title of ['Continue Watching', 'Trending Now', 'Popular Movies', 'Latest Releases', 'Popular TV Series', 'Recommended For You', 'Browse by Genre', 'Upcoming Movies', 'Featured Collections']) await page.getByRole('heading', { level: 2, name: title, exact: true }).waitFor()
  await page.getByRole('button', { name: 'Next featured film' }).click()
  await page.getByRole('heading', { level: 1, name: 'After the Rain' }).waitFor()
  await page.getByRole('button', { name: 'Feature The Quiet Signal', exact: true }).click()
  const hero = page.getByRole('region', { name: 'Featured films' })
  await hero.getByRole('button', { name: 'Add The Quiet Signal to My List' }).click()
  await page.getByText('Saved in this preview only', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Dismiss Saved in this preview only' }).click()
  await hero.getByRole('button', { name: /Watch Trailer/ }).click()
  await page.getByRole('dialog', { name: 'The Quiet Signal' }).waitFor()
  await page.keyboard.press('Escape')
  const track = page.getByLabel('Trending Now films', { exact: true })
  await page.getByRole('button', { name: 'Scroll Trending Now right' }).click()
  await page.waitForFunction(() => document.querySelector('[aria-label="Trending Now films"]').scrollLeft > 50)
  await track.locator('article').nth(4).hover()
  await page.getByRole('button', { name: 'Scroll Trending Now left' }).click()
  for (const heading of await page.locator('main section h2').all()) await heading.scrollIntoViewIfNeeded()
  await page.evaluate(() => scrollTo(0, 0))
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.waitForTimeout(400)
  await mkdir('../.artifacts/homepage', { recursive: true })
  await page.screenshot({ path: '../.artifacts/homepage/desktop.png', fullPage: true })
  await page.screenshot({ path: '../.artifacts/homepage/hero-desktop.png' })
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await page.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, elements: [...document.querySelectorAll('body *')].filter(node => { const r = node.getBoundingClientRect(); let p = node.parentElement; while (p && p !== document.body) { if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(p).overflowX)) return false; p = p.parentElement } return r.right > innerWidth + 1 && r.width > 0 && getComputedStyle(node).position !== 'absolute' }).slice(0, 10).map(node => ({ tag: node.tagName, class: node.className, right: node.getBoundingClientRect().right })) }))
    if (overflow.document > width) await page.screenshot({ path: '../.artifacts/homepage/overflow.png' })
    assert(overflow.document <= width, `No document overflow at ${width}px: ${JSON.stringify(overflow)}`)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await hero.locator('img').evaluate(node => getComputedStyle(node).animationName), 'none')
  await page.screenshot({ path: '../.artifacts/homepage/mobile.png', fullPage: true })
  assert.deepEqual(previewWrites, [], 'Fictional preview never calls catalog, playback or account mutation endpoints')
  assert.deepEqual(errors, [])

  const live = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const mutations = []; const progressProfiles = []
  const films = [0, 1].map(index => ({ id: `live-film-${index}`, title: `Live film ${index}`, releaseYear: 2025, synopsis: 'A story from the real catalog contract.', genres: [{ id: 'drama', name: 'Drama' }], createdAt: '' }))
  await live.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    let body = { items: [], nextCursor: null }
    if (path === '/api/v1/auth/refresh') body = { accessToken: 'fixture-access', tokenType: 'Bearer', expiresIn: 600 }
    else if (path === '/api/v1/auth/me') body = { id: 'account', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p1', name: 'Main' }, { id: 'p2', name: 'Second profile' }] }
    else if (path === '/api/v1/auth/csrf') body = { token: 'fixture-csrf', headerName: 'X-CSRF-TOKEN' }
    else if (path === '/api/v1/movies') body = { items: films, nextCursor: null }
    else if (path === '/api/v1/genres') body = { items: films[0].genres, nextCursor: null }
    else if (path.endsWith('/continue-watching')) { progressProfiles.push(path); body = { items: [{ movieId: films[0].id, title: films[0].title, positionSeconds: 120, durationSeconds: 600, releaseYear: 2025, updatedAt: '' }], nextCursor: null } }
    if (route.request().method() === 'PUT') { mutations.push(path); return route.fulfill({ status: 204 }) }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await live.goto('http://localhost:5173/')
  await live.getByRole('heading', { level: 1, name: 'Live film 0' }).waitFor()
  await live.getByLabel('Viewing profile', { exact: true }).selectOption('p2')
  await live.getByRole('link', { name: 'Resume Live film 0' }).waitFor()
  assert.equal(await live.getByRole('link', { name: 'Resume Live film 0' }).getAttribute('href'), '/watch/live-film-0?profile=p2')
  await live.getByRole('region', { name: 'Featured films' }).getByRole('button', { name: 'Add Live film 0 to My List' }).click()
  await live.getByText("Saved to Second profile's My List", { exact: true }).waitFor()
  assert.deepEqual(mutations, ['/api/v1/profiles/p2/my-list/live-film-0'])
  assert(progressProfiles.includes('/api/v1/profiles/p2/continue-watching'))
  assert.equal(await live.getByText('Development preview', { exact: true }).count(), 0)
  console.log('Homepage checks passed: all sections, hero navigation, preview isolation, save/trailer interactions, rail scrolling, responsive widths, reduced motion and owned-profile live API wiring.')
} finally { await browser.close() }
