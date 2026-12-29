import { afterEach, expect, it, vi } from 'vitest'
import { catalog, contentKind } from './catalog'
import { series } from './series'
afterEach(() => vi.unstubAllGlobals())
it('preserves series kinds and defaults old movie fixtures', () => {
  expect(contentKind({ contentType: 'SERIES' })).toBe('series')
  expect(contentKind({})).toBe('movie')
})
it('requests real series lists and encoded public episode context without account cookies', async () => {
  vi.stubGlobal('location', new URL('https://movies.example.test'))
  const fetcher = vi.fn(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetcher)
  const signal = new AbortController().signal
  await catalog.movies(signal, undefined, undefined, 'SERIES')
  expect(fetcher).toHaveBeenLastCalledWith('/api/v1/movies?limit=20&contentType=SERIES', expect.objectContaining({ credentials: 'omit' }))
  await series.context('episode/id', signal)
  expect(fetcher).toHaveBeenLastCalledWith('/api/v1/movies/episode%2Fid/episode-context', expect.objectContaining({ credentials: 'omit' }))
})
