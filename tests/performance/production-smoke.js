import http from 'k6/http'
import { check, sleep } from 'k6'

const base = __ENV.BASE_URL
const vus = Number(__ENV.VUS)
const duration = __ENV.DURATION
if (!base || !base.startsWith('https://') || !Number.isInteger(vus) || vus < 1 || vus > 50 || !/^\d+[smh]$/.test(duration || '')) {
  throw new Error('Set HTTPS BASE_URL, VUS=1..50 and DURATION (for example 5m) explicitly')
}

export const options = {
  vus,
  duration,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
  },
}

const routes = ['/api/v1/health', '/api/v1/auth/csrf', '/api/v1/genres?limit=50', '/api/v1/movies?limit=20']

export default function () {
  const route = routes[(__VU + __ITER) % routes.length]
  const response = http.get(base + route, { tags: { route }, timeout: '20s' })
  check(response, { 'HTTP 200': result => result.status === 200 })
  sleep(1)
}
