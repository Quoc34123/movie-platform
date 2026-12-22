import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage()
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({ status: path.endsWith('/refresh') ? 401 : 200, contentType: 'application/json', body: JSON.stringify(path.endsWith('/csrf') ? { token: 'fixture', headerName: 'X-CSRF-TOKEN' } : { items: [], nextCursor: null }) })
  })
  await page.goto(`${process.env.MOTION_APP_URL || 'http://localhost:8080'}/`)
  const search = page.getByRole('button', { name: 'Open search', exact: true })
  await expect(search).toBeVisible()
  assert.match(await search.evaluate(el => getComputedStyle(el).transitionDuration), /0\.18s/)
  await search.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('combobox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(search).toBeFocused()
  // Exercise the shipped CSS primitive without adding demonstration UI to production.
  const shimmer = await page.evaluate(() => {
    const selectors = []
    const scan = rules => { for (const rule of rules) { if (rule.selectorText) selectors.push(rule.selectorText); if (rule.cssRules) scan(rule.cssRules) } }
    for (const sheet of document.styleSheets) { try { scan(sheet.cssRules) } catch { /* external font stylesheet */ } }
    const match = selectors.join(' ').match(/\.([\w-]*skeleton[\w-]*)/i)
    if (!match) throw new Error('Shared skeleton style missing')
    const el = document.createElement('span'); el.className = match[1]; el.id = 'motion-probe'; document.body.append(el)
    return getComputedStyle(el, '::after').animationName
  })
  assert.notEqual(shimmer, 'none')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await page.locator('#motion-probe').evaluate(el => getComputedStyle(el, '::after').display), 'none')
  await search.click(); await expect(page.getByRole('combobox')).toBeFocused()
  const duration = await page.getByRole('dialog').evaluate(el => getComputedStyle(el).transitionDuration)
  assert.ok(duration.split(',').every(value => parseFloat(value) <= .001), duration)
  await page.keyboard.press('Escape'); await expect(search).toBeFocused()
  assert.deepEqual(errors, [])
  console.log('PASS: shipped motion durations, search dialog focus/dismissal, skeleton shimmer and reduced-motion behavior; intercepted fixture APIs only.')
} finally { await browser.close() }
