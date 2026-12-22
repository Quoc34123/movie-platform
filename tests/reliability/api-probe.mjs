import { performance } from 'node:perf_hooks'
import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

const base = process.env.PROBE_BASE || 'http://localhost:8082'
const count = Number(process.env.PROBE_COUNT || 30)
const concurrency = Number(process.env.PROBE_CONCURRENCY || 1)
const scenario = process.env.PROBE_SCENARIO || 'mixed'
const output = process.env.PROBE_OUTPUT
if (!Number.isInteger(count) || count < 1 || count > 1000 || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 50) throw new Error('Invalid probe size')

const paths = scenario === 'mixed'
  ? ['/api/v1/health', '/api/v1/auth/csrf', '/api/v1/genres?limit=50', '/api/v1/movies?limit=20']
  : [scenario === 'refresh' ? '/api/v1/auth/refresh' : scenario.startsWith('/') ? scenario : `/api/v1/${scenario}`]
const rows = Array(count)
let next = 0
async function worker() {
  while (next < count) {
    const index = next++
    const path = paths[index % paths.length]
    const requestId = `reliability-${Date.now()}-${index}`
    const started = performance.now()
    try {
      let request = { headers: { 'X-Request-ID': requestId }, cache: 'no-store', signal: AbortSignal.timeout(20000) }
      if (scenario === 'refresh') {
        const csrf = await fetch(new URL('/api/v1/auth/csrf', base), request)
        if (!csrf.ok) {
          rows[index] = { path: '/api/v1/auth/csrf', status: csrf.status, ms: Math.round(performance.now() - started), requestId: csrf.headers.get('x-request-id') || requestId }
          continue
        }
        const grant = await csrf.json()
        request = { ...request, method: 'POST', headers: { ...request.headers, [grant.headerName]: grant.token, Cookie: csrf.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ') } }
      }
      const response = await fetch(new URL(path, base), request)
      const body = await response.text()
      let problem
      if (response.status >= 500) { try { problem = JSON.parse(body) } catch { /* Nginx errors may be HTML. */ } }
      rows[index] = { path, status: response.status, ms: Math.round(performance.now() - started), requestId: response.headers.get('x-request-id') || requestId,
        ...(response.status >= 500 ? { code: problem?.code, problemIdMatches: problem?.requestId === requestId, cacheControl: response.headers.get('cache-control') } : {}) }
    } catch (error) {
      rows[index] = { path, status: 'transport', ms: Math.round(performance.now() - started), requestId, error: error.name }
    }
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, count) }, worker))
const ordered = [...rows].sort((a, b) => a.ms - b.ms)
const statuses = Object.fromEntries([...new Set(rows.map(row => row.status))].map(status => [status, rows.filter(row => row.status === status).length]))
const expectedStatus = scenario === 'refresh' ? 401 : 200
const failures = rows.filter(row => row.status !== expectedStatus)
const result = { base, scenario, count, concurrency, statuses, p50Ms: ordered[Math.floor(count * .5)].ms, p95Ms: ordered[Math.min(count - 1, Math.floor(count * .95))].ms, maxMs: ordered.at(-1).ms, failures: failures.slice(0, 5) }
if (output) { await mkdir(dirname(output), { recursive: true }); await writeFile(output, JSON.stringify({ ...result, rows }, null, 2)) }
console.log(JSON.stringify(result))
if (process.env.PROBE_EXPECT_NO_502 === '1' && rows.some(row => row.status === 502)) process.exitCode = 1
if (process.env.PROBE_EXPECT_SAFE_503 === '1' && rows.some(row => row.status === 503 && (row.code !== 'SERVICE_UNAVAILABLE' || !row.problemIdMatches || row.cacheControl !== 'no-store'))) process.exitCode = 1
