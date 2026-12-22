export type MediaKind = 'FULL' | 'TRAILER'
export type MediaAsset = {
  id: string; movieId: string; state: string; bytes: number; contentType: string
  expiresAt: string; createdAt: string; kind?: MediaKind; fileName?: string | null; uploadedAt?: string | null; uploadMode?: 'SINGLE' | 'MULTIPART'
}
export type MediaQuery = { limit?: number; before?: string; q?: string; kind?: string; state?: string; movieId?: string }
export type MediaPage = { items: MediaAsset[]; nextCursor: string | null }
export type UploadGrant = { asset: MediaAsset; uploadUrl: string; headers: Record<string, string> }
export type MediaPreviewGrant = { manifestUrl: string; expiresAt: string }
export const MAX_SOURCE_BYTES = 1_073_741_824
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function validateSource(file: File) {
  if (file.type !== 'video/mp4' || file.size < 1 || file.size > MAX_SOURCE_BYTES) {
    throw new Error('Choose an MP4 file between 1 byte and 1 GiB.')
  }
}

export async function uploadSource(grant: UploadGrant, file: File, signal: AbortSignal, fetcher: typeof fetch = fetch) {
  validateSource(file)
  if (grant.asset.bytes !== file.size || grant.asset.contentType !== file.type || grant.asset.state !== 'pending_upload'
    || !(Date.parse(grant.asset.expiresAt) > Date.now())) throw new Error('Upload grant is expired or does not match this file. Start a new upload.')
  const url = new URL(grant.uploadUrl)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid upload destination.')
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(grant.headers)) {
    if (name.toLowerCase() === 'content-length' || name.toLowerCase() === 'host') continue
    if (!['content-type', 'if-none-match', 'x-amz-checksum-sha256'].includes(name.toLowerCase())) throw new Error('Unsupported upload header.')
    headers[name.toLowerCase()] = value
  }
  if (headers['content-type'] !== file.type || headers['if-none-match'] !== '*') throw new Error('Invalid signed upload headers.')
  try {
    const response = await fetcher(url.href, { method: 'PUT', headers, body: file, signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
    if (!response.ok) throw new Error('Storage denied upload')
  } catch {
    if (signal.aborted) throw new Error('Upload stopped. Check the asset before starting another upload.')
    throw new Error('Upload could not be confirmed. Check the asset before starting another upload.')
  }
}
