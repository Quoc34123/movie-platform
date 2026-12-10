// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AdminUploads } from './AdminUploads'
import { identity, type Account } from '../../services/identity'
import type { MediaAsset } from '../../services/media'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const admin = { id: 'admin', email: 'admin@example.test', role: 'ADMIN' as const, emailVerified: true, profiles: [] }
const id = '12345678-1234-1234-1234-123456789abc'
const pending: MediaAsset = { id, movieId: id, state: 'pending_upload', bytes: 5, contentType: 'video/mp4', expiresAt: '2099-01-01', createdAt: '2026-12-10' }
function mount(account: Account = admin) { return render(<MemoryRouter><AdminUploads account={account} /></MemoryRouter>) }
async function selectFile() {
  await userEvent.type(screen.getByLabelText('Movie ID'), id)
  await userEvent.upload(screen.getByLabelText('MP4 source'), new File(['movie'], 'sample.mp4', { type: 'video/mp4' }))
  expect((screen.getByLabelText('MP4 source') as HTMLInputElement).files).toHaveLength(1)
  // jsdom 29 checks its internal FileList, while user-event installs an own files property.
  // Exercise application validation rather than this jsdom native constraint mismatch.
  ;(screen.getByLabelText('MP4 source') as HTMLInputElement).form!.noValidate = true
}

it('denies Viewers without issuing Media requests', () => {
  const lookup = vi.spyOn(identity, 'mediaAsset')
  mount({ ...admin, role: 'VIEWER' })
  expect(screen.getByRole('alert')).toHaveTextContent('Administrator access required')
  expect(screen.queryByLabelText('MP4 source')).not.toBeInTheDocument()
  expect(lookup).not.toHaveBeenCalled()
})

it('uploads then confirms and shows uploaded as awaiting processing, not playable', async () => {
  vi.spyOn(identity, 'mediaUpload').mockResolvedValue({ asset: pending, uploadUrl: 'https://storage.test/source', headers: { 'content-type': 'video/mp4', 'if-none-match': '*', 'content-length': '5' } })
  const complete = vi.spyOn(identity, 'mediaComplete').mockResolvedValue({ ...pending, state: 'uploaded' })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })))
  mount(); await selectFile()
  await userEvent.click(screen.getByRole('button', { name: 'Upload source' }))
  expect(await screen.findByText('Waiting for processing')).toBeInTheDocument()
  expect(complete).toHaveBeenCalledWith(id)
  expect(screen.queryByRole('button', { name: 'Open preview' })).not.toBeInTheDocument()
})

it('retains asset ID and retries confirmation after a lost completion response without uploading again', async () => {
  const create = vi.spyOn(identity, 'mediaUpload').mockResolvedValue({ asset: pending, uploadUrl: 'https://storage.test/source', headers: { 'content-type': 'video/mp4', 'if-none-match': '*' } })
  vi.spyOn(identity, 'mediaComplete').mockRejectedValueOnce(new Error('Network failure')).mockResolvedValue({ ...pending, state: 'processing' })
  const put = vi.fn().mockResolvedValue(new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', put)
  mount(); await selectFile(); await userEvent.click(screen.getByRole('button', { name: 'Upload source' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not be confirmed/i)
  expect(screen.getAllByText(id, { selector: 'code' })).toHaveLength(2)
  await userEvent.click(screen.getByRole('button', { name: 'Confirm uploaded source' }))
  expect(await screen.findByText('Processing HLS')).toBeInTheDocument()
  expect(create).toHaveBeenCalledTimes(1); expect(put).toHaveBeenCalledTimes(1)
})

it('loads expired assets and disables confirmation and preview', async () => {
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue({ ...pending, expiresAt: '2000-01-01' })
  mount()
  await userEvent.type(screen.getByLabelText('Asset ID'), id)
  await userEvent.click(screen.getByRole('button', { name: 'Load asset' }))
  expect(await screen.findByText(/Upload grant expired/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Confirm uploaded source' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Open preview' })).not.toBeInTheDocument()
})

it('offers preview only for ready assets and handles a denied grant safely', async () => {
  vi.spyOn(identity, 'mediaAsset').mockResolvedValue({ ...pending, state: 'ready' })
  vi.spyOn(identity, 'mediaPreview').mockRejectedValue(new Error('provider details'))
  mount()
  await userEvent.type(screen.getByLabelText('Asset ID'), id)
  await userEvent.click(screen.getByRole('button', { name: 'Load asset' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Open preview' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not open preview. Refresh the asset and try again.')
  expect(screen.getByRole('alert')).not.toHaveTextContent('provider details')
})

it('does not start a transfer if grant creation finishes after navigation', async () => {
  let resolveGrant!: (grant: Awaited<ReturnType<typeof identity.mediaUpload>>) => void
  vi.spyOn(identity, 'mediaUpload').mockReturnValue(new Promise(resolve => { resolveGrant = resolve }))
  const put = vi.fn()
  vi.stubGlobal('fetch', put)
  const { unmount } = mount(); await selectFile()
  await userEvent.click(screen.getByRole('button', { name: 'Upload source' }))
  unmount()
  resolveGrant({ asset: pending, uploadUrl: 'https://storage.test/source', headers: {} })
  await Promise.resolve()
  expect(put).not.toHaveBeenCalled()
})

it('aborts an in-flight transfer on navigation and never confirms it', async () => {
  vi.spyOn(identity, 'mediaUpload').mockResolvedValue({ asset: pending, uploadUrl: 'https://storage.test/source', headers: { 'content-type': 'video/mp4', 'if-none-match': '*' } })
  const complete = vi.spyOn(identity, 'mediaComplete')
  let signal: AbortSignal | undefined
  vi.stubGlobal('fetch', vi.fn((_url, options: RequestInit) => {
    signal = options.signal as AbortSignal
    return new Promise((_resolve, reject) => { signal!.addEventListener('abort', () => reject(new Error('aborted'))) })
  }))
  const { unmount } = mount(); await selectFile()
  await userEvent.click(screen.getByRole('button', { name: 'Upload source' }))
  expect(signal?.aborted).toBe(false)
  unmount()
  expect(signal?.aborted).toBe(true)
  await Promise.resolve()
  expect(complete).not.toHaveBeenCalled()
})
