import { afterEach, expect, it, vi } from 'vitest'
import { catalog } from './catalog'

afterEach(() => vi.unstubAllGlobals())

it('rejects malformed ranking payloads so they cannot crash the home page', async () => {
  vi.stubGlobal('location', new URL('https://movies.example.com'))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [], nextCursor: null }))))
  await expect(catalog.rankings(new AbortController().signal)).rejects.toMatchObject({ status: 502 })
})

it('loads public films through ngrok without sending account cookies', async () => {
  vi.stubGlobal('location', new URL('https://disloyal-victory-sphere.ngrok-free.dev'))
  const fetcher = vi.fn(async (_url: string, init: RequestInit) =>
    new Response(new Headers(init.headers).has('ngrok-skip-browser-warning')
      ? JSON.stringify({ items: [], nextCursor: null }) : '<html>ERR_NGROK_6024</html>'))
  vi.stubGlobal('fetch', fetcher)
  await expect(catalog.movies(new AbortController().signal)).resolves.toEqual({ items: [], nextCursor: null })
  expect(fetcher).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ credentials: 'omit' }))
})

it('does not add the ngrok header on ordinary hosts', async () => {
  vi.stubGlobal('location', new URL('https://movies.example.com'))
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ items: [], nextCursor: null })))
  vi.stubGlobal('fetch', fetcher)
  await catalog.movies(new AbortController().signal)
  expect(fetcher).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: { Accept: 'application/json' } }))
})

it('retries a temporarily unavailable catalog read', async () => {
  vi.stubGlobal('location', new URL('https://movies.example.com'))
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response('{}', { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ items: [], nextCursor: null })))
  vi.stubGlobal('fetch', fetcher)
  await expect(catalog.movies(new AbortController().signal)).resolves.toEqual({ items: [], nextCursor: null })
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('bounds retries when the catalog stays unavailable', async () => {
  vi.stubGlobal('location', new URL('https://movies.example.com'))
  const fetcher = vi.fn(async () => new Response('{}', { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  await expect(catalog.movies(new AbortController().signal)).rejects.toMatchObject({ status: 503 })
  expect(fetcher).toHaveBeenCalledTimes(3)
})
