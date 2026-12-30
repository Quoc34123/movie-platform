import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError, identity } from '../../../services/identity'
import type { TmdbPage, TmdbSeriesPreview, TmdbSeriesImportStatus } from '../../../services/tmdb'
import { Button, Drawer, EmptyState, Select, Skeleton } from '../../../ui'
import { AdminPageHeader } from '../AdminComponents'
import { useAdminData } from '../useAdminData'
import tmdbLogo from '../../../assets/tmdb-logo.svg'
import a from '../Admin.module.css'
import s from './TmdbImport.module.css'

function failureText(error: unknown) {
  const messages: Record<number, string> = {
    400: 'Enter a series title of 2-120 characters or a positive TMDB TV ID.',
    401: 'Your session expired. Sign in again.', 403: 'Administrator access is required.',
    404: 'This series or import task could not be found.', 409: 'This series is already imported. Preview it again to open the existing series.',
    429: 'TMDB request limit reached. Wait before trying again.',
    502: 'TMDB could not complete the request. Try again later.', 503: 'TMDB import is not configured. Contact the administrator.',
  }
  return error instanceof ApiError ? messages[error.status] || 'The request could not be completed.'
    : 'Could not connect. Reload the task status before repeating an import.'
}
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function TmdbSeriesImport() {
  const [params, setParams] = useSearchParams(), { reportFailure } = useAdminData()
  const jobId = params.get('job') || ''
  const [mode, setMode] = useState('title'), [query, setQuery] = useState('')
  const [request, setRequest] = useState<{ q: string; page: number } | null>(null)
  const [results, setResults] = useState<TmdbPage | null>(null), [searching, setSearching] = useState(false), [error, setError] = useState('')
  const [selected, setSelected] = useState<number | null>(null), [preview, setPreview] = useState<TmdbSeriesPreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false), [previewError, setPreviewError] = useState(''), [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false), writing = useRef(false), mounted = useRef(true)
  const [job, setJob] = useState<TmdbSeriesImportStatus | null>(null), [jobError, setJobError] = useState(''), [pollRevision, setPollRevision] = useState(0)
  const active = job?.jobId === jobId ? job : null
  const running = !!jobId && (!active || active.status === 'queued' || active.status === 'processing')
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    identity.tmdbSeriesSearch(request.q, request.page, controller.signal)
      .then(value => { if (!controller.signal.aborted) setResults(value) })
      .catch(error => { if (!controller.signal.aborted) { setError(failureText(error)); reportFailure(error) } })
      .finally(() => { if (!controller.signal.aborted) setSearching(false) })
    return () => controller.abort()
  }, [request, reportFailure])
  useEffect(() => {
    if (selected === null) return
    const controller = new AbortController()
    identity.tmdbSeries(selected, controller.signal)
      .then(value => { if (!controller.signal.aborted) setPreview(value) })
      .catch(error => { if (!controller.signal.aborted) { setPreviewError(failureText(error)); reportFailure(error) } })
      .finally(() => { if (!controller.signal.aborted) setPreviewLoading(false) })
    return () => controller.abort()
  }, [selected, revision, reportFailure])
  useEffect(() => {
    if (!JOB_ID.test(jobId)) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      try {
        const value = await identity.tmdbSeriesImportStatus(jobId, controller.signal)
        if (controller.signal.aborted) return
        setJob(value); setJobError('')
        if (value.status === 'queued' || value.status === 'processing') timer = setTimeout(() => void poll(), 2000)
      } catch (error) {
        if (!controller.signal.aborted) { setJobError(failureText(error)); reportFailure(error) }
      }
    }
    void poll()
    return () => { controller.abort(); if (timer) clearTimeout(timer) }
  }, [jobId, pollRevision, reportFailure])
  function open(id: number) {
    setPreview(null); setPreviewError(''); setPreviewLoading(true); setSelected(id); setRevision(value => value + 1)
  }
  function search(q: string, page: number) { setError(''); setResults(null); setSearching(true); setRequest({ q, page }) }
  function submit(event: FormEvent) {
    event.preventDefault(); const q = query.trim(); setError('')
    if (mode === 'id') {
      if (!/^[1-9]\d*$/.test(q) || Number(q) > 2147483647) { setError('Enter a positive TMDB TV ID.'); return }
      open(Number(q)); return
    }
    if ([...q].length < 2 || [...q].length > 120 || [...q].some(character => character.charCodeAt(0) < 32 || (character.charCodeAt(0) >= 127 && character.charCodeAt(0) <= 159))) {
      setError('Enter a series title of 2-120 characters.'); return
    }
    search(q, 1)
  }
  async function enqueue(id: number) {
    if (writing.current) return
    writing.current = true; setBusy(true); setPreviewError(''); setJobError('')
    try {
      const value = await identity.tmdbSeriesImport(id)
      if (!mounted.current) return
      setJob(value); setSelected(null)
      setParams({ job: value.jobId }); setPollRevision(value => value + 1)
    } catch (error) {
      if (!mounted.current) return
      setPreviewError(failureText(error)); setJobError(failureText(error)); reportFailure(error)
      if (error instanceof ApiError && error.status === 409 && selected !== null) open(selected)
    } finally { writing.current = false; if (mounted.current) setBusy(false) }
  }
  const series = preview?.series
  return <main>
    <AdminPageHeader title="Import series from TMDB" description="Import series metadata, regular seasons and episodes as unpublished drafts. Upload a video for each episode before publishing." actions={<Link to="/admin/tv">Back to TV Series</Link>} />
    {jobId && <section className={a.card} aria-label="Series import progress">
      <h2>Series import progress</h2>
      {!JOB_ID.test(jobId) ? <p role="alert">Invalid import task ID.</p> : <>
        <p role="status">{active?.status === 'succeeded' ? `Import complete: ${active.seasonCount} seasons and ${active.episodeCount} episodes saved as drafts.`
          : active?.status === 'failed' ? 'Import failed. No partial series was saved. Check the series limits or try again later.'
            : active?.status === 'processing' ? 'Importing seasons and episodes. You can reload this page to check progress.' : 'Queued. Waiting for the import worker.'}</p>
        {jobError && <><p role="alert">{jobError}</p><Button variant="secondary" onClick={() => setPollRevision(value => value + 1)}>Reload task status</Button></>}
        {active?.status === 'succeeded' && active.seriesId && <Link to={`/admin/movies/${active.seriesId}`}>Open series and upload episodes</Link>}
        {active?.status === 'succeeded' && !active.seriesId && <p>This imported series has since been deleted.</p>}
        {active?.status === 'failed' && <Button loading={busy} onClick={() => void enqueue(active.tmdbId)}>Retry import</Button>}
      </>}
      {(!running || !!jobError || !JOB_ID.test(jobId)) && <p><Button variant="secondary" disabled={busy} onClick={() => { setParams({}); setJob(null); setJobError('') }}>Dismiss task</Button></p>}
    </section>}
    <section className={a.card}>
      <form onSubmit={submit} className={s.search}>
        <Select label="Search by" value={mode} onChange={event => setMode(event.target.value)}><option value="title">Series title</option><option value="id">TMDB TV ID</option></Select>
        <label htmlFor="tmdb-series-query">Series title or TMDB ID</label><input id="tmdb-series-query" value={query} onChange={event => setQuery(event.target.value)} maxLength={120} placeholder={mode === 'id' ? 'TMDB TV ID' : 'Series title'} />
        <Button type="submit" loading={searching}>Search TMDB</Button>
      </form>
      {error && <p role="alert">{error}</p>}{searching && <Skeleton height="12rem" label="Searching TMDB series" />}
      {results && <><p role="status">Page {results.page} of {Math.max(1, results.totalPages)}</p>
        {results.items.length ? <ul className={s.results}>{results.items.map(item => <li key={item.tmdbId}>{item.poster && <img src={item.poster} alt="" loading="lazy" />}<div><h2>{item.title}</h2><p>{item.releaseYear ?? 'Year unavailable'} · TMDB TV {item.tmdbId}</p><Button variant="secondary" onClick={() => open(item.tmdbId)}>Preview {item.title}</Button></div></li>)}</ul> : <EmptyState title="No matching series" description="Try another title or a TMDB TV ID." />}
        <div className={s.pagination}><Button variant="secondary" disabled={results.page <= 1} onClick={() => search(request!.q, results.page - 1)}>Previous page</Button><Button variant="secondary" disabled={results.page >= Math.min(results.totalPages, 500)} onClick={() => search(request!.q, results.page + 1)}>Next page</Button></div>
      </>}
    </section>
    <p className={s.attribution}><img src={tmdbLogo} alt="TMDB logo" />This product uses the TMDB API but is not endorsed or certified by TMDB. <Link to="/credits">Credits</Link></p>
    <Drawer open={selected !== null} title={series?.title || 'TMDB series preview'} closeDisabled={busy} onOpenChange={value => { if (!value) setSelected(null) }}>
      {previewLoading && <Skeleton height="18rem" label="Loading TMDB series details" />}
      {previewError && <p role="alert">{previewError}</p>}
      {previewError && !series && !previewLoading && selected !== null && <Button variant="secondary" onClick={() => open(selected)}>Retry details</Button>}
      {series && preview && <>
        {series.poster && <img className={s.poster} src={series.poster} alt={`${series.title} poster`} />}
        <p>{series.synopsis || 'No synopsis supplied.'}</p><p>{series.releaseYear ?? 'Year unavailable'} · TMDB TV {series.tmdbId}</p>
        <p>{preview.seasons.length} regular seasons · {preview.seasons.reduce((total, season) => total + season.episodeCount, 0)} episodes listed on TMDB</p>
        <ul>{preview.seasons.map(season => <li key={season.number}><strong>{season.title}</strong> — Season {season.number}, {season.episodeCount} episodes</li>)}</ul>
        {preview.specialsExcluded && <p>Season 0 (specials) is excluded from this import.</p>}
        {!preview.importable && <p role="alert">This hierarchy is outside the supported limits: up to 50 seasons and 1,000 episodes, numbered 1–999.</p>}
        <p>All imported content stays in draft. Episode videos must be uploaded separately.</p>
        <p><a href={`https://www.themoviedb.org/tv/${series.tmdbId}`} target="_blank" rel="noreferrer">View on TMDB</a></p>
        {preview.importedSeriesId ? <Link to={`/admin/movies/${preview.importedSeriesId}`}>Open existing series</Link>
          : <Button loading={busy} disabled={busy || running || !preview.importable} onClick={() => void enqueue(series.tmdbId)}>Import series as drafts</Button>}
      </>}
    </Drawer>
  </main>
}
