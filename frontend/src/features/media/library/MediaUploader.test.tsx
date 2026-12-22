// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AdminContext } from '../../admin/useAdminData'
import { identity } from '../../../services/identity'
import * as media from '../../../services/media'
import * as multipart from '../../../services/multipart'
import { MediaUploader } from './MediaUploader'
import { stateLabel, validFile } from './mediaLibraryModel'
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const id = '11111111-1111-4111-8111-111111111111'
const asset = { id, movieId: id, state: 'pending_upload', bytes: 5, contentType: 'video/mp4', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-12-13T00:00:00Z' }
function form() {
  render(<AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><MediaUploader close={vi.fn()} changed={vi.fn()} /></AdminContext>)
  fireEvent.change(screen.getByLabelText('Movie UUID'), { target: { value: id } })
  fireEvent.change(screen.getByLabelText('Choose video file'), { target: { files: [new File(['video'], 'Film.mp4', { type: 'video/mp4' })] } })
  return screen.getByRole('button', { name: 'Upload source' }).closest('form')!
}
it('rejects unsupported sources, paths, oversized names and unknown status assumptions', () => {
  expect(() => validFile(new File(['x'], 'Subtitle.srt', { type: 'text/plain' }))).toThrow('MP4')
  expect(() => validFile(new File(['x'], '../Film.mp4', { type: 'video/mp4' }))).toThrow('file name')
  expect(() => validFile(new File(['x'], 'x'.repeat(256), { type: 'video/mp4' }))).toThrow('file name')
  expect(stateLabel('future_state')).toBe('Unknown')
})
it('blocks duplicate grant requests and safely retries only confirmation', async () => {
  let resolve!: (grant: media.UploadGrant) => void
  const create = vi.spyOn(identity, 'mediaUpload').mockImplementation(() => new Promise(done => { resolve = done }))
  const transfer = vi.spyOn(media, 'uploadSource').mockResolvedValue()
  const complete = vi.spyOn(identity, 'mediaComplete').mockRejectedValueOnce(new Error('Lost response')).mockResolvedValue({ ...asset, state: 'uploaded' })
  const element = form(); fireEvent.submit(element); fireEvent.submit(element)
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
  expect(create).toHaveBeenCalledWith(id, 5, 'FULL', 'Film.mp4')
  await act(async () => resolve({ asset: { ...asset, expiresAt: '2000-01-01T00:00:00Z' }, uploadUrl: 'https://storage.example.test/source', headers: {} }))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: 'Check and confirm upload' }))
  await screen.findByText('Queued')
  expect(create).toHaveBeenCalledTimes(1); expect(transfer).toHaveBeenCalledTimes(1); expect(complete).toHaveBeenCalledTimes(2)
})
it('aborts browser transfer without confirming or pretending to delete media', async () => {
  vi.spyOn(identity, 'mediaUpload').mockResolvedValue({ asset, uploadUrl: 'https://storage.example.test/source', headers: {} })
  let signal!: AbortSignal
  vi.spyOn(media, 'uploadSource').mockImplementation((_grant, _file, value) => { signal = value; return new Promise((_resolve, reject) => value.addEventListener('abort', () => reject(new Error('Stopped')))) })
  const complete = vi.spyOn(identity, 'mediaComplete')
  fireEvent.submit(form()); fireEvent.click(await screen.findByRole('button', { name: 'Cancel transfer' }))
  await screen.findByRole('alert'); expect(signal.aborted).toBe(true); expect(complete).not.toHaveBeenCalled()
})
it('blocks blind resubmission after an ambiguous grant response', async () => {
  const create = vi.spyOn(identity, 'mediaUpload').mockRejectedValue(new Error('Connection lost'))
  const element = form(); fireEvent.submit(element)
  await screen.findByText(/server may have created/)
  expect(screen.getByRole('button', { name: 'Upload source' })).toBeDisabled()
  fireEvent.submit(element); expect(create).toHaveBeenCalledTimes(1)
})
it('shows acknowledged multipart progress and retries the same session with the selected source', async () => {
  const big = { ...asset, bytes: 67_108_864, uploadMode: 'MULTIPART' as const }
  const grant = { asset: big, partSize: 16_777_216, parts: [] }
  const fingerprint = vi.spyOn(multipart, 'fingerprintSource').mockResolvedValue('a'.repeat(64))
  const create = vi.spyOn(identity, 'mediaMultipartUpload').mockResolvedValue(grant)
  const refresh = vi.spyOn(identity, 'mediaMultipartSession').mockResolvedValue(grant)
  let progress!: (bytes: number) => void, finish!: () => void
  vi.spyOn(multipart, 'uploadMultipart').mockImplementationOnce(async (_grant, _file, _signal, callback) => { progress = callback; await new Promise<void>(resolve => { finish = resolve }); throw new Error('Network failed') }).mockResolvedValue()
  vi.spyOn(identity, 'mediaMultipartComplete').mockResolvedValue({ ...big, state: 'uploaded' })
  const element = form(), file = new File(['video'], 'Film.mp4', { type: 'video/mp4' })
  Object.defineProperty(file, 'size', { value: big.bytes })
  fireEvent.change(screen.getByLabelText('Choose video file'), { target: { files: [file] } }); fireEvent.submit(element)
  await screen.findByRole('button', { name: 'Cancel transfer' })
  act(() => progress(16_777_216))
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '16777216')
  expect(screen.getByRole('progressbar')).toHaveAttribute('max', '67108864')
  await act(async () => finish()); await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: 'Resume upload' }))
  await screen.findByText('Queued')
  expect(fingerprint).toHaveBeenCalledTimes(2); expect(refresh).toHaveBeenCalledWith(id, 'a'.repeat(64), expect.any(AbortSignal)); expect(create).toHaveBeenCalledTimes(1)
})
it('reselects and verifies content before resuming a reopened multipart source', async () => {
  const big = { ...asset, bytes: 67_108_864, uploadMode: 'MULTIPART' as const }
  const create = vi.spyOn(identity, 'mediaMultipartUpload')
  vi.spyOn(multipart, 'fingerprintSource').mockResolvedValue('b'.repeat(64))
  const refresh = vi.spyOn(identity, 'mediaMultipartSession').mockRejectedValue(new Error('Different source'))
  const transfer = vi.spyOn(multipart, 'uploadMultipart')
  render(<AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><MediaUploader resumeAsset={big} close={vi.fn()} changed={vi.fn()} /></AdminContext>)
  expect(screen.getByRole('button', { name: 'Resume upload' })).toBeDisabled()
  const file = new File(['other'], 'Film.mp4', { type: 'video/mp4' }); Object.defineProperty(file, 'size', { value: big.bytes })
  fireEvent.change(screen.getByLabelText('Choose video file'), { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: 'Resume upload' }))
  await screen.findByRole('alert')
  expect(refresh).toHaveBeenCalledWith(id, 'b'.repeat(64), expect.any(AbortSignal)); expect(transfer).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled()
})
it('returns to single PUT when a smaller file replaces a source that failed verification', async () => {
  vi.spyOn(multipart, 'fingerprintSource').mockRejectedValue(new multipart.SourceVerificationError('Use a secure browser connection.'))
  const create = vi.spyOn(identity, 'mediaUpload').mockResolvedValue({ asset, uploadUrl: 'https://storage.test/source', headers: {} })
  vi.spyOn(media, 'uploadSource').mockResolvedValue()
  vi.spyOn(identity, 'mediaComplete').mockResolvedValue({ ...asset, state: 'uploaded' })
  const element = form(), big = new File(['video'], 'Film.mp4', { type: 'video/mp4' })
  Object.defineProperty(big, 'size', { value: 67_108_864 })
  fireEvent.change(screen.getByLabelText('Choose video file'), { target: { files: [big] } }); fireEvent.submit(element)
  expect(await screen.findByRole('alert')).toHaveTextContent('secure browser connection')
  fireEvent.change(screen.getByLabelText('Choose video file'), { target: { files: [new File(['video'], 'Film.mp4', { type: 'video/mp4' })] } })
  fireEvent.submit(element)
  await screen.findByText('Queued')
  expect(create).toHaveBeenCalledTimes(1)
})
