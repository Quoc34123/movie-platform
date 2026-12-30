import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { UploadCloud } from 'lucide-react'
import { Button, Dialog, Input, Select } from '../../../ui'
import { ApiError, identity } from '../../../services/identity'
import { uploadSource, UUID_PATTERN, type MediaAsset, type MediaKind } from '../../../services/media'
import { fingerprintSource, MULTIPART_THRESHOLD_BYTES, SourceVerificationError, uploadMultipart } from '../../../services/multipart'
import { useAdminData } from '../../admin/useAdminData'
import { fileSize, stateLabel, validFile } from './mediaLibraryModel'
import s from './MediaLibrary.module.css'
import { useMediaTitles } from './useMediaTitles'
export function MediaUploader({ close, changed, resumeAsset, initialMovieId = '', initialKind = 'FULL' }: { close: () => void; changed: () => void; resumeAsset?: MediaAsset; initialMovieId?: string; initialKind?: MediaKind }) {
  const [file, setFile] = useState<File | null>(null), [movieId, setMovieId] = useState(resumeAsset?.movieId ?? initialMovieId), [kind, setKind] = useState<MediaKind>(resumeAsset?.kind ?? initialKind)
  const selectedTitles = useMemo(() => [{ movieId: movieId.trim() }], [movieId])
  const titles = useMediaTitles(selectedTitles)
  const [phase, setPhase] = useState(''), [error, setError] = useState(''), [asset, setAsset] = useState<MediaAsset | null>(resumeAsset ?? null)
  const [multipart, setMultipart] = useState(resumeAsset?.uploadMode === 'MULTIPART'), [acknowledged, setAcknowledged] = useState(0)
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
    event.preventDefault(); if (pending.current || (asset && (!multipart || asset.state !== 'pending_upload')) || uncertain) return
    if (!UUID_PATTERN.test(movieId.trim()) || !file) { setError('Choose an MP4 file and enter a valid movie UUID.'); return }
    pending.current = true; setError(''); setAcknowledged(0); setPhase('Preparing source')
    const transfer = new AbortController(); controller.current = transfer
    let granted = !!asset, creating = false
    try {
      validFile(file)
      const useMultipart = asset ? multipart : file.size >= MULTIPART_THRESHOLD_BYTES
      setMultipart(useMultipart)
      if (useMultipart) {
        if (asset && (asset.bytes !== file.size || asset.contentType !== file.type)) throw new Error('Select the original source file to resume this asset.')
        setPhase('Verifying source file')
        const fingerprint = await fingerprintSource(file, transfer.signal)
        if (!mounted.current) return
        transfer.signal.throwIfAborted()
        setPhase(asset ? 'Refreshing upload session' : 'Creating upload grant')
        creating = !asset
        const grant = asset
          ? await identity.mediaMultipartSession(asset.id, fingerprint, transfer.signal)
          : await identity.mediaMultipartUpload(movieId.trim(), file.size, kind, file.name, fingerprint, transfer.signal)
        if (!mounted.current) return
        setAsset(grant.asset); changed(); granted = true
        if ((grant.asset.kind ?? 'FULL') !== kind || grant.asset.movieId !== movieId.trim() || (asset && grant.asset.id !== asset.id)) throw new Error('The upload source did not match the request.')
        setPhase('Uploading source')
        await uploadMultipart(grant, file, transfer.signal, bytes => { if (mounted.current) setAcknowledged(bytes) })
        if (!mounted.current) return
        transfer.signal.throwIfAborted()
        setPhase('Confirming upload')
        const confirmed = await identity.mediaMultipartComplete(grant.asset.id)
        if (mounted.current) { setAsset(confirmed); changed() }
        return
      }
      setPhase('Creating upload grant'); creating = true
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
    } catch (failure) { if (mounted.current) { reportFailure(failure); if (creating && !granted && (!(failure instanceof ApiError) || failure.status >= 500)) setUncertain(true); setError(failure instanceof SourceVerificationError ? failure.message : multipart || file.size >= MULTIPART_THRESHOLD_BYTES ? 'Upload was not confirmed. Resume with the original source file, or check confirmation if transfer finished. The server verifies selected file contents. Stopping transfer does not delete the asset.' : 'Upload was not confirmed. If an asset reference is shown, check and confirm it before starting another upload. Stopping transfer does not delete the asset.') } }
    finally { pending.current = false; controller.current = null; if (mounted.current) setPhase('') }
  }
  async function confirm() {
    if (!asset || pending.current) return
    pending.current = true; setPhase('Checking uploaded source'); setError('')
    try { const value = await (multipart ? identity.mediaMultipartComplete(asset.id) : identity.mediaComplete(asset.id)); if (mounted.current) { setAsset(value); changed() } }
    catch (failure) { reportFailure(failure); if (mounted.current) setError('The source could not be confirmed. Check that transfer finished and the grant has not expired. A new upload requires a new asset.') }
    finally { pending.current = false; if (mounted.current) setPhase('') }
  }
  const canResume = multipart && asset?.state === 'pending_upload'
  return <Dialog open onOpenChange={open => { if (!open) close() }} title={resumeAsset ? 'Resume media upload' : 'Upload media'} description="Private MP4 sources for an existing movie. One source per upload, up to 1 GiB." closeDisabled={!!phase}>
    <form className={s.uploadForm} onSubmit={event => void upload(event)}>
      <Input label="Movie UUID" value={movieId} disabled={!!phase || !!asset} required onChange={event => setMovieId(event.target.value)} />
      {titles[movieId.trim()] && <p role="status">Media name: <strong>{titles[movieId.trim()].title}</strong></p>}
      <Select label="Media type" value={kind} disabled={!!phase || !!asset} onChange={event => setKind(event.target.value as MediaKind)}><option value="FULL">Full movie</option><option value="TRAILER">Trailer</option></Select>
      <div className={s.dropzone} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!phase && (!asset || canResume)) choose(event.dataTransfer.files) }}>
        <UploadCloud size={32} aria-hidden="true" /><strong>{canResume ? 'Select the original MP4 source to resume' : 'Drop your MP4 source here'}</strong><Input label="Choose video file" type="file" accept="video/mp4,.mp4" disabled={!!phase || (!!asset && !canResume)} onChange={event => choose(event.target.files)} />
        <span>{file ? `${file.name} · ${fileSize(file.size)}` : 'MP4 video · Maximum 1 GiB'}</span>
      </div>
      {error && <p role="alert" className={s.error}>{error}</p>}
      {phase && <div role="status"><p>{phase}. Keep this page open.</p><progress aria-label={phase} {...(multipart && phase === 'Uploading source' && file ? { value: acknowledged, max: file.size } : {})} />{(phase === 'Uploading source' || phase === 'Verifying source file') && <Button variant="secondary" onClick={() => controller.current?.abort()}>Cancel transfer</Button>}</div>}
      {asset && <section className={s.uploadResult}><strong>{stateLabel(asset.state)}</strong><p>Asset reference: <code>{asset.id}</code></p>{asset.state === 'pending_upload' && <Button variant="secondary" disabled={!!phase} onClick={() => void confirm()}>Check and confirm upload</Button>}<p>Processing continues on the server after upload confirmation. Inspect the library for the latest status.</p></section>}
      {uncertain && <p role="status">The server may have created an asset. Return to the library and search for this file before uploading again.</p>}
      {!asset && <Button type="submit" loading={!!phase} disabled={!file || uncertain}>Upload source</Button>}
      {canResume && <Button type="submit" loading={!!phase} disabled={!file}>Resume upload</Button>}
      {asset && !phase && <Button variant="secondary" onClick={close}>Return to library</Button>}
    </form>
  </Dialog>
}
