import { expect, it, vi } from 'vitest'
import { uploadSource, validateSource, type UploadGrant } from './media'
import { IdentityClient } from './identity'

const file = new File(['movie'], 'sample.mp4', { type: 'video/mp4' })
const grant: UploadGrant = {
  asset: { id: 'asset', movieId: 'movie', state: 'pending_upload', bytes: 5, contentType: 'video/mp4', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-12-10T00:00:00Z' },
  uploadUrl: 'https://storage.example.test/private?signature=secret',
  headers: { 'content-length': '5', 'content-type': 'video/mp4', 'if-none-match': '*' },
}

it('uploads a File with signed headers and no application credentials or forbidden Content-Length', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }))
  await uploadSource(grant, file, new AbortController().signal, fetcher)
  expect(fetcher).toHaveBeenCalledWith(grant.uploadUrl, expect.objectContaining({ method: 'PUT', body: file, credentials: 'omit', redirect: 'error', headers: { 'content-type': 'video/mp4', 'if-none-match': '*' } }))
})

it('rejects expired or mismatched grants before contacting storage', async () => {
  const fetcher = vi.fn<typeof fetch>()
  for (const asset of [{ ...grant.asset, expiresAt: '2000-01-01' }, { ...grant.asset, bytes: 6 }, { ...grant.asset, contentType: 'text/plain' }]) {
    await expect(uploadSource({ ...grant, asset }, file, new AbortController().signal, fetcher)).rejects.toThrow()
  }
  expect(fetcher).not.toHaveBeenCalled()
})

it('rejects empty, oversized and non-MP4 files', () => {
  expect(() => validateSource(new File([], 'empty.mp4', { type: 'video/mp4' }))).toThrow()
  expect(() => validateSource(new File(['text'], 'text.txt', { type: 'text/plain' }))).toThrow()
  const oversized = new File(['movie'], 'huge.mp4', { type: 'video/mp4' })
  Object.defineProperty(oversized, 'size', { value: 1_073_741_825 })
  expect(() => validateSource(oversized)).toThrow()
})

it('reports storage denial without reflecting a signed URL', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('secret', { status: 403 }))
  await expect(uploadSource(grant, file, new AbortController().signal, fetcher)).rejects.toThrow('Upload could not be confirmed. Check the asset before starting another upload.')
})

it('rejects unsafe destinations and unsupported signed headers before PUT', async () => {
  const fetcher = vi.fn<typeof fetch>()
  for (const changed of [{ uploadUrl: 'javascript:alert(1)' }, { uploadUrl: 'https://user:password@storage.test/key' }, { headers: { ...grant.headers, authorization: 'Bearer secret' } }]) {
    await expect(uploadSource({ ...grant, ...changed }, file, new AbortController().signal, fetcher)).rejects.toThrow()
  }
  expect(fetcher).not.toHaveBeenCalled()
})

it('uses bearer/CSRF for Media and refreshes expired access once', async () => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(reply({ token: 'csrf', headerName: 'X-CSRF-TOKEN' }))
    .mockResolvedValueOnce(reply({ accessToken: 'old' }))
    .mockResolvedValueOnce(reply({}, 401))
    .mockResolvedValueOnce(reply({ accessToken: 'new' }))
    .mockResolvedValueOnce(reply(grant))
    .mockResolvedValueOnce(reply(grant.asset))
    .mockResolvedValueOnce(reply(grant.asset))
    .mockResolvedValueOnce(reply({ manifestUrl: '/media/hls/a/b/master.m3u8', expiresAt: '2099-01-01' }))
  const client = new IdentityClient(fetcher)
  await client.refresh()
  await client.mediaUpload('movie', file.size)
  await client.mediaAsset('asset')
  await client.mediaComplete('asset')
  await client.mediaPreview('asset')
  expect(fetcher).toHaveBeenNthCalledWith(5, '/api/v1/admin/media/uploads', expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer new', 'X-CSRF-TOKEN': 'csrf' }), body: JSON.stringify({ movieId: 'movie', bytes: 5, contentType: 'video/mp4' }) }))
  expect(fetcher).toHaveBeenNthCalledWith(7, '/api/v1/admin/media/assets/asset/complete', expect.objectContaining({ method: 'POST' }))
  expect(fetcher).toHaveBeenNthCalledWith(8, '/api/v1/admin/media/assets/asset/preview', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }))
})
