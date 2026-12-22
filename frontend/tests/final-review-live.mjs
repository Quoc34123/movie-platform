import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

const base = process.env.REVIEW_BASE_URL || 'http://localhost:8082'
const output = '../.artifacts/final-review'
const catalog = await fetch(`${base}/api/v1/movies?limit=1`).then(response => response.json())
const movieId = catalog.items?.[0]?.id
const routes = [
  '/', '/browse', '/movies', '/genres', '/tv', '/search?q=bunny', '/pricing',
  '/login', '/register', '/forgot-password', '/resend-verification', '/reset', '/verify',
  '/help', '/faq', '/terms', '/privacy', '/cookies', '/credits', '/social', '/notifications',
  '/my-list', '/account', '/checkout', '/admin', '/403', '/404', '/500', '/offline', '/503',
  ...(movieId ? [`/movies/${movieId}`, `/watch/${movieId}`] : []),
]
const selectedRoutes = process.env.REVIEW_ROUTE ? [process.env.REVIEW_ROUTE] : routes
const screenshots = new Set(['/', '/browse', '/movies', '/search?q=bunny', '/pricing', '/login', '/register', '/admin', ...(movieId ? [`/movies/${movieId}`] : [])])
const browser = await chromium.launch({ channel: 'msedge', headless: true })
await mkdir(output, { recursive: true })
const results = []
for (const width of [390, 1440]) {
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
  const pageErrors = []
  const serverErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`)
  })
  for (const route of selectedRoutes) {
    pageErrors.length = 0
    serverErrors.length = 0
    await page.goto(base + route, { waitUntil: 'domcontentloaded' })
    await page.locator('h1').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(150)
    const state = await page.evaluate(() => ({
      title: document.title,
      heading: document.querySelector('main h1, h1')?.textContent?.trim() || '',
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      brokenImages: [...document.images].filter(image => image.complete && image.currentSrc && !image.naturalWidth).length,
      duplicatedFallbackLabels: [...document.querySelectorAll('article [class*="posterWrap"] [class*="artFallback"]')].filter(fallback => {
        const title = fallback.querySelector('span')
        const overlay = fallback.closest('article')?.querySelector('[class*="cardTitleArt"] strong')
        return title && overlay && getComputedStyle(title).display !== 'none' && title.textContent?.trim() === overlay.textContent?.trim()
      }).length,
      unnamedButtons: [...document.querySelectorAll('button')].filter(button => {
        const rect = button.getBoundingClientRect()
        return rect.width && rect.height && !button.disabled && !button.getAttribute('aria-label') && !button.getAttribute('title') && !button.textContent?.trim()
      }).length,
    }))
    results.push({ width, route, ...state, pageErrors: [...pageErrors], serverErrors: [...new Set(serverErrors)] })
    if (screenshots.has(route)) {
      const name = route === '/' ? 'home' : route.replace(/^\//, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/-$/, '')
      await page.screenshot({ path: `${output}/${name}-${width}.png`, fullPage: true })
    }
  }
  await page.close()
  console.log(`Reviewed ${selectedRoutes.length} live routes at ${width}px`)
}
await browser.close()
await writeFile(`${output}/live-audit.json`, JSON.stringify(results, null, 2))
console.log(JSON.stringify({ checked: results.length, issues: results.filter(result => result.horizontalOverflow || result.brokenImages || result.duplicatedFallbackLabels || result.unnamedButtons || result.pageErrors.length || result.serverErrors.length) }, null, 2))
