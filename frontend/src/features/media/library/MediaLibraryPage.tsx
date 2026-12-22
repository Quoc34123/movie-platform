import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileVideo, Grid2X2, List, Upload } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, IconButton, Input, Select, Skeleton, Toast, ToastRegion } from '../../../ui'
import { identity } from '../../../services/identity'
import { UUID_PATTERN, type MediaAsset } from '../../../services/media'
import { AdminPageHeader, DataTable } from '../../admin/AdminComponents'
import { useAdminResource } from '../../admin/content/useAdminResource'
import { MediaDetailsDrawer } from './MediaDetailsDrawer'
import { MediaUploader } from './MediaUploader'
import { dateLabel, fileSize, mediaStates, stateLabel } from './mediaLibraryModel'
import s from './MediaLibrary.module.css'
export function MediaLibraryPage() {
  const [params, setParams] = useSearchParams(), [view, setView] = useState<'grid' | 'list'>('grid'), [selected, setSelected] = useState(''), [upload, setUpload] = useState(false), [notice, setNotice] = useState('')
  const [resumeAsset, setResumeAsset] = useState<MediaAsset | undefined>(undefined)
  const q = (params.get('q') || '').slice(0, 100), [debounced, setDebounced] = useState(q)
  const kind = ['FULL', 'TRAILER'].includes(params.get('kind') || '') ? params.get('kind')! : ''
  const state = Object.hasOwn(mediaStates, params.get('state') || '') ? params.get('state')! : ''
  const before = UUID_PATTERN.test(params.get('before') || '') ? params.get('before')! : ''
  const movieId = UUID_PATTERN.test(params.get('movieId') || '') ? params.get('movieId')! : ''
  const [movieDraft, setMovieDraft] = useState(movieId), [movieError, setMovieError] = useState('')
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(q.trim()), 300); return () => window.clearTimeout(timer) }, [q])
  const read = useCallback((signal: AbortSignal) => identity.mediaAssets({ limit: 20, q: debounced, kind, state, before, movieId }, signal), [debounced, kind, state, before, movieId])
  const resource = useAdminResource(`${debounced}:${kind}:${state}:${before}:${movieId}`, read)
  function filter(key: string, value: string) { const next = new URLSearchParams(params); next.delete('before'); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: key === 'q' }) }
  function inspect(asset: MediaAsset) { return <Button variant="ghost" aria-label={`Inspect ${asset.fileName || asset.id}`} onClick={() => setSelected(asset.id)}>Inspect</Button> }
  const loading = resource.loading || q.trim() !== debounced
  return <main><AdminPageHeader title="Media Library" description="Private sources, processing status and playback previews." actions={<><Button variant="secondary" disabled={loading} onClick={resource.reload}>Refresh library</Button><Button onClick={() => setUpload(true)}><Upload size={18} aria-hidden="true" />Upload media</Button></>} />
    <section className={s.capability}><FileVideo size={28} aria-hidden="true" /><div><strong>Movie sources & trailers</strong><p>MP4 uploads are supported. Posters, backdrops, episode thumbnails, subtitle files and separate audio tracks require additional backend support.</p></div><Badge>Private storage</Badge></section>
    <section className={s.toolbar} aria-label="Media filters"><Input label="Search media" type="search" placeholder="File name or asset reference" maxLength={100} value={q} onChange={event => filter('q', event.target.value)} /><Select label="Media kind" value={kind} onChange={event => filter('kind', event.target.value)}><option value="">All sources</option><option value="FULL">Full movies</option><option value="TRAILER">Trailers</option></Select><Select label="Processing status" value={state} onChange={event => filter('state', event.target.value)}><option value="">All states</option>{Object.entries(mediaStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select><div className={s.actions}><IconButton label="Grid view" variant="secondary" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><Grid2X2 size={18} /></IconButton><IconButton label="List view" variant="secondary" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={18} /></IconButton><Button variant="ghost" disabled={!q && !kind && !state && !before && !movieId} onClick={() => { setParams({}); setMovieDraft(''); setMovieError('') }}>Clear filters</Button></div></section>
    <form className={s.movieFilter} onSubmit={event => { event.preventDefault(); if (movieDraft.trim() && !UUID_PATTERN.test(movieDraft.trim())) { setMovieError('Enter a valid movie UUID.'); return } setMovieError(''); filter('movieId', movieDraft.trim()) }}><Input label="Filter by movie UUID" value={movieDraft} error={movieError || undefined} onChange={event => setMovieDraft(event.target.value)} /><Button variant="secondary" type="submit">Apply movie filter</Button>{movieId && <span>Movie: {movieId}</span>}</form>
    {loading ? <div className={s.grid} aria-label="Loading media">{Array.from({ length: 6 }, (_, index) => <Skeleton height="16rem" key={index} />)}</div> : resource.error ? <ErrorState title="Media unavailable" description={resource.error} onRetry={resource.reload} /> : !resource.data?.items.length ? <EmptyState title="No matching media" description="Clear the filters or upload a source for an existing movie." action={<Button onClick={() => setUpload(true)}>Upload media</Button>} /> : <>
      <p className={s.count}>{resource.data.items.length} assets on this page · Newest first</p>
      {view === 'grid' ? <div className={s.grid}>{resource.data.items.map(asset => <article className={s.card} key={asset.id}><div className={s.thumbnail}><FileVideo size={48} aria-hidden="true" /><span>{asset.kind === 'TRAILER' ? 'TRAILER' : 'FULL MOVIE'}</span></div><div className={s.cardBody}><h2 title={asset.fileName || undefined}>{asset.fileName || 'Name unavailable'}</h2><span className={s.status} data-state={asset.state}>{stateLabel(asset.state)}</span><p>{asset.contentType} · {fileSize(asset.bytes)}</p><small>Uploaded: {dateLabel(asset.uploadedAt)}</small>{inspect(asset)}</div></article>)}</div> : <DataTable caption="Private media inventory" rows={resource.data.items} rowKey={asset => asset.id} pageSize={20} columns={[{ id: 'name', label: 'File name', render: asset => <strong>{asset.fileName || 'Name unavailable'}</strong> }, { id: 'type', label: 'Type', render: asset => `${asset.kind || 'FULL'} / ${asset.contentType}` }, { id: 'size', label: 'Size', render: asset => fileSize(asset.bytes) }, { id: 'date', label: 'Uploaded', render: asset => dateLabel(asset.uploadedAt) }, { id: 'state', label: 'Status', render: asset => <span className={s.status} data-state={asset.state}>{stateLabel(asset.state)}</span> }, { id: 'actions', label: 'Actions', render: inspect }]} />}
    </>}
    <nav className={s.pagination} aria-label="Media pagination"><Button variant="secondary" disabled={!before || loading} onClick={() => filter('before', '')}>Newest page</Button><Button variant="secondary" disabled={!resource.data?.nextCursor || loading} onClick={() => filter('before', resource.data!.nextCursor!)}>Next page</Button></nav>
    {selected && <MediaDetailsDrawer key={selected} id={selected} close={() => setSelected('')} onResume={asset => { setSelected(''); setResumeAsset(asset); setUpload(true) }} onDeleted={() => { setSelected(''); setNotice('Deletion accepted. Playback is revoked; storage cleanup will finish in the background.'); resource.reload() }} />}{upload && <MediaUploader resumeAsset={resumeAsset} close={() => { setUpload(false); setResumeAsset(undefined) }} changed={resource.reload} />}
    <ToastRegion>{notice && <Toast title="Media source deletion started" description={notice} tone="success" onDismiss={() => setNotice('')} />}</ToastRegion>
  </main>
}
