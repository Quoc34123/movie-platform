import { series } from '../../services/series'
import { useDetailResource } from '../movie-detail/useDetailResource'
import { watchHref } from '../home/homeModel'
import { LoginRedirect } from '../auth/AuthRedirect'
import { readPreferences } from '../account/playbackPreferences'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, identity, type Account } from '../../services/identity'
import type { PlaybackSession, PlaybackMode } from '../../services/playback'
import { MediaPlayer } from '../media/MediaPlayer'
import { closePlayback, playbackWrite } from './playbackLifecycle'
import { progressRecorder, type ProgressRecorder } from './progressRecorder'
import { Button, Select } from '../../ui'
import { Film } from 'lucide-react'
import { catalog } from '../../services/catalog'
import styles from './Player.module.css'
import { useViewingProfile } from '../profiles/useViewingProfile'
import { EpisodePicker } from '../movie-detail/EpisodePicker'

export function WatchPage({ account }: { account: Account | null }) {
  const { movieId = '' } = useParams()
  const [search, setSearch] = useSearchParams()
  const selection = search.get('profile')
  const { profile: viewing, selectProfile } = useViewingProfile(account)
  const mode = search.get('mode') ?? 'FULL'
  const navigate = useNavigate()
  const selected = account?.profiles.find(item => item.id === selection)
  const profile = selection !== null ? selected : viewing
  const profileId = profile?.id
  const [autoplay, setAutoplay] = useState(false)
  const [advance, setAdvance] = useState<{ id: string; profile: string } | null>(null)
  const [renderedMovieId, setRenderedMovieId] = useState(movieId)
  const loadFilm = useCallback((signal: AbortSignal) => catalog.movie(movieId, signal), [movieId])
  const film = useDetailResource(movieId, account ? loadFilm : null)
  const isSeries = mode === 'FULL' && film.data?.contentType === 'SERIES'
  const loadResume = useCallback((signal: AbortSignal) => identity.seriesResume(profileId!, movieId, signal), [profileId, movieId])
  const resume = useDetailResource(`${profile?.id}:${movieId}`, isSeries && profile ? loadResume : null)
  const loadContext = useCallback((signal: AbortSignal) => series.context(movieId, signal), [movieId])
  const context = useDetailResource(movieId, mode === 'FULL' && film.data?.contentType === 'EPISODE' ? loadContext : null)
  const seriesId = isSeries ? movieId : context.data?.series.id
  const loadSeasons = useCallback((signal: AbortSignal) => series.seasons(seriesId!, signal), [seriesId])
  const seasons = useDetailResource(seriesId || '', mode === 'FULL' && seriesId ? loadSeasons : null)
  const loadEpisodeProgress = useCallback((signal: AbortSignal) => identity.seriesResume(profileId!, seriesId!, signal), [profileId, seriesId])
  const episodeProgress = useDetailResource(`${profileId}:${seriesId}`, !isSeries && seriesId && profileId ? loadEpisodeProgress : null)
  useEffect(() => {
    if (isSeries && resume.data?.episodeId && profile) navigate(watchHref(resume.data.episodeId, profile.id), { replace: true })
  }, [isSeries, resume.data, profile, navigate])
  if (renderedMovieId !== movieId) {
    setRenderedMovieId(movieId)
    if (advance && advance.id !== movieId) setAdvance(null)
  }
  function nextEpisode(id: string, automatic = false) {
    if (!profile) return
    setAdvance(automatic ? { id, profile: profile.id } : null)
    navigate(watchHref(id, profile.id))
  }
  if (!account) return <LoginRedirect />
  if (mode !== 'FULL' && mode !== 'TRAILER') return <main className={styles.watchPage}><p className={styles.message} role="alert">Unknown playback type. Open the film page and choose a trailer or full film.</p><Link to={`/movies/${movieId}`}>Back to film</Link></main>
  if (selection !== null && !selected) return <main className={styles.watchPage}><p className={styles.message} role="alert">This viewing profile is no longer available. Choose your default profile or manage your profiles before starting playback.</p>
    <Link to={`/watch/${movieId}?mode=${mode}`}>Use your default profile</Link> / <Link to="/profiles">Manage profiles</Link></main>
  const trailer = mode === 'TRAILER'
  return <main className={styles.watchPage}><header className={styles.watchHeader}><div><span className={styles.eyebrow}>{trailer ? 'TRAILER' : 'THE SCREENING ROOM'}</span><h1>{film.data?.title || (trailer ? 'Watch trailer' : 'Watch film')}</h1></div><Select label="Viewing profile" value={profile?.id ?? ''} disabled={!profile} onChange={event => {
    setAdvance(null); selectProfile(event.target.value)
    const next = new URLSearchParams(search); next.set('profile', event.target.value); setSearch(next, { replace: true })
  }}>{account.profiles.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</Select></header>
    <section className={styles.stage} aria-label="Video screening room">{film.loading ? <p role="status">Loading title...</p> : film.error ? <div role="alert"><p>Could not load this title.</p><Button onClick={film.retry}>Retry title</Button></div> : isSeries ? <div className={styles.startup}>{resume.loading ? <p role="status">Finding your next episode...</p> : resume.error ? <><p role="alert">Could not load series progress.</p><Button onClick={resume.retry}>Retry episodes</Button></> : <p>{profile ? 'No episodes are available yet.' : 'Choose a viewing profile to watch episodes.'}</p>}</div> : profile ? <Playback key={`${mode}:${profile.id}:${movieId}`} profileId={profile.id} movieId={movieId} mode={mode} verified={account.emailVerified} preferenceScope={account.id} autoStart={!trailer && advance?.id === movieId && advance.profile === profile.id} onEnded={!trailer && context.data?.next && autoplay ? () => nextEpisode(context.data!.next!.id, true) : undefined} /> : <div className={styles.startup}><h2>Choose your viewing identity</h2><p>A profile keeps your watch progress separate.</p><Link to="/profiles">Create a profile</Link></div>}</section>
    <div className={styles.watchInfo}><p>{trailer ? 'Trailers are available after email verification and do not change your full-film position.' : 'Premium full-film playback. Your position is saved every ten seconds and when you pause or seek.'} Up to two signed-in devices can play at once.</p><nav aria-label="Playback help"><Link to={`/movies/${encodeURIComponent(movieId)}`}>Back to film</Link><Link to="/subscription">Subscription</Link><Link to="/settings">Email verification</Link></nav></div>
    {!trailer && context.data && <div className={styles.watchInfo}><p><Link to={`/movies/${encodeURIComponent(context.data.series.id)}?profile=${encodeURIComponent(profile?.id || '')}`}>{context.data.series.title}</Link> / Season {context.data.episode.seasonNumber}, Episode {context.data.episode.number}: {context.data.episode.title}</p><nav aria-label="Episode navigation">{context.data.previous && <Link to={watchHref(context.data.previous.id, profile?.id)} onClick={() => setAdvance(null)}>Previous episode</Link>}{context.data.next && <Link to={watchHref(context.data.next.id, profile?.id)} onClick={() => setAdvance(null)}>Next episode</Link>}</nav><label><input type="checkbox" checked={autoplay} onChange={event => setAutoplay(event.target.checked)} />Autoplay next episode</label><p>When enabled, the next episode starts after this one ends. Your browser may ask you to press Play.</p></div>}
    {!trailer && context.error && <p role="status">Episode navigation is unavailable. <Button variant="ghost" onClick={context.retry}>Retry episode navigation</Button></p>}
    {!trailer && seriesId && <div className={styles.episodeSection}>
      {seasons.loading ? <p role="status">Loading episodes...</p> : seasons.error ? <div role="status"><p>Could not load episodes.</p><Button variant="secondary" onClick={seasons.retry}>Retry episode list</Button></div> : <EpisodePicker key={`${seriesId}:${profileId}`} seasons={seasons.data?.seasons || []} profileId={profileId} progress={(isSeries ? resume : episodeProgress).data?.progress} currentEpisodeId={context.data?.episode.id} />}
    </div>}
  </main>
}

function close(id: string) { return playbackWrite(() => closePlayback(id)) }

export function Playback({ profileId, movieId, verified, mode, preferenceScope, onEnded, autoStart = false }: { profileId: string; movieId: string; verified: boolean; mode: PlaybackMode; preferenceScope?: string; onEnded?: () => void; autoStart?: boolean }) {
  const [preferences] = useState(() => readPreferences(preferenceScope))
  const trailer = mode === 'TRAILER'
  const [session, setSession] = useState<PlaybackSession | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progressWarning, setProgressWarning] = useState('')
  const [resume, setResume] = useState(0)
  const recorder = useRef<ProgressRecorder | null>(null)
  const progressOwner = useRef<ProgressRecorder | null>(null)
  const current = useRef<string | null>(null)
  const mounted = useRef(false)
  const starting = useRef(false)
  const ended = useRef(false)
  const automatic = useRef(false)
  useEffect(() => {
    mounted.current = true
    const checkpoint = window.setInterval(() => recorder.current?.flush(), 10_000)
    const checkpointOnLeave = () => recorder.current?.flush()
    const hidden = () => { if (document.visibilityState === 'hidden') checkpointOnLeave() }
    window.addEventListener('pagehide', checkpointOnLeave); document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('pagehide', checkpointOnLeave); document.removeEventListener('visibilitychange', hidden)
      mounted.current = false; window.clearInterval(checkpoint)
      recorder.current?.flush(); recorder.current = null; progressOwner.current = null
      if (current.current) void close(current.current).catch(() => {}); current.current = null
    }
  }, [])
  const stop = useCallback((message = '') => {
    const id = current.current
    recorder.current?.flush(); recorder.current = null
    current.current = null; setSession(null); setError(message)
    if (!id) return
    setBusy(true)
    void close(id).catch(() => { if (mounted.current) setError('Could not confirm Stop. Start again to retry closing the previous session.') })
      .finally(() => { if (mounted.current) setBusy(false) })
  }, [])
  useEffect(() => {
    if (!session) return
    let active = true
    const timer = window.setTimeout(() => {
      playbackWrite(async () => active && mounted.current ? identity.renewPlayback(session.id) : null)
        .then(value => {
          if (value && active && mounted.current) {
            if ((value.mode ?? 'FULL') !== mode) throw new Error('Playback type changed')
            setSession(value)
          }
        })
        .catch(() => { if (active && mounted.current) stop('Playback stopped. Your session or access could not be renewed. Check your account and start again.') })
    }, Math.min(60_000, Math.max(0, Date.parse(session.expiresAt) - Date.now() - 20_000)))
    return () => { active = false; window.clearTimeout(timer) }
  }, [session, stop, mode])
  async function start() {
    if (starting.current) return
    starting.current = true
    ended.current = false
    setBusy(true); setError(''); setProgressWarning(''); progressOwner.current = null
    try {
      await playbackWrite(async () => {
        if (!mounted.current) return
        const value = trailer ? await identity.startPlayback(profileId, movieId, mode) : await identity.startPlayback(profileId, movieId)
        if (!mounted.current) { await closePlayback(value.id); return }
        if ((value.mode ?? 'FULL') !== mode) { await closePlayback(value.id); throw new Error('Playback type mismatch') }
        if (trailer) { current.current = value.id; setResume(0); setSession(value); return }
        const recording = await progressRecorder(profileId, movieId, value.id, value.writeEpoch, message => {
          if (mounted.current && progressOwner.current === recording) setProgressWarning(message)
        })
        if (!mounted.current) { await closePlayback(value.id); return }
        recorder.current = recording; progressOwner.current = recording; setResume(recording.resumePosition); setProgressWarning(recording.initialWarning)
        current.current = value.id; setSession(value)
      })
    } catch (error) { if (mounted.current) setError(error instanceof ApiError && error.status === 401 ? 'Your sign-in session expired. Sign in again before restarting playback.' : error instanceof ApiError && error.status === 403 ? 'Playback access was denied. Verify your email and check your subscription; full films require Premium.' : error instanceof ApiError && error.status === 404 ? 'This media is unavailable or is not ready yet. Choose another film or try again later.' : error instanceof ApiError && error.status === 409 ? 'A playback session or device limit prevents starting. Stop playback on another device and retry.' : trailer ? 'Could not start the trailer. Check email verification, available device slots and whether a trailer is ready.' : 'Could not start playback. Check email verification, Premium access, available device slots and whether this film is ready.') }
    finally { starting.current = false; if (mounted.current) setBusy(false) }
  }
  useEffect(() => {
    if (autoStart && !trailer && !automatic.current && verified) { automatic.current = true; void start() }
    // This is a one-time request for an ended-event transition in this keyed player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, trailer, verified])
  async function finishEpisode() {
    if (!onEnded || trailer || ended.current || !current.current) return
    ended.current = true
    const id = current.current
    recorder.current?.flush(); recorder.current = null; progressOwner.current = null
    current.current = null; setSession(null); setBusy(true)
    try {
      await close(id)
      if (mounted.current) onEnded()
    } catch { if (mounted.current) setError('Could not close this episode. Start again to retry before continuing.') }
    finally { if (mounted.current) setBusy(false) }
  }
  return <>
    {!session ? <div className={styles.startup}><Film size={40} strokeWidth={1} aria-hidden="true" /><h2>{trailer ? 'A first look at the story' : 'Your movie night starts here'}</h2><p>{verified ? trailer ? 'Start the available trailer. Your full-film position stays untouched.' : 'Start your secure Premium session. Your saved position will be restored when available.' : 'Verify your email before starting playback.'}</p><Button loading={busy} disabled={!verified} onClick={() => void start()}>{trailer ? 'Start trailer' : 'Start Premium playback'}</Button></div>
      : <><MediaPlayer preferences={preferences} grant={session} label={trailer ? 'Trailer playback' : 'Premium playback'} expiredText="Playback session expired. Start again to request fresh access." resumePosition={resume}
        onPosition={trailer ? undefined : position => recorder.current?.position(position)} onCheckpoint={trailer ? undefined : () => recorder.current?.flush()}
        onEnded={onEnded ? () => { void finishEpisode() } : undefined} autoPlay={autoStart && !trailer}
        onFailure={() => stop('Playback stopped. The media may be unavailable or your access may have expired. Start again, or check your account.')} /><Button variant="ghost" className={styles.stop} onClick={() => stop()}>Stop playback</Button></>}
    {error && <div className={styles.message} role="alert"><p>{error}</p><Link to="/login">Sign in</Link> / <Link to="/subscription">Check subscription</Link> / <Link to={`/movies/${encodeURIComponent(movieId)}`}>Back to film</Link></div>}
    {progressWarning && <p className={styles.message} role="status">{progressWarning}</p>}
  </>
}
