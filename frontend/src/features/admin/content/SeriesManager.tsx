import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Checkbox, Input, Textarea } from '../../../ui'
import { ApiError, identity } from '../../../services/identity'
import type { EpisodeInput, SeasonInput } from '../../../services/admin'
import type { Episode, Season } from '../../../services/series'
import { useAdminData } from '../useAdminData'
import { useAdminResource } from './useAdminResource'
import { SourceAvailability } from './SourceAvailability'
import { useSourceAvailability } from './useSourceAvailability'
import { ambiguousWrite, contentError } from './movieModel'
import a from '../Admin.module.css'
import s from './Content.module.css'

type Run = (write: () => Promise<unknown>, current?: () => Promise<boolean>) => Promise<void>
const episodeInput = (episode: Episode): EpisodeInput => ({ number: episode.number, title: episode.title, synopsis: episode.synopsis, releaseYear: episode.releaseYear, published: episode.published, poster: episode.poster })
function validNumber(value: string) { const number = Number(value); if (!/^\d+$/.test(value) || number < 1 || number > 999) throw new Error('Use a whole number between 1 and 999.'); return number }
function validTitle(value: string) { const title = value.trim(); if (!title || [...title].length > 200) throw new Error('Enter a title of 1–200 characters.'); return title }

export function SeriesManager({ seriesId }: { seriesId: string }) {
  const read = useCallback((signal: AbortSignal) => identity.adminSeasons(seriesId, signal), [seriesId])
  const resource = useAdminResource(`series-admin:${seriesId}`, read), admin = useAdminData()
  const episodes = useMemo(() => resource.data?.seasons.flatMap(season => season.episodes), [resource.data])
  const sources = useSourceAvailability(episodes)
  const [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [error, setError] = useState('')
  const pending = useRef(false), mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const run: Run = async (write, current) => {
    if (pending.current || blocked) return
    pending.current = true; setBusy(true); setError('')
    let writing = false
    try {
      if (current && !await current()) { if (mounted.current) { setBlocked(true); setError('This season or episode changed. Reload seasons before saving.'); } return }
      if (!mounted.current) return
      writing = true; await write()
      if (mounted.current) { admin.refresh(); resource.reload() }
    } catch (failure) {
      if (mounted.current) {
        const uncertain = writing && ambiguousWrite(failure)
        setBlocked(uncertain || failure instanceof ApiError && failure.status === 409)
        setError(uncertain ? 'The change may have been applied. Reload seasons to verify before making another change.' : failure instanceof Error && !(failure instanceof ApiError) && !writing ? failure.message : contentError(failure))
        admin.reportFailure(failure)
      }
    } finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  const checkSeason = (season: Season) => async () => { const latest = await identity.adminSeasons(seriesId); return JSON.stringify(latest.seasons.find(item => item.id === season.id)) === JSON.stringify(season) }
  const checkEpisode = (episode: Episode) => async () => { const latest = await identity.adminSeasons(seriesId); return JSON.stringify(latest.seasons.flatMap(item => item.episodes).find(item => item.id === episode.id)) === JSON.stringify(episode) }
  return <section className={a.card} aria-label="Seasons and episodes"><h2>Seasons and episodes</h2><p>Upload full video using each episode ID. The series accepts a trailer; it has no full-video source. Publishing an episode requires a published series before viewers can see it. Delete episode sources in Upload Studio and wait for cleanup before deleting the episode.</p>{resource.loading ? <p>Loading seasons…</p> : resource.error ? <p role="alert">{resource.error}</p> : <fieldset disabled={busy || blocked} className={s.formFields}>{resource.data?.seasons.map(season => <section className={s.season} key={season.id}><h3>Season {season.number}: {season.title}</h3><SeasonForm season={season} onSave={input => run(() => identity.adminReplaceSeason(season.id, input), checkSeason(season))} /><Button variant="danger" disabled={season.episodes.length > 0} onClick={() => void run(() => identity.adminDeleteSeason(season.id), checkSeason(season))}>Delete empty season {season.number}</Button>{season.episodes.map(episode => <div className={s.episode} key={episode.id}><SourceAvailability movie={episode} value={sources[episode.id]} /><div className={a.actions}><Link aria-label={`Upload episode ${episode.number}`} to={`/admin/uploads?movieId=${encodeURIComponent(episode.id)}&kind=FULL`}>Upload episode {episode.number}</Link></div><details><summary>Episode {episode.number}: {episode.title} — {episode.published ? 'Published' : 'Draft'}</summary><EpisodeForm episode={episode} onSave={input => run(() => identity.adminReplaceEpisode(episode.id, input), checkEpisode(episode))} /><div className={a.actions}><Button variant="secondary" onClick={() => void run(() => identity.adminReplaceEpisode(episode.id, { ...episodeInput(episode), published: !episode.published }), checkEpisode(episode))}>{episode.published ? 'Unpublish' : 'Publish'} {episode.title}</Button><Link to={`/admin/uploads?movieId=${encodeURIComponent(episode.id)}&kind=TRAILER`}>Upload episode trailer</Link></div><EpisodeDelete episode={episode} run={run} current={checkEpisode(episode)} /></details></div>)}<h4>Add episode to season {season.number}</h4><EpisodeForm onSave={input => run(() => identity.adminCreateEpisode(season.id, input))} /></section>)}<h3>Add season</h3><SeasonForm onSave={input => run(() => identity.adminCreateSeason(seriesId, input))} /></fieldset>}{error && <p role="alert" className={s.error}>{error}</p>}<Button variant="secondary" disabled={busy} onClick={() => { setBlocked(false); setError(''); resource.reload() }}>Reload seasons</Button></section>
}
function SeasonForm({ season, onSave }: { season?: Season; onSave: (input: SeasonInput) => Promise<void> }) {
  const [number, setNumber] = useState(String(season?.number ?? 1)), [title, setTitle] = useState(season?.title || ''), [error, setError] = useState('')
  return <form className={s.fields} onSubmit={event => { event.preventDefault(); try { const input = { number: validNumber(number), title: validTitle(title) }; setError(''); void onSave(input) } catch (failure) { setError((failure as Error).message) } }}><Input label="Season number" type="number" min={1} max={999} required value={number} onChange={event => setNumber(event.target.value)} /><Input label="Season title" required maxLength={400} value={title} onChange={event => setTitle(event.target.value)} />{error && <p role="alert">{error}</p>}<Button type="submit">{season ? 'Save season' : 'Create season'}</Button></form>
}
function EpisodeForm({ episode, onSave }: { episode?: Episode; onSave: (input: EpisodeInput) => Promise<void> }) {
  const [number, setNumber] = useState(String(episode?.number ?? 1)), [title, setTitle] = useState(episode?.title || ''), [synopsis, setSynopsis] = useState(episode?.synopsis || ''), [year, setYear] = useState(episode?.releaseYear == null ? '' : String(episode.releaseYear)), [poster, setPoster] = useState(episode?.poster || ''), [published, setPublished] = useState(episode?.published || false), [error, setError] = useState('')
  return <form className={s.fields} onSubmit={event => { event.preventDefault(); try {
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1888 || Number(year) > 2100)) throw new Error('Release year must be between 1888 and 2100, or blank.')
    if (poster && !(poster.startsWith('/') && !poster.startsWith('//')) && !/^https:\/\//i.test(poster)) throw new Error('Poster must use HTTPS or a root-relative path.')
    if ([...synopsis].length > 4000) throw new Error('Synopsis must contain at most 4,000 characters.')
    const input = { number: validNumber(number), title: validTitle(title), synopsis: synopsis.trim(), releaseYear: year ? Number(year) : null, poster: poster.trim() || null, published }; setError(''); void onSave(input)
  } catch (failure) { setError((failure as Error).message) } }}><Input label="Episode number" type="number" min={1} max={999} value={number} required onChange={event => setNumber(event.target.value)} /><Input label="Episode title" required maxLength={400} value={title} onChange={event => setTitle(event.target.value)} /><Textarea label="Episode synopsis" maxLength={8000} value={synopsis} onChange={event => setSynopsis(event.target.value)} /><Input label="Episode release year" type="number" min={1888} max={2100} value={year} onChange={event => setYear(event.target.value)} /><Input label="Episode poster" hint="Leave blank to inherit the series poster." value={poster} onChange={event => setPoster(event.target.value)} /><Checkbox label="Episode published" checked={published} onChange={event => setPublished(event.target.checked)} />{error && <p role="alert">{error}</p>}<Button type="submit">{episode ? 'Save episode' : 'Create episode'}</Button></form>
}
function EpisodeDelete({ episode, run, current }: { episode: Episode; run: Run; current: () => Promise<boolean> }) {
  const [confirm, setConfirm] = useState(false)
  return confirm ? <div><p>Delete “{episode.title}” permanently? Existing media may prevent deletion.</p><Button variant="danger" onClick={() => void run(() => identity.adminDeleteEpisode(episode.id), current)}>Delete episode permanently</Button><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel deletion</Button></div> : <Button variant="danger" onClick={() => setConfirm(true)}>Delete {episode.title}</Button>
}
