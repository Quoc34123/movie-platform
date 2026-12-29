// Run against Vite: npm run dev -- --host 127.0.0.1 --port 5177
// Then: node e2e/playback-ui.mjs
import { chromium, expect } from '@playwright/test'

const base = process.env.UI_BASE || 'http://127.0.0.1:5177'
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Use an owned loopback Vite server')
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
try {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: 'no-preference' })
    page.setDefaultTimeout(15000)
    console.log(`Checking ${viewport.width}px`)
    await page.goto(`${base}/e2e/playback-fixture.html`, { waitUntil: 'domcontentloaded' })
    const video = page.getByLabel('Regression player', { exact: true })
    await video.evaluate(element => {
      Object.defineProperties(element, { duration: { configurable: true, value: 120 }, readyState: { configurable: true, value: 4 } })
      element.dispatchEvent(new Event('loadedmetadata'))
      element.dispatchEvent(new Event('canplay'))
    })
    const play = page.getByRole('button', { name: 'Play video', exact: true })
    await expect(play).toBeVisible()
    const before = await play.boundingBox()
    await play.hover()
    await expect.poll(async () => (await play.boundingBox()).x).toBeCloseTo(before.x, 1)
    await expect.poll(async () => (await play.boundingBox()).y).toBeCloseTo(before.y, 1)
    await play.dispatchEvent('mousedown')
    const pressed = await play.boundingBox()
    expect(pressed.x).toBeCloseTo(before.x, 1)
    expect(pressed.y).toBeCloseTo(before.y, 1)
    const fullscreen = page.getByRole('button', { name: 'Fullscreen', exact: true })
    await expect(fullscreen).toBeInViewport()
    await fullscreen.click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
    await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    await page.getByRole('button', { name: 'Open film details' }).click()
    await expect(page.getByRole('heading', { name: 'Regression film', exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    console.log(`PASS hover/press position, fullscreen, detail scroll: ${viewport.width}px`)
    await page.close()
  }
} finally { await browser.close() }
