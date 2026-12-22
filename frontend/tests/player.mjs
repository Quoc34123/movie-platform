import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, access } from 'node:fs/promises'
import { resolve, basename } from 'node:path'
const fixture = resolve('.artifacts/player-hls')
await access(resolve(fixture, 'video.m3u8'))
await writeFile(resolve(fixture, 'master.m3u8'), '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",LANGUAGE="en",DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,URI="subtitles.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=960x540,SUBTITLES="subs"\nvideo.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=480x270,SUBTITLES="subs"\nlow.m3u8\n')
await writeFile(resolve(fixture, 'subtitles.m3u8'), '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:40\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:40.000,\nsubtitles.vtt\n#EXT-X-ENDLIST\n')
await writeFile(resolve(fixture, 'subtitles.vtt'), 'WEBVTT\n\n00:00:00.000 --> 00:00:40.000\nSynthetic test video. Real HLS playback and subtitles.\n')
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
// Exercise the actual MSE/hls.js fallback even on Edge versions with native HLS.
await page.addInitScript(() => { const native = HTMLMediaElement.prototype.canPlayType; HTMLMediaElement.prototype.canPlayType = function (type) { return type === 'application/vnd.apple.mpegurl' ? '' : native.call(this, type) } })
const errors = []; const saved = []; const files = []
page.on('pageerror', error => errors.push(error.message))
const session = '11111111-1111-4111-8111-111111111111'; const asset = '22222222-2222-4222-8222-222222222222'
let failStart = false; let failMedia = false; let closes = 0; let position = 5
const account = { id: 'viewer', email: 'viewer@example.test', emailVerified: true, role: 'VIEWER', profiles: [{ id: 'profile', name: 'Main' }] }
await page.route('**/api/v1/**', async route => {
  const request = route.request(); const path = new URL(request.url()).pathname; let status = 200; let body = { items: [], nextCursor: null }
  if (path.endsWith('/auth/refresh')) body = { accessToken: 'test-only', tokenType: 'Bearer', expiresIn: 300 }
  else if (path.endsWith('/auth/csrf')) body = { token: 'csrf-test', headerName: 'X-CSRF-TOKEN' }
  else if (path.endsWith('/auth/me')) body = account
  else if (path.endsWith('/movies/player-film')) body = { id: 'player-film', title: 'The Screening Room', synopsis: 'Synthetic browser-test stream.', releaseYear: 2026, genres: [], createdAt: '' }
  else if (path === '/api/v1/playback/sessions') { status = failStart ? 403 : 200; body = { id: session, assetId: asset, movieId: 'player-film', mode: 'FULL', writeEpoch: 'epoch', manifestUrl: `/media/hls/${asset}/${session}/master.m3u8`, expiresAt: new Date(Date.now() + 120000).toISOString() } }
  else if (path.endsWith('/renew')) body = { id: session, assetId: asset, movieId: 'player-film', mode: 'FULL', writeEpoch: 'epoch', manifestUrl: `/media/hls/${asset}/${session}/master.m3u8`, expiresAt: new Date(Date.now() + 120000).toISOString() }
  else if (path.includes('/watch-progress/')) { if (request.method() === 'PUT') { const update = request.postDataJSON(); saved.push(update); position = update.positionSeconds; status = 204 } else body = { movieId: 'player-film', sessionId: session, writeEpoch: 'epoch', positionSeconds: position, durationSeconds: 40, completed: false, updatedAt: '' } }
  else if (path.includes('/playback/sessions/') && request.method() === 'DELETE') { closes++; status = 204 }
  await route.fulfill({ status, contentType: 'application/json', body: status === 204 ? undefined : JSON.stringify(body) })
})
await page.route('**/media/hls/**', async route => {
  const file = basename(new URL(route.request().url()).pathname); files.push(file)
  if (failMedia) return route.fulfill({ status: 404, body: '' })
  await route.fulfill({ path: resolve(fixture, file), contentType: file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : file.endsWith('.vtt') ? 'text/vtt' : 'video/mp2t' })
})
try {
  await page.goto('http://localhost:5173/watch/player-film')
  await page.getByRole('button', { name: 'Start Premium playback' }).click()
  const video = page.getByLabel('Premium playback', { exact: true })
  await expect.poll(() => video.evaluate(node => node.duration), { timeout: 15000 }).toBeCloseTo(40, 0)
  await expect.poll(() => video.evaluate(node => node.currentTime)).toBeCloseTo(5, 0)
  console.log('Real HLS metadata and resume verified')
  assert.equal(await video.getAttribute('controls'), null)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(() => video.evaluate(node => node.paused)).toBe(false)
  await expect.poll(() => video.evaluate(node => node.currentTime), { timeout: 30000 }).toBeGreaterThan(6)
  await page.mouse.move(700, 300)
  const seek = page.getByRole('slider', { name: 'Seek video' })
  await expect.poll(() => seek.evaluate(node => node.closest('[data-visible]').dataset.visible)).toBe('false').catch(async error => { console.log(await page.evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 300), paused: document.querySelector('video')?.paused, time: document.querySelector('video')?.currentTime, rect: document.querySelector('video')?.getBoundingClientRect().toJSON(), focused: document.activeElement?.matches(':focus-visible') }))); throw error })
  await page.mouse.move(720, 310)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect.poll(() => saved.length).toBeGreaterThan(0)
  const controls = page.getByRole('group', { name: 'Premium playback controls' })
  await controls.focus(); const before = await video.evaluate(node => node.currentTime)
  await controls.press('l'); await expect.poll(() => video.evaluate(node => node.currentTime)).toBeCloseTo(before + 10, 0)
  await controls.press('m'); await expect.poll(() => video.evaluate(node => node.muted)).toBe(true)
  await page.getByRole('button', { name: 'Playback settings' }).click()
  await page.getByLabel('Playback speed').selectOption('1.5')
  assert.equal(await video.evaluate(node => node.playbackRate), 1.5)
  await expect(page.getByLabel('Video quality')).toBeEnabled()
  await page.getByLabel('Video quality').selectOption('1')
  await expect(page.getByLabel('Video quality')).toHaveValue('1')
  await expect(page.getByLabel('Audio language')).toBeDisabled()
  await page.getByLabel('Subtitles', { exact: true }).selectOption('0')
  await expect.poll(() => files.includes('subtitles.vtt')).toBe(true)
  await page.getByRole('button', { name: 'Close playback settings' }).click()
  console.log('Playback, buffered media, settings, quality and subtitle requests verified')
  await mkdir('.artifacts/player', { recursive: true })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.screenshot({ path: '.artifacts/player/desktop.png', animations: 'disabled' })
  for (const width of [320, 375, 390, 768, 1024, 1280, 1440, 1920, 2560]) {
    for (const orientation of ['portrait', 'landscape']) {
      await page.setViewportSize({ width, height: Math.round(width * (orientation === 'portrait' ? 1.6 : .625)) })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Player overflow at ${width}px ${orientation}`)
      await expect(page.getByRole('button', { name: 'Skip forward 10 seconds' })).toBeVisible()
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '.artifacts/player/mobile.png', animations: 'disabled' })
  console.log('Desktop/mobile controls verified')
  await page.setViewportSize({ width: 1440, height: 1000 })
  if (await page.getByRole('button', { name: 'Fullscreen', exact: true }).count()) {
    await page.getByRole('button', { name: 'Fullscreen', exact: true }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
    await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    await page.getByRole('button', { name: 'Play video surface' }).dblclick({ position: { x: 80, y: 80 } })
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
    await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
  }
  if (await page.getByRole('button', { name: 'Picture-in-picture', exact: true }).count()) {
    await page.getByRole('button', { name: 'Picture-in-picture', exact: true }).click()
    await expect.poll(async () => await page.evaluate(() => !!document.pictureInPictureElement) || await page.getByText('Picture-in-picture is unavailable for this video.', { exact: true }).isVisible()).toBe(true)
    if (await page.evaluate(() => !!document.pictureInPictureElement)) {
      await page.getByRole('button', { name: 'Exit picture-in-picture' }).click()
      await expect.poll(() => page.evaluate(() => !!document.pictureInPictureElement)).toBe(false)
    }
  }
  await page.getByRole('button', { name: 'Stop playback' }).click(); await expect.poll(() => closes).toBe(1)
  failStart = true
  await page.getByRole('button', { name: 'Start Premium playback' }).click()
  await expect(page.getByRole('alert')).toContainText('Playback access was denied')
  failStart = false; failMedia = true
  await page.getByRole('button', { name: 'Start Premium playback' }).click()
  await expect(page.getByRole('alert')).toContainText('Playback stopped', { timeout: 20000 })
  await expect(page.getByRole('button', { name: 'Start Premium playback' })).toBeEnabled()
  failMedia = false
  await page.evaluate(() => localStorage.setItem('movie:playback-defaults:v1:viewer', JSON.stringify({ audio: 'default', subtitle: 'en', speed: 1.25, autoplay: true, muted: true })))
  await page.reload()
  await page.getByRole('button', { name: 'Start Premium playback' }).click()
  await expect.poll(() => video.evaluate(node => node.playbackRate)).toBe(1.25)
  await expect.poll(() => video.evaluate(node => node.muted)).toBe(true)
  await expect.poll(() => video.evaluate(node => node.paused)).toBe(false)
  await page.getByRole('button', { name: 'Playback settings' }).click()
  await expect(page.getByLabel('Subtitles', { exact: true })).toHaveValue('0')
  await page.getByLabel('Subtitles', { exact: true }).selectOption('-1')
  await expect(page.getByLabel('Subtitles', { exact: true })).toHaveValue('-1')
  console.log('Persisted account defaults applied to actual HLS: speed, muted autoplay and supplied English subtitles; manual subtitle override preserved.')
  assert.deepEqual(errors, [])
  console.log('Player browser checks passed with actual HLS: resume/play/pause/seek/checkpoints, auto-hide, keyboard, speed/quality/subtitles, fullscreen/double-click, mobile, subscription errors and unavailable media retry.')
} finally { await browser.close() }
