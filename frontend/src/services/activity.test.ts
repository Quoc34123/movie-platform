import { expect, it, vi } from 'vitest'
import { IdentityClient } from './identity'

it('sends authenticated CSRF-protected PUT/DELETE and encodes the keyset cursor', async () => {
  const reply = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status })
  const page = { items: [], nextCursor: null }
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
    .mockResolvedValueOnce(reply({ accessToken: 'access' }))
    .mockResolvedValueOnce(reply(null, 204)).mockResolvedValueOnce(reply(page)).mockResolvedValueOnce(reply(null, 204))
  const client = new IdentityClient(fetcher)
  await client.refresh()
  await client.saveMovie('profile', 'movie')
  expect(await client.myList('profile', 'timestamp|uuid')).toEqual(page)
  await client.removeMovie('profile', 'movie')
  expect(fetcher).toHaveBeenNthCalledWith(3, '/api/v1/profiles/profile/my-list/movie', expect.objectContaining({ method: 'PUT', credentials: 'same-origin', headers: { Authorization: 'Bearer access', 'X-CSRF-TOKEN': 'csrf' } }))
  expect(fetcher).toHaveBeenNthCalledWith(4, '/api/v1/profiles/profile/my-list?limit=20&before=timestamp%7Cuuid', expect.objectContaining({ cache: 'no-store' }))
  expect(fetcher).toHaveBeenNthCalledWith(5, '/api/v1/profiles/profile/my-list/movie', expect.objectContaining({ method: 'DELETE', headers: { Authorization: 'Bearer access', 'X-CSRF-TOKEN': 'csrf' } }))
})
