import { expect, it, vi } from 'vitest'
import { IdentityClient } from './identity'
const response = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status })
it('reads private episode naming metadata without caching and encodes the episode ID', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({}))
  await new IdentityClient(fetcher).adminEpisodeContext('episode/a')
  expect(fetcher).toHaveBeenCalledWith('/api/v1/admin/movies/episode%2Fa/episode-context', expect.objectContaining({ method: 'GET', cache: 'no-store', credentials: 'same-origin' }))
})
it('requests series filtering from the server while preserving the admin page cursor', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({ items: [], nextCursor: null }))
  await new IdentityClient(fetcher).adminMovies('cursor/a', undefined, 'SERIES')
  expect(fetcher).toHaveBeenCalledWith('/api/v1/admin/movies?limit=50&before=cursor%2Fa&contentType=SERIES', expect.objectContaining({ method: 'GET', cache: 'no-store' }))
})
it('reads owned resume without caching and encodes both IDs', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({ seriesId: 'series', episodeId: null, positionSeconds: 0, progress: [] }))
  await new IdentityClient(fetcher).seriesResume('profile/a', 'series/b')
  expect(fetcher).toHaveBeenCalledWith('/api/v1/profiles/profile%2Fa/series/series%2Fb/resume', expect.objectContaining({ method: 'GET', cache: 'no-store', credentials: 'same-origin' }))
})
it('uses hierarchy endpoints and does not retry rejected episode writes', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ token: 'csrf', headerName: 'X-CSRF-TOKEN' })).mockResolvedValueOnce(response({}, 401))
  const input = { number: 1, title: 'Pilot', synopsis: '', releaseYear: null, published: false, poster: null }
  await expect(new IdentityClient(fetcher).adminCreateEpisode('season/a', input)).rejects.toMatchObject({ status: 401 })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(fetcher).toHaveBeenLastCalledWith('/api/v1/admin/seasons/season%2Fa/episodes', expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }))
})
it('routes season reads and season/episode updates and deletes through the encoded admin hierarchy', async () => {
  const fetcher = vi.fn<typeof fetch>(async url => String(url).endsWith('/csrf') ? response({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }) : response({}))
  const client = new IdentityClient(fetcher)
  await client.adminSeasons('series/a')
  await client.adminCreateSeason('series/a', { number: 1, title: 'First' })
  await client.adminReplaceSeason('season/a', { number: 2, title: 'Second' })
  await client.adminDeleteSeason('season/a')
  await client.adminReplaceEpisode('episode/a', { number: 1, title: 'Pilot', synopsis: '', releaseYear: null, poster: null, published: true })
  await client.adminDeleteEpisode('episode/a')
  expect(fetcher.mock.calls.filter(([url]) => !String(url).endsWith('/csrf')).map(([url, options]) => [url, options?.method])).toEqual([
    ['/api/v1/admin/movies/series%2Fa/seasons', 'GET'],
    ['/api/v1/admin/movies/series%2Fa/seasons', 'POST'],
    ['/api/v1/admin/seasons/season%2Fa', 'PUT'],
    ['/api/v1/admin/seasons/season%2Fa', 'DELETE'],
    ['/api/v1/admin/episodes/episode%2Fa', 'PUT'],
    ['/api/v1/admin/episodes/episode%2Fa', 'DELETE'],
  ])
})
