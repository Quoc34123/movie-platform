import { useEffect, useRef, useState, type FormEvent } from 'react'
import { UploadCloud } from 'lucide-react'
import { Button, Dialog, Input, Select } from '../../../ui'
import { ApiError, identity } from '../../../services/identity'
import { uploadSource, UUID_PATTERN, type MediaAsset, type MediaKind } from '../../../services/media'
import { useAdminData } from '../../admin/useAdminData'
import { fileSize, stateLabel, validFile } from './mediaLibraryModel'
import s from './MediaLibrary.module.css'
export function MediaUploader({ close, changed }: { close: () => void; changed: () => void }) {
  const [file, setFile] = useState<File | null>(null), [movieId, setMovieId] = useState(''), [kind, setKind] = useState<MediaKind>('FULL')
  const [phase, setPhase] = useState(''), [error, setError] = useState(''), [asset, setAsset] = useState<MediaAsset | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const pending = useRef(false), controller = useRef<AbortController | null>(null), mounted = useRef(false)
  const { reportFailure } = useAdminData()
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort() } }, [])
  function choose(files: FileList | null) {
    setError('')
    try { if (!files || files.length !== 1) throw new Error('Choose one MP4 source per upload.'); validFile(files[0]); setFile(files[0]) }
    catch (failure) { setFile(null); setError((failure as Error).message) }
  }
  async function upload(event: FormEvent) {
    event.preventDefault(); if (pending.current || asset || uncertain) return
    if (!UUID_PATTERN.test(movieId.trim()) || !file) { setError('Choose an MP4 file and enter a valid movie UUID.'); return }
    pending.current = true; setError(''); setPhase('Creating upload grant')
    const transfer = new AbortController(); controller.current = transfer
    let granted = false
    try {
      validFile(file)
      const grant = await identity.mediaUpload(movieId.trim(), file.size, kind, file.name)
      if (!mounted.current) return
      setAsset(grant.asset); changed()
      granted = true
      if ((grant.asset.kind ?? 'FULL') !== kind) throw new Error('The upload source type did not match the request.')
      setPhase('Uploading source')
      await uploadSource(grant, file, transfer.signal)
      if (!mounted.current) return
      if (transfer.signal.aborted) throw new Error('Transfer stopped before confirmation.')
      setPhase('Confirming upload')
      const confirmed = await identity.mediaComplete(grant.asset.id)
      if (mounted.current) { setAsset(confirmed); changed() }
    } catch (failure) { if (mounted.current) { reportFailure(failure); if (!granted && (!(failure instanceof ApiError) || failure.status >= 500)) setUncertain(true); setError('Upload was not confirmed. If an asset reference is shown, check and confirm it before starting another upload. Stopping transfer does not delete the asset.') } }
    finally { pending.current = false; controller.current = null; if (mounted.current) setPhase('') }
  }
  async function confirm() {
    if (!asset || pending.current) return
    pending.current = true; setPhase('Checking uploaded source'); setError('')
    try { const value = await identity.mediaComplete(asset.id); if (mounted.current) { setAsset(value); changed() } }
    catch (failure) { reportFailure(failure); if (mounted.current) setError('The source could not be confirmed. Check that transfer finished and the grant has not expired. A new upload requires a new asset.') }
    finally { pending.current = false; if (mounted.current) setPhase('') }
  }
  return <Dialog open onOpenChange={open => { if (!open) close() }} title="Upload media" description="Private MP4 sources for an existing movie. One source per upload, up to 1 GiB." closeDisabled={!!phase}>
    <form className={s.uploadForm} onSubmit={event => void upload(event)}>
      <Input label="Movie UUID" value={movieId} disabled={!!phase || !!asset} required onChange={event => setMovieId(event.target.value)} />
      <Select label="Media type" value={kind} disabled={!!phase || !!asset} onChange={event => setKind(event.target.value as MediaKind)}><option value="FULL">Full movie</option><option value="TRAILER">Trailer</option></Select>
      <div className={s.dropzone} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!phase && !asset) choose(event.dataTransfer.files) }}>
        <UploadCloud size={32} aria-hidden="true" /><strong>Drop your MP4 source here</strong><Input label="Choose video file" type="file" accept="video/mp4,.mp4" disabled={!!phase || !!asset} onChange={event => choose(event.target.files)} />
        <span>{file ? `${file.name} · ${fileSize(file.size)}` : 'MP4 video · Maximum 1 GiB'}</span>
      </div>
      {error && <p role="alert" className={s.error}>{error}</p>}
      {phase && <div role="status"><p>{phase}. Keep this page open.</p><progress aria-label={phase} />{phase === 'Uploading source' && <Button variant="secondary" onClick={() => controller.current?.abort()}>Cancel transfer</Button>}</div>}
      {asset && <section className={s.uploadResult}><strong>{stateLabel(asset.state)}</strong><p>Asset reference: <code>{asset.id}</code></p>{asset.state === 'pending_upload' && <Button variant="secondary" disabled={!!phase} onClick={() => void confirm()}>Check and confirm upload</Button>}<p>Processing continues on the server after upload confirmation. Inspect the library for the latest status.</p></section>}
      {uncertain && <p role="status">The server may have created an asset. Return to the library and search for this file before uploading again.</p>}
      {!asset && <Button type="submit" loading={!!phase} disabled={!file || uncertain}>Upload source</Button>}
      {asset && !phase && <Button variant="secondary" onClick={close}>Return to library</Button>}
    </form>
  </Dialog>
}
