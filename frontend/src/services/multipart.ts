import { validateSource, type MediaAsset } from './media'
export const MULTIPART_PART_BYTES = 16_777_216
export const MULTIPART_THRESHOLD_BYTES = 67_108_864
export type MultipartPart = { partNumber: number; bytes: number; uploaded: boolean; uploadUrl: string | null; headers: Record<string, string> }
export type MultipartGrant = { asset: MediaAsset; partSize: number; parts: MultipartPart[] }
export class SourceVerificationError extends Error {}
export async function fingerprintSource(file: File, signal: AbortSignal): Promise<string> {
  validateSource(file)
  if (typeof crypto === 'undefined' || !crypto.subtle) throw new SourceVerificationError('Source verification requires a secure browser connection (HTTPS or localhost).')
  const digests = new Uint8Array(Math.ceil(file.size / MULTIPART_PART_BYTES) * 32)
  for (let start = 0, index = 0; start < file.size; start += MULTIPART_PART_BYTES, index += 32) {
    signal.throwIfAborted()
    const slice = await file.slice(start, Math.min(file.size, start + MULTIPART_PART_BYTES)).arrayBuffer()
    signal.throwIfAborted()
    digests.set(new Uint8Array(await crypto.subtle.digest('SHA-256', slice)), index)
  }
  signal.throwIfAborted()
  const fingerprint = await crypto.subtle.digest('SHA-256', digests)
  signal.throwIfAborted()
  return Array.from(new Uint8Array(fingerprint), value => value.toString(16).padStart(2, '0')).join('')
}

function destination(part: MultipartPart) {
  if (!part.uploadUrl) throw new Error('Missing upload destination.')
  const url = new URL(part.uploadUrl)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid upload destination.')
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(part.headers)) {
    const lower = name.toLowerCase()
    if (lower === 'content-length') {
      if (value !== String(part.bytes)) throw new Error('Invalid signed part length.')
      continue
    }
    if (lower === 'host') continue
    if (!['content-type', 'x-amz-checksum-sha256'].includes(lower)) throw new Error('Unsupported upload header.')
    headers[lower] = value
  }
  return { url: url.href, headers }
}

function backoff(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, milliseconds)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function uploadMultipart(grant: MultipartGrant, file: File, signal: AbortSignal, progress: (bytes: number) => void, fetcher: typeof fetch = fetch): Promise<void> {
  validateSource(file)
  if (grant.asset.bytes !== file.size || grant.asset.contentType !== file.type || grant.asset.state !== 'pending_upload'
    || !(Date.parse(grant.asset.expiresAt) > Date.now()) || grant.partSize !== MULTIPART_PART_BYTES
    || grant.parts.length !== Math.ceil(file.size / MULTIPART_PART_BYTES)) throw new Error('Upload session is expired or does not match this file.')
  const parts = [...grant.parts].sort((a, b) => a.partNumber - b.partNumber)
  const missing = parts.flatMap((part, index) => {
    if (part.partNumber !== index + 1 || part.bytes !== Math.min(MULTIPART_PART_BYTES, file.size - index * MULTIPART_PART_BYTES)
      || typeof part.uploaded !== 'boolean' || (part.uploaded && part.uploadUrl !== null)) throw new Error('Invalid multipart upload session.')
    return part.uploaded ? [] : [{ ...part, ...destination(part) }]
  })
  signal.throwIfAborted()
  const transfer = new AbortController(), abort = () => transfer.abort()
  signal.addEventListener('abort', abort, { once: true })
  let acknowledged = parts.filter(part => part.uploaded).reduce((total, part) => total + part.bytes, 0), next = 0
  progress(acknowledged)
  async function worker() {
    try {
      while (next < missing.length) {
        transfer.signal.throwIfAborted()
        const part = missing[next++]
        const start = (part.partNumber - 1) * MULTIPART_PART_BYTES
        for (let attempt = 0; attempt < 3; attempt++) {
          transfer.signal.throwIfAborted()
          let retry = true
          try {
            const response = await fetcher(part.url, { method: 'PUT', headers: part.headers, body: file.slice(start, start + part.bytes), signal: transfer.signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
            if (response.ok) { transfer.signal.throwIfAborted(); acknowledged += part.bytes; progress(acknowledged); break }
            retry = [408, 429, 500, 502, 503, 504].includes(response.status)
            throw new Error('Storage rejected part')
          } catch (failure) {
            if (transfer.signal.aborted || !retry || attempt === 2) throw failure
            await backoff(250 * 2 ** attempt, transfer.signal)
          }
        }
      }
    } catch (failure) { transfer.abort(); throw failure }
  }
  try {
    const results = await Promise.allSettled(Array.from({ length: Math.min(3, missing.length) }, () => worker()))
    if (results.some(result => result.status === 'rejected') || signal.aborted) throw new Error('Transfer failed')
  } catch {
    throw new Error(signal.aborted ? 'Upload stopped. Resume this asset with the same source file.' : 'Upload could not be confirmed. Resume this asset with the same source file.')
  } finally { signal.removeEventListener('abort', abort) }
}
