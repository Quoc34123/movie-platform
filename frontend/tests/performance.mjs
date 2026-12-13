import { chromium } from '@playwright/test'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import os from 'node:os'

const phase = process.env.PERF_PHASE || 'baseline'
const base = process.env.PERF_URL || 'http://localhost:8080'
const runs = Number(process.env.PERF_RUNS || 3)
const output = `../.artifacts/performance/${phase}`
await mkdir(output, { recursive: true })
const assets = []
for (const name of await readdir('dist/assets')) {
  const path = `dist/assets/${name}`, info = await stat(path)
  if (!info.isFile()) continue
  const buffer = await readFile(path)
  assets.push({ name, bytes: buffer.length, gzipBytes: /\.(js|css)$/.test(name) ? gzipSync(buffer).length : undefined })
}
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-gpu'] })
const scenarios = [{ name: 'home', path: '/' }, { name: 'login', path: '/login' }, { name: 'movies', path: '/movies' }].filter(scenario => !process.env.PERF_SCENARIOS || process.env.PERF_SCENARIOS.split(',').includes(scenario.name))
const samples = process.env.PERF_RESUME === '1' ? JSON.parse(await readFile(`${output}/samples.json`, 'utf8')) : []
try {
  for (const scenario of scenarios) for (let run = 1; run <= runs; run++) {
    if (samples.some(sample => sample.scenario === scenario.name && sample.run === run)) continue
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'no-preference', serviceWorkers: 'block' })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.clearBrowserCache')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8, connectionType: 'cellular4g' })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await cdp.send('Performance.enable')
    const requests = new Map(), errors = []
    page.on('pageerror', error => errors.push(error.message))
    cdp.on('Network.requestWillBeSent', event => {
      const url = new URL(event.request.url)
      if (!['http:', 'https:'].includes(url.protocol)) return
      requests.set(event.requestId, { path: url.pathname, origin: url.origin === base ? 'application' : url.hostname, type: event.type, bytes: 0 })
    })
    cdp.on('Network.responseReceived', event => {
      const request = requests.get(event.requestId)
      if (request) Object.assign(request, { status: event.response.status, cached: !!(event.response.fromDiskCache || event.response.fromPrefetchCache), encoding: Object.entries(event.response.headers).find(([name]) => name.toLowerCase() === 'content-encoding')?.[1] || 'identity' })
    })
    cdp.on('Network.loadingFinished', event => { const request = requests.get(event.requestId); if (request) request.bytes = event.encodedDataLength })
    await page.addInitScript(() => {
      const data = { lcp: [], shifts: [], events: [], tasks: [], eventTimingSupported: PerformanceObserver.supportedEntryTypes.includes('event') }
      window.__performanceSample = data
      for (const [type, target, options] of [['largest-contentful-paint', 'lcp', {}], ['layout-shift', 'shifts', {}], ['event', 'events', { durationThreshold: 16 }], ['longtask', 'tasks', {}]]) {
        if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue
        new PerformanceObserver(list => { for (const entry of list.getEntries()) {
          if (target === 'lcp') data.lcp.push({ at: entry.startTime, size: entry.size, element: entry.element?.tagName, asset: entry.url ? new URL(entry.url).pathname : undefined })
          else if (target === 'shifts') data.shifts.push({ at: entry.startTime, value: entry.value, recentInput: entry.hadRecentInput, sources: entry.sources?.map(source => ({ element: source.node?.tagName, className: typeof source.node?.className === 'string' ? source.node.className : undefined, previous: source.previousRect.toJSON(), current: source.currentRect.toJSON() })) })
          else if (target === 'events') data.events.push({ duration: entry.duration, interactionId: entry.interactionId, name: entry.name })
          else data.tasks.push({ at: entry.startTime, duration: entry.duration })
        } }).observe({ type, buffered: true, ...options })
      }
    })
    try {
      await page.goto(base + scenario.path, { waitUntil: 'load', timeout: 90_000 })
      await page.locator('main h1').first().waitFor({ timeout: 60_000 })
      await page.waitForTimeout(2500)
      await page.waitForLoadState('networkidle', { timeout: 60_000 })
      const initialRequestIds = [...requests.keys()]
      if (scenario.name === 'login') {
        await page.getByLabel('Email address').click()
        await page.getByLabel('Email address').pressSequentially('perf@example.test', { delay: 40 })
      } else {
        await page.getByRole('button', { name: 'Open search', exact: true }).click()
        const input = page.getByRole('combobox', { name: 'Search films', exact: true })
        await input.pressSequentially('signal', { delay: 40 })
        await page.waitForTimeout(700)
        await page.keyboard.press('Escape')
      }
      await page.waitForTimeout(300)
      const observed = await page.evaluate(() => ({ ...window.__performanceSample, navigation: performance.getEntriesByType('navigation')[0]?.toJSON(), paints: performance.getEntriesByType('paint').map(entry => ({ name: entry.name, at: entry.startTime })) }))
      const metrics = (await cdp.send('Performance.getMetrics')).metrics
      // Resolve the initial cohort after interactions: CDP completion callbacks can
      // arrive after networkidle while the throttled renderer is busy.
      const initialRequests = initialRequestIds.map(id => ({ ...requests.get(id) }))
      const metric = name => metrics.find(value => value.name === name)?.value
      let cls = 0, windowValue = 0, start = 0, previous = 0
      for (const shift of observed.shifts.filter(shift => !shift.recentInput)) {
        if (shift.at - previous > 1000 || shift.at - start > 5000) { start = shift.at; windowValue = 0 }
        windowValue += shift.value; previous = shift.at; cls = Math.max(cls, windowValue)
      }
      const latency = observed.events.filter(event => event.interactionId > 0).map(event => event.duration)
      const sum = (items, predicate) => items.filter(predicate).reduce((total, item) => total + item.bytes, 0)
      const row = { scenario: scenario.name, run, lcpMs: observed.lcp.at(-1)?.at ?? null, lcpElement: observed.lcp.at(-1), fcpMs: observed.paints.find(paint => paint.name === 'first-contentful-paint')?.at ?? null, cls, interactionMaxMs: latency.length ? Math.max(...latency) : null, interactionNote: latency.length ? 'Observed scripted interaction maximum, not field INP' : 'No event above 16ms observation threshold; not an INP score', eventTimingSupported: observed.eventTimingSupported, scriptDurationMs: metric('ScriptDuration') * 1000, taskDurationMs: metric('TaskDuration') * 1000, longTaskCount: observed.tasks.length, longTaskExcessMs: observed.tasks.reduce((total, task) => total + Math.max(0, task.duration - 50), 0), ttfbMs: observed.navigation?.responseStart, loadMs: observed.navigation?.loadEventEnd, initialTransferBytes: sum(initialRequests, () => true), initialJsTransferBytes: sum(initialRequests, item => item.type === 'Script'), initialImageTransferBytes: sum(initialRequests, item => item.type === 'Image'), initialApiRequests: initialRequests.filter(item => item.path.startsWith('/api/')).length, initialRequests, sessionRequests: [...requests.values()], errors }
      row.layoutShifts = observed.shifts
      samples.push(row)
      if (run === 1) { await page.screenshot({ path: `${output}/${scenario.name}-mobile.png`, fullPage: true }) }
      await writeFile(`${output}/samples.json`, JSON.stringify(samples, null, 2))
      console.log(JSON.stringify({ phase, scenario: scenario.name, run, lcpMs: row.lcpMs, cls: row.cls, interactionMaxMs: row.interactionMaxMs, jsBytes: row.initialJsTransferBytes, errors: errors.length }))
    } finally { await context.close() }
  }
  const median = values => { const sorted = values.filter(value => value !== null && Number.isFinite(value)).sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null }
  const summary = scenarios.map(scenario => ({ scenario: scenario.name, runs, ...Object.fromEntries(['lcpMs', 'fcpMs', 'cls', 'interactionMaxMs', 'scriptDurationMs', 'taskDurationMs', 'longTaskExcessMs', 'initialTransferBytes', 'initialJsTransferBytes', 'initialImageTransferBytes', 'initialApiRequests'].map(key => [key, median(samples.filter(row => row.scenario === scenario.name).map(row => row[key]))])) }))
  await writeFile(`${output}/report.json`, JSON.stringify({ phase, browser: await browser.version(), cpu: os.cpus()[0]?.model, viewport: '390x844, DPR 2', cpuThrottling: 4, network: '150ms latency, 1.6Mbps download, 750Kbps upload; cold browser cache, normal HTTP cache enabled during session', limitations: 'Localhost shared Windows host; three anonymous synthetic sessions per route; no field p75 or Lighthouse/INP score. Transfer bytes from CDP encodedDataLength include protocol overhead. Timings are not comparable to real-user populations.', assets, summary }, null, 2))
  console.log(JSON.stringify(summary))
} finally { await browser.close() }
