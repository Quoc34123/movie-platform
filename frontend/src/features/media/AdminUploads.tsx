import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import { uploadSource, validateSource, UUID_PATTERN, type MediaAsset, type MediaPreviewGrant } from '../../services/media'
import { MediaPreview } from './MediaPreview'
import styles from '../../App.module.css'
import media from './AdminUploads.module.css'

export function AdminUploads({ account }: { account: Account | null }) {
  if (!account) return <Navigate to="/login" replace />
  if (account.role !== 'ADMIN') return <main className={styles.page}><p className={styles.error} role="alert">Administrator access required.</p><Link to="/">Return home</Link></main>
  return <UploadWorkspace />
}

const states: Record<string, string> = {
  pending_upload: 'Awaiting source confirmation', uploaded: 'Waiting for processing', processing: 'Processing HLS',
  ready: 'Ready for preview', failed: 'Processing failed', abandoned: 'Upload abandoned',
}

function UploadWorkspace() {
  const [params] = useSearchParams()
  const moviePrefill = UUID_PATTERN.test(params.get('movieId') || '') ? params.get('movieId')! : ''
  const kindPrefill = params.get('kind') === 'TRAILER' ? 'TRAILER' : 'FULL'
  const [asset, setAsset] = useState<MediaAsset | null>(null)
  const [preview, setPreview] = useState<MediaPreviewGrant | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const transfer = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; transfer.current?.abort() }
  }, [])
  useEffect(() => {
    if (asset?.state !== 'pending_upload') return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [asset])
  const expired = asset !== null && !(Date.parse(asset.expiresAt) > now)

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const movieId = String(data.get('movieId')).trim()
    const kind = data.get('kind') === 'TRAILER' ? 'TRAILER' : 'FULL'
    const file = (event.currentTarget.elements.namedItem('source') as HTMLInputElement).files?.[0]
    setError('')
    try {
      if (!UUID_PATTERN.test(movieId)) throw new Error('Enter a valid movie UUID.')
      if (!(file instanceof File)) throw new Error('Choose an MP4 source.')
      validateSource(file)
    } catch (failure) { setError((failure as Error).message); return }
    const source = file as File
    const controller = new AbortController()
    transfer.current = controller
    setBusy('Creating upload grant…'); setAsset(null); setPreview(null)
    let stage = 'create'
    try {
      const grant = kind === 'FULL' ? await identity.mediaUpload(movieId, source.size) : await identity.mediaUpload(movieId, source.size, kind)
      if ((grant.asset.kind ?? 'FULL') !== kind) throw new Error('Source type did not match the upload request')
      if (controller.signal.aborted) return
      setAsset(grant.asset); setNow(Date.now())
      stage = 'transfer'; setBusy('Uploading source… Keep this page open.')
      await uploadSource(grant, source, controller.signal)
      if (controller.signal.aborted) return
      stage = 'complete'; setBusy('Confirming source…')
      const value = await identity.mediaComplete(grant.asset.id)
      if (mounted.current) setAsset(value)
    } catch {
      if (mounted.current) setError(stage === 'create' ? 'Could not create an upload. Check the movie ID and try again.'
        : 'Upload could not be confirmed. Save the asset ID, check its state and try confirming before starting another upload.')
    } finally { if (mounted.current) setBusy(''); transfer.current = null }
  }

  async function operate(kind: 'load' | 'refresh' | 'complete' | 'preview', id: string) {
    if (!UUID_PATTERN.test(id)) { setError('Enter a valid asset UUID.'); return }
    setBusy('Updating asset…'); setError('')
    try {
      if (kind === 'preview') {
        const value = await identity.mediaPreview(id)
        if (mounted.current) setPreview(value)
      } else {
        // Remove any old player's grant before switching to another asset.
        setPreview(null)
        const value = kind === 'complete' ? await identity.mediaComplete(id) : await identity.mediaAsset(id)
        if (mounted.current) { setAsset(value); setNow(Date.now()) }
      }
    } catch {
      if (mounted.current) setError(kind === 'preview' ? 'Could not open preview. Refresh the asset and try again.'
        : kind === 'complete' ? 'Source confirmation failed. Refresh the asset; verify the transfer and grant expiry before retrying.'
          : 'Could not load the asset. Check the asset ID and try again.')
    } finally { if (mounted.current) setBusy('') }
  }

  return <main className={`${styles.page} ${media.workspace}`}>
    <div className={styles.intro}><span className={styles.tag}>ADMIN / MEDIA</span><h1>Upload studio</h1><p>Upload a legal MP4 source for an existing movie, then inspect its HLS processing and private preview.</p></div>
    <div className={media.columns}><section className={styles.card} aria-labelledby="new-upload"><h2 id="new-upload">New source</h2>
      <p>MP4 only · Up to 1 GiB · Upload grant lasts ten minutes.</p>
      <form onSubmit={event => void upload(event)}><fieldset disabled={!!busy} className={media.fields}>
        <label className={styles.field}>Movie ID<input defaultValue={moviePrefill} required name="movieId" placeholder="Existing movie UUID" /></label>
        <label className={styles.field}>Source type<select name="kind" defaultValue={kindPrefill}><option value="FULL">Full film (Premium)</option><option value="TRAILER">Trailer (Free)</option></select></label>
        <label className={styles.field}>MP4 source<input required name="source" type="file" accept="video/mp4,.mp4" /></label>
        <p>Use only content you have permission to host. For a trailer, upload a separate clip; do not select the full film. Source type cannot be changed after creating the upload. Processing does not publish a draft movie.</p>
        <button className={styles.primary} type="submit">Upload source</button>
      </fieldset></form>
    </section><section className={styles.card} aria-labelledby="inspect-upload"><h2 id="inspect-upload">Inspect an asset</h2>
      <p>Paste an asset ID to resume checking after reloading this page.</p>
      <form onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); void operate('load', String(data.get('assetId')).trim()) }}>
        <fieldset disabled={!!busy} className={media.fields}><label className={styles.field}>Asset ID<input name="assetId" required placeholder="Asset UUID" /></label><button type="submit">Load asset</button></fieldset>
      </form>
    </section></div>
    {busy && <div className={media.notice} role="status"><p>{busy}</p><progress aria-label={busy.startsWith('Uploading') ? 'Source upload in progress' : 'Upload operation in progress'} /><p>Source creation, transfer and server confirmation are separate steps. Transfer percentage is not available through this transport; processing continues after confirmation.</p></div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {asset && <section className={`${styles.card} ${media.asset}`} aria-labelledby="asset-state">
      <h2 id="asset-state">{states[asset.state] ?? 'Unknown asset state'}</h2>
      <p>Asset ID: <code>{asset.id}</code></p><p>Movie: <code>{asset.movieId}</code></p>
      <p>Source size: {asset.bytes.toLocaleString()} bytes</p>
      <p>Source type: {asset.kind === 'TRAILER' ? 'Trailer (Free)' : 'Full film (Premium)'}</p>
      {asset.state === 'pending_upload' && <><p>Grant expires: {new Date(asset.expiresAt).toLocaleString()}</p>
        {expired ? <p>Upload grant expired. Start a new upload; this source can no longer be confirmed.</p> : <p>Confirm only after the source transfer has finished. A failed transfer may require a new upload.</p>}</>}
      {asset.state === 'uploaded' && <p>The worker will pick up this source. Refresh to check progress.</p>}
      {asset.state === 'processing' && <p>Keep this asset ID. You can leave and return while HLS is generated.</p>}
      {['failed', 'abandoned'].includes(asset.state) && <p>Start a new upload with a valid MP4 source. This asset cannot be previewed.</p>}
      <div className={media.actions}><button disabled={!!busy} onClick={() => void operate('refresh', asset.id)}>Refresh asset</button>
        {asset.state === 'pending_upload' && <button disabled={!!busy || expired} onClick={() => void operate('complete', asset.id)}>Confirm uploaded source</button>}
        {asset.state === 'ready' && <button disabled={!!busy} onClick={() => void operate('preview', asset.id)}>Open preview</button>}</div>
      {preview && <MediaPreview key={`${preview.manifestUrl}:${preview.expiresAt}`} grant={preview} />}
    </section>}
  </main>
}
