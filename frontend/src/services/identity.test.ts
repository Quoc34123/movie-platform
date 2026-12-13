import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IdentityClient } from './identity'

function reply(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('IdentityClient', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('sends the movie contract with CSRF and never replays a rejected creation', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ accessToken: 'admin-access' }))
      .mockResolvedValueOnce(reply({ token: 'csrf-after-login', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({}, 401))
    const client = new IdentityClient(fetcher)
    await client.login('admin@example.test', 'fixture-password')
    const input = { title: 'Movie', synopsis: '', releaseYear: null, genreIds: [], published: false }
    await expect(client.adminCreateMovie(input)).rejects.toMatchObject({ status: 401 })
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(fetcher).toHaveBeenLastCalledWith('/api/v1/admin/movies', expect.objectContaining({ method: 'POST', credentials: 'same-origin', cache: 'no-store', body: JSON.stringify(input), headers: expect.objectContaining({ Authorization: 'Bearer admin-access', 'X-CSRF-TOKEN': 'csrf-after-login' }) }))
  })

  it('shares one token refresh across simultaneous expired admin reads', async () => {
    let refreshes = 0
    let release = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })
    const fetcher = vi.fn<typeof fetch>(async (url, options) => {
      if (String(url).endsWith('/csrf')) return reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' })
      if (String(url).endsWith('/login')) return reply({ accessToken: 'old-access' })
      if (String(url).endsWith('/refresh')) {
        // Spring rejects an expired bearer before reaching a permitAll controller.
        if ((options?.headers as Record<string, string>)?.Authorization) return reply({}, 401)
        refreshes++; await gate; return reply({ accessToken: 'new-access' })
      }
      return (options?.headers as Record<string, string>)?.Authorization === 'Bearer new-access' ? reply({ items: [], nextCursor: null }) : reply({}, 401)
    })
    const client = new IdentityClient(fetcher)
    await client.login('admin@example.test', 'fixture-password')
    const reads = Promise.all([client.adminMovies(), client.adminGenres()])
    await vi.waitFor(() => expect(refreshes).toBeGreaterThan(0))
    release()
    await reads
    expect(refreshes).toBe(1)
  })

  it('sends a password change once, clears identity on success and never refresh-retries failures', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ accessToken: 'access' }))
      .mockResolvedValueOnce(reply({ token: 'new-csrf', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply(null, 204))
    const client = new IdentityClient(fetcher)
    await client.login('viewer@example.test', 'current-password')
    await client.changePassword('current-password', 'replacement-password')
    expect(client.hasAccess()).toBe(false)
    expect(fetcher).toHaveBeenNthCalledWith(4, '/api/v1/auth/password/change', expect.objectContaining({ method: 'POST', body: JSON.stringify({ currentPassword: 'current-password', newPassword: 'replacement-password' }) }))
    fetcher.mockResolvedValueOnce(reply({ token: 'csrf2', headerName: 'X-CSRF-TOKEN' })).mockResolvedValueOnce(reply({ detail: 'Unauthorized' }, 401))
    await expect(client.changePassword('old', 'new')).rejects.toThrow('Unauthorized')
    expect(fetcher).toHaveBeenCalledTimes(6)
  })

  it.each([
    ['register', (client: IdentityClient) => client.register('viewer@example.test', 'fixture-password', 'Viewer')],
    ['login', (client: IdentityClient) => client.login('viewer@example.test', 'fixture-password')],
    ['refresh', (client: IdentityClient) => client.refresh()],
    ['logout', (client: IdentityClient) => client.logout()],
    ['verification/resend', (client: IdentityClient) => client.resendVerification('viewer@example.test')],
    ['verification/confirm', (client: IdentityClient) => client.confirmEmail('fixture-token')],
    ['password/forgot', (client: IdentityClient) => client.forgotPassword('viewer@example.test')],
    ['password/reset', (client: IdentityClient) => client.resetPassword('fixture-token', 'fixture-password')],
  ] as const)('does not attach an existing bearer to public auth/%s', async (path, call) => {
    const fetcher = vi.fn<typeof fetch>(async (url, options) => {
      if (String(url).endsWith('/csrf')) return reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' })
      if ((options?.headers as Record<string, string>)?.Authorization) return reply({}, 401)
      return reply({ accessToken: 'existing-access' })
    })
    const client = new IdentityClient(fetcher)
    await client.login('viewer@example.test', 'fixture-password')
    await call(client)
    expect(fetcher).toHaveBeenLastCalledWith(`/api/v1/auth/${path}`, expect.objectContaining({
      credentials: 'same-origin', headers: expect.objectContaining({ 'X-CSRF-TOKEN': 'csrf' }),
    }))
    expect(fetcher.mock.calls.at(-1)?.[1]?.headers).not.toHaveProperty('Authorization')
  })

  it('calls the transport without binding the IdentityClient as its receiver', async () => {
    const fetcher: typeof fetch = async function (this: unknown) {
      if (this !== undefined) throw new TypeError('Illegal invocation')
      return reply({ available: true, plan: 'Premium' })
    }
    await expect(new IdentityClient(fetcher).billingPlans()).resolves.toEqual({ available: true, plan: 'Premium' })
  })

  it('obtains masked CSRF and sends it with login, then keeps bearer only in memory', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ token: 'masked', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ accessToken: 'access', expiresIn: 600, tokenType: 'Bearer' }))
      .mockResolvedValueOnce(reply({ id: 'a', email: 'a@example.com', role: 'VIEWER', emailVerified: false, profiles: [] }))
    const client = new IdentityClient(fetcher)

    await client.login('a@example.com', 'password')
    await client.me()

    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/v1/auth/csrf', expect.objectContaining({ credentials: 'same-origin' }))
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/auth/login', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ email: 'a@example.com', password: 'password' }),
      headers: expect.objectContaining({ 'X-CSRF-TOKEN': 'masked' }),
    }))
    expect(fetcher).toHaveBeenNthCalledWith(3, '/api/v1/auth/me', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer access' }),
    }))
    expect(JSON.stringify(client)).not.toContain('access')
  })

  it('refreshes using cookie and CSRF, then clears access after logout', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ token: 'csrf1', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ accessToken: 'new-access', expiresIn: 600, tokenType: 'Bearer' }))
      .mockResolvedValueOnce(reply(null, 204))
    const client = new IdentityClient(fetcher)

    await client.refresh()
    await client.logout()

    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/auth/refresh', expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ 'X-CSRF-TOKEN': 'csrf1' }),
    }))
    expect(fetcher).toHaveBeenNthCalledWith(3, '/api/v1/auth/logout', expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ 'X-CSRF-TOKEN': 'csrf1' }),
    }))
    expect(client.hasAccess()).toBe(false)
  })

  it('reports safe API errors without reflecting submitted values', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ code: 'TOO_MANY_REQUESTS', detail: 'Too many requests.' }, 429))
    const client = new IdentityClient(fetcher)
    await expect(client.register('someone@example.com', 'password', 'Name')).rejects.toThrow('Too many requests.')
  })

  it('reacquires CSRF after login before mutating profiles', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ token: 'before', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ accessToken: 'access', expiresIn: 600, tokenType: 'Bearer' }))
      .mockResolvedValueOnce(reply({ token: 'after', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ id: 'p2', name: 'Kids' }, 201))
    const client = new IdentityClient(fetcher)
    await client.login('viewer@example.com', 'password')
    await client.createProfile('Kids')
    expect(fetcher).toHaveBeenNthCalledWith(4, '/api/v1/profiles', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer access', 'X-CSRF-TOKEN': 'after' }),
    }))
  })

  it('renews an expired access token once before retrying a protected read', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ accessToken: 'old', expiresIn: 600, tokenType: 'Bearer' }))
      .mockResolvedValueOnce(reply({ detail: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(reply({ token: 'csrf2', headerName: 'X-CSRF-TOKEN' }))
      .mockResolvedValueOnce(reply({ accessToken: 'new', expiresIn: 600, tokenType: 'Bearer' }))
      .mockResolvedValueOnce(reply({ id: 'a', email: 'viewer@example.com', role: 'VIEWER', emailVerified: true, profiles: [] }))
    const client = new IdentityClient(fetcher)
    await client.login('viewer@example.com', 'password')
    expect((await client.me()).id).toBe('a')
    expect(fetcher).toHaveBeenNthCalledWith(6, '/api/v1/auth/me', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer new' }),
    }))
  })
})
