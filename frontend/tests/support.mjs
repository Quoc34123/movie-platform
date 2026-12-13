import { chromium, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const context = await browser.newContext({ reducedMotion: 'reduce' })
const page = await context.newPage()
const base = process.env.SUPPORT_APP_URL || 'http://localhost:8080'
const errors = []
page.on('pageerror', error => errors.push(error.message))
// Public pages must work even if authentication services are unavailable.
await page.route('**/api/v1/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }))
try {
  await mkdir('../.artifacts/support', { recursive: true })
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(`${base}/help`)
    await expect(page.getByRole('heading', { name: 'Back to a great movie.' })).toBeVisible()
    const search = page.getByRole('searchbox', { name: 'Search help topics' })
    await search.fill('verification')
    await expect(search).toBeFocused()
    await expect(page.getByText('Where is my verification email?', { exact: true })).toBeVisible()
    await search.fill('this-topic-does-not-exist')
    await expect(page.getByText('No matching answers')).toBeVisible()
    await page.getByRole('button', { name: 'Clear search and filters' }).click()
    await page.getByRole('button', { name: 'Playback', exact: true }).click()
    await expect(page.getByText('How do I cancel Premium?', { exact: true })).toHaveCount(0)
    await page.screenshot({ path: `../.artifacts/support/help-${width}.png`, fullPage: true })
    for (const [path, title] of [['/notifications', 'Notifications'], ['/terms', 'Terms of Service'], ['/privacy', 'Your data'], ['/cookies', 'Cookies & browser storage'], ['/403', 'This scene is restricted'], ['/does-not-exist', 'A scene we could not find'], ['/500', 'An unexpected interruption'], ['/offline', 'Your connection took a break'], ['/service-unavailable', 'A brief intermission']]) {
      await page.goto(`${base}${path}`)
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${path} overflows at ${width}`)
    }
    await page.screenshot({ path: `../.artifacts/support/system-${width}.png`, fullPage: true })
  }
  await page.goto(`${base}/notifications`)
  await expect(page.getByText('Inbox not connected')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0)
  await context.setOffline(true)
  await expect(page.getByRole('status').filter({ hasText: 'Your browser is offline.' })).toBeVisible()
  await page.getByRole('link', { name: 'Connection help' }).click()
  await expect(page.getByRole('heading', { name: 'Your connection took a break' })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByText('Your browser is offline.', { exact: false })).toHaveCount(0)
  await page.goto(`${base}/dev/notifications`)
  await expect(page.getByRole('heading', { name: 'A scene we could not find' })).toBeVisible()
  assert.deepEqual(errors, [])
  console.log('PASS: support search, categories, input focus, legal pages, recovery routes, offline recovery and production fixture exclusion; 1440/768/390px.')
} finally { await browser.close() }
