import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const base = process.env.AUDIT_BASE_URL || 'http://localhost:5173'
const admin = process.env.AUDIT_ADMIN === '1'
const viewer = process.env.AUDIT_VIEWER === '1'
const widths = process.env.AUDIT_WIDTH ? [Number(process.env.AUDIT_WIDTH)] : [320, 375, 390, 768, 1024, 1280, 1440, 1920, 2560]
const routes = admin ? ['/admin', '/admin/movies', '/admin/movies/new', '/admin/movies/import', '/admin/movies/11111111-1111-4111-8111-111111111111', '/admin/movies/11111111-1111-4111-8111-111111111111/edit', '/admin/genres', '/admin/users', '/admin/media', '/admin/analytics', '/admin/subscriptions', '/admin/transactions', '/admin/settings', '/admin/uploads', '/admin/tv', '/admin/episodes'] : viewer ? ['/account/profile', '/account/security', '/account/subscription', '/account/billing', '/account/preferences', '/account/notifications', '/account/privacy', '/profiles', '/my-list', '/continue-watching', '/watch-history', '/checkout', '/payment/pending', '/movies/test-film', '/lists/test-list', '/watch/test-film'] : ['/', '/?preview=cinema', '/browse', '/browse?preview=cinema', '/movies', '/movies?preview=cinema', '/genres', '/genres?preview=cinema', '/tv', '/search?q=test', '/pricing', '/checkout', '/login', '/register', '/forgot-password', '/resend-verification', '/reset', '/verify', '/help', '/faq', '/terms', '/privacy', '/cookies', '/credits', '/social', '/notifications', '/403', '/404', '/500', '/offline', '/503']
const selectedRoutes = process.env.AUDIT_ROUTE ? [process.env.AUDIT_ROUTE] : routes
const fixtureAccount = { id: 'fixture-admin', email: 'admin@example.test', role: 'ADMIN', emailVerified: true, profiles: [{ id: 'p', name: 'Operator' }] }
const fixtureViewer = { id: 'fixture-viewer', email: 'viewer@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p', name: 'Viewer' }] }
const fixtureMovies = [{ id: '11111111-1111-4111-8111-111111111111', title: 'Alpha Film', releaseYear: 2026, published: true, genres: [{ id: 'g1', name: 'Drama' }], synopsis: 'Responsive fixture', createdAt: '2026-12-13T00:00:00Z' }]
const browser = await chromium.launch({ headless: true })
await mkdir('../.artifacts/responsive', { recursive: true })
const failures = []
const rendered = []
for (const width of widths) {
  for (const orientation of ['portrait', 'landscape']) {
    const height = Math.round(width * (orientation === 'portrait' ? 1.6 : 0.625))
    const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768, deviceScaleFactor: 1 })
    const page = await context.newPage()
    await page.route('**/api/v1/**', route => {
      if (!admin && !viewer) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
      const path = new URL(route.request().url()).pathname
      let body = {}
      if (path.endsWith('/csrf')) body = { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' }
      else if (path.endsWith('/refresh')) body = { accessToken: 'fixture-access' }
      else if (path.endsWith('/me')) body = viewer ? fixtureViewer : fixtureAccount
      else if (viewer && path.endsWith('/billing/subscription')) body = { status: 'active', premium: true, periodEnd: '2027-01-12T00:00:00Z', cancelAtPeriodEnd: false, cancellationPending: false, sandbox: true }
      else if (viewer && path.endsWith('/movies/test-film')) body = { id: 'test-film', title: 'Test Film', synopsis: 'A responsive fixture film.', releaseYear: 2026, genres: [], createdAt: '2026-12-13T00:00:00Z' }
      else if (viewer && /\/(my-list|continue-watching|watch-history)$/.test(path)) body = { items: [], nextCursor: null }
      else if (viewer && path.endsWith('/lists/test-list')) body = { id: 'test-list', slug: 'test-list', name: 'Test collection', description: 'Responsive fixture collection', movies: [] }
      else if (path.endsWith('/admin/movies')) body = { items: fixtureMovies, nextCursor: null }
      else if (admin && path.includes('/admin/movies/')) body = fixtureMovies[0]
      else if (path.endsWith('/admin/genres')) body = { items: [{ id: 'g1', name: 'Drama' }], nextCursor: null }
      else if (path.endsWith('/admin/users') || path.endsWith('/admin/media/assets') || path.endsWith('/admin/billing/subscriptions') || path.endsWith('/admin/billing/checkouts')) body = { items: [], nextCursor: null }
      else if (path.endsWith('/admin/billing/plans')) body = { sandbox: true, available: false, observedAt: '2026-12-13T00:00:00Z', plans: [] }
      else if (path.endsWith('/admin/billing/analytics')) body = { sandbox: true, observedAt: '2026-12-13T00:00:00Z', from: '2026-12-01', to: '2026-12-13', registrations: { total: 0, daily: [] }, subscriptions: { activeSubscribers: 0, scheduledCancellations: 0, cancellationRequests: 0, statusCounts: [] } }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    })
    for (const route of selectedRoutes) {
      await page.goto(base + route, { waitUntil: 'domcontentloaded' })
      if (route === '/?preview=cinema') await page.getByRole('heading', { name: 'The Quiet Signal' }).waitFor({ timeout: 15000 }).catch(() => {})
      await page.locator('h1').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
      await page.waitForTimeout(150)
      const result = await page.evaluate(() => ({
        title: document.title,
        heading: document.querySelector('main h1, h1')?.textContent?.trim() || '',
        textLength: document.body.innerText.length,
        smallButtons: [...document.querySelectorAll('button')].filter(element => {
          const rect = element.getBoundingClientRect()
          return rect.width && rect.height && getComputedStyle(element).visibility === 'visible' && !element.disabled && (rect.width < 43.5 || rect.height < 43.5)
        }).slice(0, 6).map(element => `${element.getAttribute('aria-label') || element.textContent?.trim() || 'unnamed'} (${Math.round(element.getBoundingClientRect().width)}x${Math.round(element.getBoundingClientRect().height)})`),
        distortedImages: [...document.images].filter(element => {
          const rect = element.getBoundingClientRect()
          if (!element.naturalWidth || !element.naturalHeight || !rect.width || !rect.height) return false
          const ratio = (rect.width / rect.height) / (element.naturalWidth / element.naturalHeight)
          return Math.abs(Math.log(ratio)) > .08 && !['cover', 'contain', 'scale-down'].includes(getComputedStyle(element).objectFit)
        }).slice(0, 6).map(element => element.currentSrc || element.src),
        bodyWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        offenders: [...document.querySelectorAll('body *')].filter(element => {
          const rect = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return style.position !== 'fixed' && style.visibility !== 'hidden' && rect.width > 0 && (rect.right > innerWidth + 1 || rect.left < -1)
        }).slice(0, 5).map(element => `${element.tagName.toLowerCase()}.${String(element.className).replace(/\s+/g, '.').slice(0, 80)}`)
      }))
      if (width === 320 && orientation === 'portrait') rendered.push({ route, heading: result.heading, textLength: result.textLength, smallButtons: result.smallButtons })
      if (width === 320 && orientation === 'portrait' && (admin ? ['/admin', '/admin/movies', '/admin/settings'].includes(route) : viewer ? ['/account/profile', '/movies/test-film', '/watch/test-film'].includes(route) : ['/', '/login', '/movies', '/search?q=test'].includes(route))) await page.screenshot({ path: `../.artifacts/responsive/${route === '/' ? 'home' : route.slice(1).split('?')[0].replaceAll('/', '-')}-320.png`, fullPage: true })
      if (result.bodyWidth > result.viewportWidth + 1) failures.push({ width, orientation, route, ...result })
      if (result.distortedImages.length) failures.push({ width, orientation, route, distortedImages: result.distortedImages })
      if (route === '/?preview=cinema' && result.heading === 'Setting the scene.') failures.push({ width, orientation, route, error: 'Demo homepage did not finish loading' })
      if (width <= 390 && result.smallButtons.length) failures.push({ width, orientation, route, smallButtons: result.smallButtons })
      if (width === 320 && orientation === 'portrait') {
        const trigger = admin && route === '/admin' ? 'Open admin navigation' : route === '/' ? 'Open navigation menu' : route === '/browse' ? 'Filters' : route === '/search?q=test' ? 'Filters and sort' : ''
        if (trigger) {
          try {
            await page.getByRole('button', { name: trigger, exact: route !== '/search?q=test' }).click()
            await page.getByRole('dialog').waitFor({ state: 'visible' })
            await page.getByRole('dialog').getByRole('button', { name: 'Close dialog' }).click()
            await page.getByRole('dialog').waitFor({ state: 'hidden' })
          } catch (error) { failures.push({ width, orientation, route, interaction: trigger, error: String(error) }) }
        }
      }
    }
    await context.close()
  }
  console.log(`Audited ${width}px`)
}
await browser.close()
console.log(JSON.stringify({ checked: widths.length * 2 * selectedRoutes.length, rendered, failures }, null, 2))
if (failures.length) process.exitCode = 1
