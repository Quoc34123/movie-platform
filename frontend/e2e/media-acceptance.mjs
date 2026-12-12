import { expect } from '@playwright/test'
import { join } from 'node:path'

// Separate Admin browser context: no test-only API for promoting a Viewer.
export async function acceptAdminUploads(browser, base, movie, evidence) {
  const context = await browser.newContext({ baseURL: base })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  try {
    await page.goto('/login')
    await page.getByLabel('Email address').fill('fixture-owner@example.test')
    await page.getByLabel('Password', { exact: true }).fill('Public-journey-admin-password-42')
    const loggingIn = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    const login = await loggingIn; expect(login.status()).toBe(200)
    const token = (await login.json()).accessToken
    await expect(page).toHaveURL(/\/profiles$/)
    await page.goto('/admin/uploads')
    const assets = {}
    for (const kind of ['FULL', 'TRAILER']) {
      await page.getByLabel('Movie ID', { exact: true }).fill(movie)
      await page.getByLabel('Source type').selectOption(kind)
      await page.getByLabel('MP4 source', { exact: true }).setInputFiles(join(process.env.JOURNEY_SOURCES, kind === 'FULL' ? 'full.mp4' : 'trailer.mp4'))
      const creating = page.waitForResponse(r => r.url().endsWith('/api/v1/admin/media/uploads') && r.request().method() === 'POST')
      const completing = page.waitForResponse(r => /\/api\/v1\/admin\/media\/assets\/[^/]+\/complete$/.test(r.url()))
      await page.getByRole('button', { name: 'Upload source', exact: true }).click()
      const created = await creating; expect(created.status()).toBe(201)
      const grant = await created.json(); expect(grant.asset.kind).toBe(kind)
      expect((await completing).status()).toBe(200)
      assets[kind] = grant.asset.id
      await expect.poll(async () => {
        const response = await context.request.get(`/api/v1/admin/media/assets/${grant.asset.id}`, { headers: { Authorization: `Bearer ${token}` } })
        expect(response.status()).toBe(200)
        const asset = await response.json()
        expect(asset.state).not.toBe('failed')
        return asset.state
      }, { timeout: 120_000, intervals: [1000, 2000] }).toBe('ready')
      // Reload and recover the uploaded asset through the actual Admin form.
      await page.reload()
      await page.getByLabel('Asset ID', { exact: true }).fill(grant.asset.id)
      await page.getByRole('button', { name: 'Load asset', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Ready for preview', exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Open preview', exact: true }).click()
      const video = page.getByLabel('Private Admin preview', { exact: true })
      await expect.poll(() => video.evaluate(v => v.readyState), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
      await video.evaluate(async v => { v.muted = true; await v.play() })
      await expect.poll(() => video.evaluate(v => v.getVideoPlaybackQuality().totalVideoFrames)).toBeGreaterThan(0)
      await video.evaluate(v => v.pause())
      await page.screenshot({ path: join(evidence, `admin-${kind.toLowerCase()}-preview.png`) })
    }
    return assets
  } catch (error) {
    await page.screenshot({ path: join(evidence, 'admin-upload-failure.png') }).catch(() => {})
    throw error
  } finally { await context.close() }
}
