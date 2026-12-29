import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, ConfirmDialog, Drawer, ErrorState, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import type { MediaAsset, MediaPreviewGrant } from '../../../services/media'
import { useAdminResource } from '../../admin/content/useAdminResource'
import { useAdminData } from '../../admin/useAdminData'
import { MediaPreview } from '../MediaPreview'
import { dateLabel, fileSize, mediaName, stateLabel } from './mediaLibraryModel'
import { useMediaTitles } from './useMediaTitles'
import s from './MediaLibrary.module.css'
export function MediaDetailsDrawer({ id, close, onDeleted, onResume }: { id: string; close: () => void; onDeleted: () => void; onResume: (asset: MediaAsset) => void }) {
  const read = useCallback(() => identity.mediaAsset(id), [id])
  const resource = useAdminResource(id, read), { reportFailure } = useAdminData()
  const [grant, setGrant] = useState<MediaPreviewGrant | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  const [previewVersion, setPreviewVersion] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const asset = resource.data
  const titleAssets = useMemo(() => asset ? [asset] : undefined, [asset])
  const titles = useMediaTitles(titleAssets)
  const content = asset ? titles[asset.movieId] : undefined
  async function operate(action: 'preview' | 'confirm' | 'copy' | 'delete') {
    if (busy) return
    setBusy(true); setMessage('')
    try {
      if (action === 'copy') { await navigator.clipboard.writeText(id); setMessage('Asset reference copied.') }
      else if (action === 'preview') { setGrant(await identity.mediaPreview(id)); setPreviewVersion(version => version + 1) }
      else if (action === 'confirm') { await (asset?.uploadMode === 'MULTIPART' ? identity.mediaMultipartComplete(id) : identity.mediaComplete(id)); resource.reload() }
      else { await identity.mediaDelete(id); setConfirmDelete(false); onDeleted() }
    } catch (failure) { if(action === 'delete') setConfirmDelete(false); reportFailure(failure); setMessage('Action could not be completed. Refresh the asset and try again.') }
    finally { setBusy(false) }
  }
  return <><Drawer open onOpenChange={open => { if (!open) close() }} title="Media details" closeDisabled={busy}>
    {resource.loading ? <Skeleton height="16rem" /> : resource.error ? <ErrorState description={resource.error} onRetry={resource.reload} /> : asset && <div className={s.details}>
      <h3>{mediaName(asset, content)}</h3><p>Original file: {asset.fileName || 'Original file name not saved'}</p><span className={s.status} data-state={asset.state}>{stateLabel(asset.state)}</span>
      {grant ? <MediaPreview key={previewVersion} grant={grant} /> : <div className={s.previewPlaceholder}>Private {asset.kind === 'TRAILER' ? 'trailer' : 'video'} source</div>}
      <div className={s.actions}>{asset.state === 'ready' && <Button loading={busy} onClick={() => void operate('preview')}>Preview video</Button>}<Button variant="secondary" disabled={busy} onClick={() => { setGrant(null); resource.reload() }}>Refresh status</Button></div>
      <dl><dt>Asset reference</dt><dd><code>{asset.id}</code></dd><dt>File type</dt><dd>{asset.contentType}</dd><dt>Source size</dt><dd>{fileSize(asset.bytes)}</dd><dt>Processing state</dt><dd>{asset.state}</dd><dt>Created</dt><dd>{dateLabel(asset.createdAt)}</dd><dt>Upload confirmed</dt><dd>{dateLabel(asset.uploadedAt)}</dd><dt>Associated title</dt><dd><Link to={`/admin/movies/${asset.movieId}`}>{content?.title || asset.movieId}</Link>{content && <small className={s.contentReference}>{asset.movieId}</small>}</dd></dl>
      <Button variant="secondary" disabled={busy} onClick={() => void operate('copy')}>Copy asset reference</Button>
      <Button variant="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete source</Button>
      {asset.state === 'pending_upload' && <><p>Upload grant deadline: {dateLabel(asset.expiresAt)}. Check confirmation after a completed transfer, including a lost response. The server verifies expiry and upload state.</p>{asset.uploadMode === 'MULTIPART' && <Button disabled={busy} onClick={() => onResume(asset)}>Resume upload</Button>}<Button disabled={busy} onClick={() => void operate('confirm')}>Check and confirm upload</Button></>}
      <p>Deletion revokes playback immediately. Storage cleanup runs in the background and the associated movie record stays in the catalog.</p>
    </div>}{message && <p role="status">{message}</p>}
  </Drawer><ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Delete this media source?" description="Playback will be revoked immediately. The source file and generated HLS files will be removed in the background. The associated movie metadata will remain." confirmLabel="Delete source" loading={busy} onConfirm={() => void operate('delete')} /></>
}
