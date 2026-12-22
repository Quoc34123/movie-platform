import { afterEach, expect, it, vi } from 'vitest'
import { fingerprintSource, uploadMultipart, MULTIPART_PART_BYTES, type MultipartGrant } from './multipart'
import { IdentityClient } from './identity'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const size = 16_777_216
function fixture(count = 5): { file: File; grant: MultipartGrant } {
  const file = new File([new Uint8Array(size * (count - 1) + 7)], 'Film.mp4', { type: 'video/mp4' })
  return { file, grant: { asset: { id: 'asset', movieId: 'movie', bytes: file.size, state: 'pending_upload', contentType: 'video/mp4', expiresAt: '2099-01-01', createdAt: '2026-12-22' }, partSize: size, parts: Array.from({ length: count }, (_, i) => ({ partNumber: i + 1, bytes: Math.min(size, file.size - i * size), uploaded: false, uploadUrl: `https://storage.test/${i + 1}`, headers: { 'content-length': String(Math.min(size, file.size - i * size)) } })) } }
}
it('fingerprints sequential bounded slices and hashes their raw digests', async () => {
  const { file } = fixture(2)
  const originalSlice = file.slice.bind(file)
  const reads: number[] = []
  vi.spyOn(file, 'arrayBuffer').mockRejectedValue(new Error('Whole file must not be buffered'))
  vi.spyOn(file, 'slice').mockImplementation((start, end) => { reads.push((end ?? file.size) - (start ?? 0)); return originalSlice(start, end) })
  // Independently derived with Python hashlib for 16 MiB zeros followed by seven zeros.
  expect(await fingerprintSource(file, new AbortController().signal)).toBe('678b59c61fb86b84285f5dc1735973fad2750718ed19b0c04eb86239ede5cd63')
  expect(reads).toEqual([size, 7]); expect(MULTIPART_PART_BYTES).toBe(size)
})
it('explains unavailable browser fingerprint support and rejects oversized files before reading', async () => {
  const file = new File(['video'], 'Film.mp4', { type: 'video/mp4' })
  const read = vi.spyOn(file, 'slice')
  Object.defineProperty(file, 'size', { configurable: true, value: 1_073_741_825 })
  await expect(fingerprintSource(file, new AbortController().signal)).rejects.toThrow('1 GiB')
  expect(read).not.toHaveBeenCalled()
  Object.defineProperty(file, 'size', { value: 5 })
  vi.stubGlobal('crypto', {})
  await expect(fingerprintSource(file, new AbortController().signal)).rejects.toThrow('secure browser connection')
  expect(read).not.toHaveBeenCalled()
})
it('uploads exact missing slices with three workers and acknowledged byte progress', async () => {
  const { file, grant } = fixture()
  grant.parts[0] = { ...grant.parts[0], uploaded: true, uploadUrl: null }
  let active = 0, peak = 0
  const pending: (() => void)[] = [], progress: number[] = [], bodies: number[] = []
  const fetcher = vi.fn<typeof fetch>(async (_url, options) => { active++; peak = Math.max(peak, active); bodies.push((options!.body as Blob).size); await new Promise<void>(resolve => pending.push(resolve)); active--; return new Response(null, { status: 200 }) })
  const transfer = uploadMultipart(grant, file, new AbortController().signal, value => progress.push(value), fetcher)
  await vi.waitFor(() => expect(pending).toHaveLength(3))
  expect(progress).toEqual([size]); expect(peak).toBe(3)
  pending.shift()!(); await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4))
  pending.splice(0).forEach(resolve => resolve()); await transfer
  expect(bodies).toEqual([size, size, size, 7]); expect(progress.at(-1)).toBe(file.size)
  expect(fetcher.mock.calls.every(([, options]) => options?.credentials === 'omit' && options.redirect === 'error' && options.referrerPolicy === 'no-referrer' && !(options.headers as Record<string, string>)['content-length'])).toBe(true)
})
it('retries transient failures at most three times and never retries permanent rejection', async () => {
  vi.useFakeTimers()
  const { file, grant } = fixture(1), progress = vi.fn()
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }))
  const transfer = uploadMultipart(grant, file, new AbortController().signal, progress, fetcher)
  const failure = expect(transfer).rejects.toThrow('could not be confirmed')
  await vi.runAllTimersAsync(); await failure
  expect(fetcher).toHaveBeenCalledTimes(3); expect(progress).toHaveBeenCalledTimes(1)
  fetcher.mockClear().mockResolvedValue(new Response(null, { status: 403 }))
  await expect(uploadMultipart(grant, file, new AbortController().signal, progress, fetcher)).rejects.toThrow()
  expect(fetcher).toHaveBeenCalledTimes(1)
})
it('aborts and drains other workers after permanent failure before rejecting', async () => {
  const { file, grant } = fixture()
  const drains: (() => void)[] = []
  let failed = false
  const fetcher = vi.fn<typeof fetch>(async (url, options) => {
    if (String(url).endsWith('/1')) return new Response(null, { status: 403 })
    await new Promise<void>(resolve => { options!.signal!.addEventListener('abort', () => { drains.push(resolve) }) })
    throw new DOMException('Aborted', 'AbortError')
  })
  const transfer = uploadMultipart(grant, file, new AbortController().signal, () => {}, fetcher).catch(() => { failed = true })
  await vi.waitFor(() => expect(drains).toHaveLength(2))
  expect(failed).toBe(false); drains.forEach(resolve => resolve()); await transfer
  expect(fetcher).toHaveBeenCalledTimes(3)
})
it('cancels retry backoff without submitting another part request', async () => {
  vi.useFakeTimers()
  const { file, grant } = fixture(1), abort = new AbortController()
  const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Network failed'))
  const transfer = uploadMultipart(grant, file, abort.signal, () => {}, fetcher)
  const failure = expect(transfer).rejects.toThrow('stopped')
  await vi.advanceTimersByTimeAsync(1); abort.abort(); await failure
  await vi.runAllTimersAsync(); expect(fetcher).toHaveBeenCalledTimes(1)
})
it('rejects malformed grants and unsafe storage headers before any request', async () => {
  const { file, grant } = fixture(1), fetcher = vi.fn<typeof fetch>()
  for (const part of [{ ...grant.parts[0], bytes: 8 }, { ...grant.parts[0], partNumber: 2 }, { ...grant.parts[0], headers: { Authorization: 'Bearer secret' } }, { ...grant.parts[0], uploadUrl: 'https://user:pass@storage.test/key' }]) {
    await expect(uploadMultipart({ ...grant, parts: [part] }, file, new AbortController().signal, () => {}, fetcher)).rejects.toThrow()
  }
  expect(fetcher).not.toHaveBeenCalled()
})
it('uses CSRF-protected multipart routes and no-body completion', async () => {
  const { grant } = fixture(1), fingerprint = 'a'.repeat(64)
  const fetcher = vi.fn<typeof fetch>(async url => String(url).endsWith('/csrf') ? Response.json({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }) : Response.json(grant))
  const client = new IdentityClient(fetcher)
  await client.mediaMultipartUpload('movie', 7, 'TRAILER', 'Film.mp4', fingerprint)
  await client.mediaMultipartSession('asset', fingerprint)
  await client.mediaMultipartComplete('asset')
  expect(fetcher).toHaveBeenNthCalledWith(2, '/api/v1/admin/media/uploads/multipart', expect.objectContaining({ method: 'POST', body: JSON.stringify({ movieId: 'movie', bytes: 7, contentType: 'video/mp4', kind: 'TRAILER', fileName: 'Film.mp4', sourceFingerprint: fingerprint }), headers: expect.objectContaining({ 'X-CSRF-TOKEN': 'csrf' }) }))
  expect(fetcher).toHaveBeenNthCalledWith(3, '/api/v1/admin/media/assets/asset/multipart', expect.objectContaining({ body: JSON.stringify({ sourceFingerprint: fingerprint }) }))
  expect(fetcher.mock.calls[3][1]).not.toHaveProperty('body')
})
it('refreshes an expired bearer after definitive 401 and creates once with the new bearer', async () => {
  const { grant } = fixture(1)
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
    .mockResolvedValueOnce(Response.json({ accessToken: 'old' }))
    .mockResolvedValueOnce(Response.json({ detail: 'Unauthorized' }, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ accessToken: 'new' }))
    .mockResolvedValueOnce(Response.json(grant, { status: 201 }))
  const client = new IdentityClient(fetcher)
  await client.refresh()
  await expect(client.mediaMultipartUpload('movie', 7, 'FULL', 'Film.mp4', 'a'.repeat(64))).resolves.toEqual(grant)
  expect(fetcher).toHaveBeenCalledTimes(5)
  expect(fetcher).toHaveBeenNthCalledWith(3, '/api/v1/admin/media/uploads/multipart', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer old' }) }))
  expect(fetcher).toHaveBeenNthCalledWith(4, '/api/v1/auth/refresh', expect.objectContaining({ method: 'POST' }))
  expect(fetcher).toHaveBeenNthCalledWith(5, '/api/v1/admin/media/uploads/multipart', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer new' }) }))
})
it.each(['server error', 'lost response'] as const)('does not refresh or replay authenticated multipart creation after %s', async failure => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
    .mockResolvedValueOnce(Response.json({ accessToken: 'old' }))
  if (failure === 'server error') fetcher.mockResolvedValueOnce(Response.json({ detail: 'Server error' }, { status: 500 }))
  else fetcher.mockRejectedValueOnce(new TypeError('Lost response'))
  const client = new IdentityClient(fetcher)
  await client.refresh()
  await expect(client.mediaMultipartUpload('movie', 7, 'FULL', 'Film.mp4', 'a'.repeat(64))).rejects.toThrow(failure === 'server error' ? 'Server error' : 'Lost response')
  expect(fetcher).toHaveBeenCalledTimes(3)
})
