import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({ status: path.includes('/auth/') ? 401 : 200, contentType: 'application/json', body: JSON.stringify(path.includes('/auth/') ? { detail: 'Unauthorized' } : { items: [], nextCursor: null }) })
  })
  await page.goto('http://localhost:5173/')
  await page.getByRole('heading', { name: /Stories worth/ }).waitFor()
  const header = page.locator('header').first()
  const initial = await header.evaluate(node => getComputedStyle(node).backgroundColor)
  await page.evaluate(() => scrollTo(0, 500)); await page.waitForTimeout(300)
  assert.notEqual(await header.evaluate(node => getComputedStyle(node).backgroundColor), initial)
  assert.equal(await header.evaluate(node => getComputedStyle(node).position), 'sticky')
  await page.getByRole('button', { name: 'Open search' }).click()
  const dialog = page.getByRole('dialog', { name: 'Find your next film' })
  await dialog.getByLabel('Search films').fill('Interstellar')
  await dialog.getByRole('button', { name: 'Search collection' }).click()
  await page.waitForURL('**/search?q=Interstellar')
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'TV Series' }).click()
  await page.getByRole('heading', { name: 'TV series', exact: true }).waitFor()
  await page.getByRole('link', { name: 'Terms of service', exact: true }).click()
  await page.getByRole('heading', { name: 'Terms of service' }).waitFor()
  await mkdir('../.artifacts/layout', { recursive: true })
  await page.goto('http://localhost:5173/'); await page.getByRole('heading', { name: /Stories worth/ }).waitFor()
  await page.screenshot({ path: '../.artifacts/layout/desktop.png', fullPage: true })
  for (const width of [1024, 820, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `No overflow at ${width}px`)
  }
  await page.getByRole('button', { name: 'Open navigation menu' }).click()
  await page.getByRole('navigation', { name: 'Drawer navigation' }).getByRole('link', { name: 'Movies', exact: true }).click()
  await page.waitForURL('**/movies')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search' }).click()
  await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.screenshot({ path: '../.artifacts/layout/mobile.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('Layout browser checks passed: sticky/scroll header, search routing, footer links, drawer navigation, mobile search and responsive widths.')
} finally { await browser.close() }
