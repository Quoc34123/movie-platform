import { expect, it, vi } from 'vitest'
import { IdentityClient } from './identity'
it('searches and previews through authenticated application endpoints and imports without write replay', async () => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ token: 'login-csrf', headerName: 'X-CSRF-TOKEN' })).mockResolvedValueOnce(reply({ accessToken: 'access', tokenType: 'Bearer', expiresIn: 60 })).mockResolvedValueOnce(reply({ items: [], page: 2, totalPages: 3 })).mockResolvedValueOnce(reply({ movie: { tmdbId: 45745 }, importedMovieId: null })).mockResolvedValueOnce(reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' })).mockResolvedValueOnce(reply({ detail: 'Expired' }, 401))
  const client = new IdentityClient(fetcher)
  await client.login('admin@example.test', 'password')
  fetcher.mockClear()
  const signal = new AbortController().signal
  await client.tmdbSearch('Sintel', 2, signal)
  await client.tmdbMovie(45745, signal)
  await expect(client.tmdbImport(45745)).rejects.toMatchObject({ status: 401 })
  expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/v1/admin/tmdb/movies?q=Sintel&page=2', '/api/v1/admin/tmdb/movies/45745', '/api/v1/auth/csrf', '/api/v1/admin/tmdb/movies/45745/import'])
  expect(fetcher.mock.calls[3][1]).toMatchObject({ method: 'POST', headers: { 'X-CSRF-TOKEN': 'csrf' } })
  expect(fetcher.mock.calls[3][1]?.body).toBeUndefined()
})
