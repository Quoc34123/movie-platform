import { chromium, expect } from '@playwright/test'
import { createHmac, randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { acceptAdminUploads } from './media-acceptance.mjs'

const base = process.env.JOURNEY_BASE
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base ?? '')) throw new Error('Owned loopback fixture required')
const movie = process.env.JOURNEY_MOVIE
const evidence = process.env.JOURNEY_EVIDENCE
const steps = []
const channel = process.env.JOURNEY_BROWSER_CHANNEL || undefined
const browser = await chromium.launch({ channel, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ baseURL: base })
const page = await context.newPage()
page.setDefaultTimeout(15_000)
const pageErrors = []; page.on('pageerror', error => pageErrors.push(error.message))
const requestFailures = []
page.on('requestfailed', request => requestFailures.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText }))
page.on('console', message => { if (message.type() === 'error') console.error('Browser:', message.text()) })
let access
async function api(method, path, data) {
  const headers = { Authorization: `Bearer ${access}` }
  if (method !== 'GET') {
    const csrf = await context.request.get('/api/v1/auth/csrf')
    headers['X-CSRF-TOKEN'] = (await csrf.json()).token
  }
  return context.request.fetch('/api/v1' + path, { method, headers, data })
}
async function login(email, password) {
  await page.goto('/login')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  const response = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const result = await response; expect(result.status()).toBe(200)
  access = (await result.json()).accessToken
  await expect(page).toHaveURL(/\/profiles$/)
}
async function stop(id) {
  const closed = page.waitForResponse(r => r.url().endsWith(`/api/v1/playback/sessions/${id}`) && r.request().method() === 'DELETE')
  await page.getByRole('button', { name: 'Stop playback', exact: true }).click()
  expect((await closed).status()).toBe(204)
  await expect(page.getByRole('button', { name: 'Start Premium playback' })).toBeEnabled()
}
try {
  const uploaded = await acceptAdminUploads(browser, base, movie, evidence)
  steps.push('Admin uploads separate FULL/TRAILER MP4s; real non-root FFmpeg worker publishes HLS; reload/inspect and both private previews decode')
  const email = `journey-${randomUUID()}@example.test`, password = 'Public-journey-password-42'
  await page.goto('/register')
  await page.getByLabel('Profile name').fill('Journey viewer')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password (at least 12 characters)').fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByText('If this address can be registered', { exact: false })).toBeVisible()
  await login(email, password)
  const account = await (await api('GET', '/auth/me')).json()
  const profile = account.profiles[0].id
  expect(account.emailVerified).toBe(false)
  expect((await api('POST', '/playback/sessions', { profileId: profile, movieId: movie })).status()).toBe(403)
  steps.push('Browser registration/login; unverified playback denied')

  let message
  await expect.poll(async () => {
    const list = await (await fetch(process.env.JOURNEY_MAIL + '/api/v1/messages')).json()
    const found = list.messages.find(item => item.To.some(to => to.Address === email))
    if (!found) return false
    message = await (await fetch(process.env.JOURNEY_MAIL + '/api/v1/message/' + found.ID)).json()
    return !!message.Text
  }, { timeout: 60_000 }).toBe(true)
  const verification = message.Text.match(/http:\/\/127\.0\.0\.1:\d+\/verify#token=[^\s<]+/)?.[0]
  expect(verification).toBeTruthy()
  await page.goto(verification)
  await expect(page.getByRole('heading', { name: 'Email verified', exact: true })).toBeVisible()
  // Reload the authenticated account after verification; /login redirects signed-in viewers.
  const restored = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/refresh') && r.request().method() === 'POST')
  await page.goto('/profiles')
  const refresh = await restored; expect(refresh.status()).toBe(200)
  access = (await refresh.json()).accessToken
  expect((await (await api('GET', '/auth/me')).json()).emailVerified).toBe(true)
  expect((await api('POST', '/playback/sessions', { profileId: profile, movieId: movie })).status()).toBe(403)
  steps.push('Real worker SMTP delivery; browser verification; verified Free denied full film')

  await page.goto(`/watch/${movie}?profile=${profile}&mode=TRAILER`)
  const trailerStarting = page.waitForResponse(r => r.url().endsWith('/api/v1/playback/sessions') && r.status() === 201)
  await page.getByRole('button', { name: 'Start trailer', exact: true }).click()
  const trailer = await (await trailerStarting).json()
  expect(trailer.mode).toBe('TRAILER'); expect(trailer.writeEpoch).toBeNull()
  expect(trailer.manifestUrl).toContain(uploaded.TRAILER)
  const trailerVideo = page.getByLabel('Trailer playback', { exact: true })
  await expect.poll(() => trailerVideo.evaluate(v => v.readyState), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  await trailerVideo.evaluate(async v => { v.muted = true; await v.play() })
  await expect.poll(() => trailerVideo.evaluate(v => v.getVideoPlaybackQuality().totalVideoFrames)).toBeGreaterThan(0)
  expect((await api('GET', `/profiles/${profile}/watch-progress/${movie}`)).status()).toBe(404)
  const closingTrailer = page.waitForResponse(r => r.url().endsWith('/playback/sessions/' + trailer.id) && r.request().method() === 'DELETE')
  await page.getByRole('button', { name: 'Stop playback', exact: true }).click()
  expect((await closingTrailer).status()).toBe(204)
  steps.push('Verified Free viewer decodes only uploaded trailer; FULL denied; trailer creates no full-film history')

  // The hosted page is explicitly a local stand-in. Never contact real Stripe.
  await page.route('https://checkout.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Simulated hosted checkout</h1>' }))
  await page.goto('/pricing')
  await expect(page.getByRole('note')).toContainText('SANDBOX ONLY')
  const checkoutResponse = page.waitForResponse(r => r.url().endsWith('/api/v1/billing/checkout'))
  await page.getByRole('button', { name: 'Checkout in Stripe test mode' }).click()
  const checkout = await checkoutResponse; expect(checkout.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Simulated hosted checkout' })).toBeVisible()
  const suffix = page.url().match(/cs_test_([0-9a-f]{32})$/)?.[1]; expect(suffix).toBeTruthy()
  const body = JSON.stringify({ id: 'evt_journey_' + suffix, object: 'event', livemode: false, type: 'customer.subscription.updated', data: { object: { id: 'sub_' + suffix } } })
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = 't=' + timestamp + ',v1=' + createHmac('sha256', 'whsec_public_fixture').update(timestamp + '.' + body).digest('hex')
  for (let i = 0; i < 2; i++) {
    const response = await context.request.post(base + '/api/v1/billing/webhooks/stripe', { headers: { 'Stripe-Signature': signature, 'Content-Type': 'application/json' }, data: body })
    expect(response.status()).toBe(204)
  }
  await expect.poll(async () => (await (await api('GET', '/billing/subscription')).json()).premium, { timeout: 40_000 }).toBe(true)
  steps.push('Simulated provider checkout; signed webhook replay; real worker activates Premium')

  await page.goto(`/watch/${movie}?profile=${profile}`)
  const startResponse = page.waitForResponse(r => r.url().endsWith('/api/v1/playback/sessions') && r.status() === 201)
  await page.getByRole('button', { name: 'Start Premium playback' }).click()
  const firstGrant = await (await startResponse).json()
  expect(firstGrant.manifestUrl).toContain(uploaded.FULL)
  const video = page.getByLabel('Premium playback', { exact: true })
  // Cold AWS SDK/storage initialization alone took 5.8 seconds in the fixture.
  await expect.poll(() => video.evaluate(element => element.readyState), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  const periodic = page.waitForResponse(r => r.url().endsWith(`/watch-progress/${movie}`) && r.request().method() === 'PUT' && r.status() === 204, { timeout: 20_000 })
  const renewing = page.waitForResponse(r => r.url().endsWith(`/playback/sessions/${firstGrant.id}/renew`), { timeout: 80_000 })
  await video.evaluate(async element => { element.muted = true; await element.play() })
  await expect.poll(() => video.evaluate(element => element.getVideoPlaybackQuality().totalVideoFrames)).toBeGreaterThan(0)
  await periodic
  const beforeRenewal = await video.evaluate(v => v.currentTime)
  const renewed = await renewing; expect(renewed.status()).toBe(200)
  const renewal = await renewed.json(); expect(renewal.id).toBe(firstGrant.id)
  expect(Date.parse(renewal.expiresAt)).toBeGreaterThan(Date.parse(firstGrant.expiresAt))
  expect(await video.evaluate(v => v.currentTime)).toBeGreaterThan(beforeRenewal)
  expect((await (await api('GET', `/profiles/${profile}/watch-progress/${movie}`)).json()).positionSeconds).toBeGreaterThan(5)
  steps.push('Ten-second periodic checkpoint persists during uninterrupted playback; real sixty-second renewal extends lease without resetting video position')
  await video.evaluate(element => { element.currentTime = 12; element.pause() })
  const progressPath = `/profiles/${profile}/watch-progress/${movie}`
  await expect.poll(async () => Math.abs((await (await api('GET', progressPath)).json()).positionSeconds - 12)).toBeLessThan(.5)
  const saved = await (await api('GET', progressPath)).json()
  expect(saved.completed).toBe(false)
  expect(saved.writeEpoch).toBe(firstGrant.writeEpoch)
  await expect.poll(() => video.evaluate(element => element.seeking), { timeout: 15_000 }).toBe(false)
  const secondProfile = await api('POST', '/profiles', { name: 'Another viewer' })
  expect(secondProfile.status()).toBe(201)
  const otherProfile = (await secondProfile.json()).id
  expect((await (await api('GET', `/profiles/${otherProfile}/continue-watching`)).json()).items).toEqual([])
  expect((await api('GET', `/profiles/${otherProfile}/watch-progress/${movie}`)).status()).toBe(404)
  const anonymous = await browser.newContext()
  expect((await anonymous.request.get(base + firstGrant.manifestUrl)).status()).toBe(403)
  await anonymous.close()
  const missingCsrf = await context.request.put(base + '/api/v1' + progressPath, { headers: { Authorization: `Bearer ${access}` }, data: { sessionId: firstGrant.id, writeEpoch: firstGrant.writeEpoch, sequence: 99, positionSeconds: 1, durationSeconds: 30 } })
  expect(missingCsrf.status()).toBe(403)
  await page.screenshot({ path: join(evidence, 'playing-and-saved.png') })
  const tab = await context.newPage()
  await tab.goto(`/watch/${movie}?profile=${profile}`)
  const tabStart = tab.waitForResponse(r => r.url().endsWith('/api/v1/playback/sessions') && r.status() === 201)
  await tab.getByRole('button', { name: 'Start Premium playback', exact: true }).click()
  const tabGrant = await (await tabStart).json()
  expect(tabGrant.id).toBe(firstGrant.id)
  expect(tabGrant.writeEpoch).not.toBe(firstGrant.writeEpoch)
  const tabVideo = tab.getByLabel('Premium playback', { exact: true })
  await expect.poll(() => tabVideo.evaluate(v => v.readyState), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  await tabVideo.evaluate(v => { v.currentTime = 14; v.pause() })
  await expect.poll(async () => Math.abs((await (await api('GET', progressPath)).json()).positionSeconds - 14)).toBeLessThan(.5)
  expect((await (await api('GET', progressPath)).json()).writeEpoch).toBe(tabGrant.writeEpoch)
  expect((await api('PUT', progressPath, { sessionId: firstGrant.id, writeEpoch: firstGrant.writeEpoch, sequence: 101, positionSeconds: 2, durationSeconds: 90 })).status()).toBe(409)
  await tab.close() // Abrupt tab close: only the last server-acknowledged save is guaranteed.
  expect((await (await api('GET', progressPath)).json()).positionSeconds).toBeCloseTo(14, 0)
  steps.push('Second tab replaces the shared-login writer; stale tab cannot overwrite; abrupt tab close retains its acknowledged checkpoint')
  await stop(firstGrant.id)
  steps.push('Real private HLS decoding and persisted checkpoint; owned-profile isolation; anonymous/CSRF denial; Stop closes playback')

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Continue Watching', exact: true }).click()
  await page.reload() // Restore the account's newly created second profile.
  await page.getByLabel('Viewing profile').selectOption(otherProfile)
  await expect(page.getByText('No unfinished films yet.', { exact: false })).toBeVisible()
  await page.getByLabel('Viewing profile').selectOption(profile)
  await page.getByRole('link', { name: 'Resume Journey synthetic film', exact: true }).click()
  const nextResponse = page.waitForResponse(r => r.url().endsWith('/api/v1/playback/sessions') && r.status() === 201)
  await page.getByRole('button', { name: 'Start Premium playback' }).click()
  const nextGrant = await (await nextResponse).json()
  expect(nextGrant.writeEpoch).not.toBe(firstGrant.writeEpoch)
  await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThanOrEqual(11.5)
  await video.evaluate(async element => { element.muted = true; await element.play() })
  await expect.poll(() => video.evaluate(element => element.getVideoPlaybackQuality().totalVideoFrames), { timeout: 15_000 }).toBeGreaterThan(0)
  await video.evaluate(element => element.pause())
  // Use the live session to isolate epoch rejection; the stopped old session is already 404.
  expect((await api('PUT', progressPath, { sessionId: nextGrant.id, writeEpoch: firstGrant.writeEpoch, sequence: 100, positionSeconds: 2, durationSeconds: 30 })).status()).toBe(409)
  expect((await api('GET', `/profiles/${process.env.JOURNEY_FOREIGN_PROFILE}/continue-watching`)).status()).toBe(404)
  await page.screenshot({ path: join(evidence, 'resumed.png') })
  await video.evaluate(element => { element.currentTime = element.duration * .97; element.pause() })
  await expect.poll(async () => (await (await api('GET', progressPath)).json()).completed).toBe(true)
  await stop(nextGrant.id)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Continue Watching', exact: true }).click()
  await expect(page.getByText('No unfinished films yet.', { exact: false })).toBeVisible()
  steps.push('Continue Watching restores real video position; stale epoch/foreign profile denied; completed film disappears')

  await page.goto('/subscription')
  await expect(page.getByRole('heading', { name: 'Premium active', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel at period end', exact: true }).click()
  await expect.poll(async () => (await (await api('GET', '/billing/subscription')).json()).cancelAtPeriodEnd, { timeout: 30_000 }).toBe(true)
  await page.getByRole('button', { name: 'Refresh subscription' }).click()
  await expect(page.getByText('Cancellation scheduled.', { exact: false })).toBeVisible()
  expect((await (await api('GET', '/billing/subscription')).json()).premium).toBe(true)
  steps.push('Real cancellation worker confirms simulated cancel-at-period-end; paid-period access remains')

  // Leave a playing route between periodic checkpoints: final save precedes close.
  await page.goto(`/watch/${movie}?profile=${profile}`)
  const leavingStart = page.waitForResponse(r => r.url().endsWith('/api/v1/playback/sessions') && r.status() === 201)
  await page.getByRole('button', { name: 'Start Premium playback', exact: true }).click()
  const leaving = await (await leavingStart).json()
  await expect.poll(() => video.evaluate(v => v.readyState), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  await video.evaluate(v => { v.currentTime = 18; v.pause() })
  await expect.poll(async () => Math.abs((await (await api('GET', progressPath)).json()).positionSeconds - 18)).toBeLessThan(.5)
  await video.evaluate(async v => { v.muted = true; await v.play() })
  await expect.poll(() => video.evaluate(v => v.currentTime)).toBeGreaterThan(19.5)
  const departedAt = await video.evaluate(v => v.currentTime)
  const departureOrder = []
  const trackDeparture = response => {
    if (response.url().endsWith('/watch-progress/' + movie) && response.request().method() === 'PUT') departureOrder.push('save:' + response.status())
    if (response.url().endsWith('/playback/sessions/' + leaving.id) && response.request().method() === 'DELETE') departureOrder.push('close:' + response.status())
  }
  page.on('response', trackDeparture)
  const finalCheckpoint = page.waitForResponse(r => r.url().endsWith('/watch-progress/' + movie) && r.request().method() === 'PUT' && r.status() === 204)
  const leavingClose = page.waitForResponse(r => r.url().endsWith('/playback/sessions/' + leaving.id) && r.request().method() === 'DELETE')
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Settings', exact: true }).click()
  await finalCheckpoint
  expect((await leavingClose).status()).toBe(204)
  page.off('response', trackDeparture)
  const departedProgress = (await (await api('GET', progressPath)).json()).positionSeconds
  expect(departedProgress).toBeGreaterThan(19)
  expect(Math.abs(departedProgress - departedAt)).toBeLessThan(1)
  expect(departureOrder.indexOf('save:204')).toBeLessThan(departureOrder.indexOf('close:204'))
  steps.push('Active route departure saves the acknowledged position and closes its playback session')

  await page.goto('/privacy')
  await expect(page.getByRole('heading', { name: 'Your data', exact: true })).toBeVisible()
  await page.goto('/settings')
  // Keep a genuinely live capability while deleting, rather than checking one
  // already revoked by Stop/navigation.
  const revocableResponse = await api('POST', '/playback/sessions', { profileId: profile, movieId: movie })
  expect(revocableResponse.status()).toBe(201)
  const revocable = await revocableResponse.json()
  expect((await context.request.get(base + revocable.manifestUrl)).status()).toBe(200)
  await page.getByRole('button', { name: 'Delete my account', exact: false }).click()
  await page.getByLabel('Current password', { exact: true }).fill(password)
  await page.getByLabel('Type DELETE to confirm', { exact: true }).fill('DELETE')
  const deleting = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/account') && r.request().method() === 'DELETE')
  await page.getByRole('button', { name: 'Permanently delete account', exact: true }).click()
  const deleted = await deleting; expect(deleted.status()).toBe(202)
  expect((await deleted.json()).providerCleanup).toBe('pending')
  await expect(page.getByRole('heading', { name: 'Account deleted', exact: true })).toBeVisible()
  expect((await api('GET', '/auth/me')).status()).toBe(401)
  expect((await context.request.get(base + revocable.manifestUrl)).status()).toBe(403)
  expect((await api('POST', `/playback/sessions/${revocable.id}/renew`)).status()).toBe(401)
  const providerHeaders = { Authorization: 'Bearer sk_test_public_fixture', 'Stripe-Version': '2025-06-30.basil' }
  await expect.poll(async () => {
    const response = await fetch(process.env.JOURNEY_SIMULATION + '/v1/subscriptions/sub_' + suffix, { headers: providerHeaders })
    expect(response.status).toBe(200)
    return (await response.json()).status
  }, { timeout: 40_000 }).toBe('canceled')
  const lateBody = body.replace('evt_journey_', 'evt_late_')
  const lateTimestamp = Math.floor(Date.now() / 1000)
  const lateSignature = 't=' + lateTimestamp + ',v1=' + createHmac('sha256', 'whsec_public_fixture').update(lateTimestamp + '.' + lateBody).digest('hex')
  expect((await context.request.post('/api/v1/billing/webhooks/stripe', { headers: { 'Stripe-Signature': lateSignature, 'Content-Type': 'application/json' }, data: lateBody })).status()).toBe(204)
  expect((await api('GET', '/billing/subscription')).status()).toBe(401)
  await page.screenshot({ path: join(evidence, 'account-deleted.png') })
  expect(pageErrors).toEqual([])
  steps.push('Privacy and password-confirmed deletion UI; old token/live media grant denied; real worker cancels simulated subscription; late signed event accepted while old token remains revoked (active projection fencing separately tested in backend)')
  await writeFile(join(evidence, 'summary.json'), JSON.stringify({ passed: true, channel: channel ?? 'bundled Chromium', browser: await browser.version(), steps, realStripe: false, adminUpload: true, readyMediaSeeded: false, uploaded, productionGateway: false }, null, 2))
  console.log('PASS', steps)
} catch (error) {
  await page.screenshot({ path: join(evidence, 'failure.png') }).catch(() => {})
  await writeFile(join(evidence, 'failure.txt'), String(error) + '\nCompleted steps: ' + steps.join('\n') + '\nRequest failures: ' + JSON.stringify(requestFailures))
  throw error
} finally { await browser.close() }
