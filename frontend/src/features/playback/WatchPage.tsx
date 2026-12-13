import { LoginRedirect } from '../auth/AuthRedirect'
import { readPreferences } from '../account/playbackPreferences'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, identity, type Account } from '../../services/identity'
import type { PlaybackSession, PlaybackMode } from '../../services/playback'
import { MediaPlayer } from '../media/MediaPlayer'
import { closePlayback, playbackWrite } from './playbackLifecycle'
import { progressRecorder, type ProgressRecorder } from './progressRecorder'
import { Button, Select } from '../../ui'
import { Film } from 'lucide-react'
import { catalog } from '../../services/catalog'
import styles from './Player.module.css'

export function WatchPage({ account }: { account: Account | null }) {
  const { movieId = '' } = useParams()
  const [search, setSearch] = useSearchParams()
  const selection = search.get('profile')
  const mode = search.get('mode') ?? 'FULL'
  const [film, setFilm] = useState({ id: '', title: '' })
  useEffect(() => { if (!account) return; const request = new AbortController(); void catalog.movie(movieId, request.signal).then(movie => { if (!request.signal.aborted) setFilm({ id: movieId, title: movie.title }) }).catch(() => {}); return () => request.abort() }, [movieId, account])
  if (!account) return <LoginRedirect />
  if (mode !== 'FULL' && mode !== 'TRAILER') return <main className={styles.watchPage}><p className={styles.message} role="alert">Unknown playback type. Open the film page and choose a trailer or full film.</p><Link to={`/movies/${movieId}`}>Back to film</Link></main>
  const selected = account.profiles.find(item => item.id === selection)
  if (selection !== null && !selected) return <main className={styles.watchPage}><p className={styles.message} role="alert">This viewing profile is no longer available. Choose your default profile or manage your profiles before starting playback.</p>
    <Link to={`/watch/${movieId}?mode=${mode}`}>Use your default profile</Link> · <Link to="/profiles">Manage profiles</Link></main>
  const profile = selected ?? account.profiles[0]
  const trailer = mode === 'TRAILER'
  return <main className={styles.watchPage}><header className={styles.watchHeader}><div><span className={styles.eyebrow}>{trailer ? 'TRAILER' : 'THE SCREENING ROOM'}</span><h1>{film.id === movieId ? film.title : trailer ? 'Watch trailer' : 'Watch film'}</h1></div><Select label="Viewing profile" value={profile?.id ?? ''} disabled={!profile} onChange={event => {
    const next = new URLSearchParams(search); next.set('profile', event.target.value); setSearch(next, { replace: true })
  }}>{account.profiles.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</Select></header>
    <section className={styles.stage} aria-label="Video screening room">{profile ? <Playback key={`${mode}:${profile.id}:${movieId}`} profileId={profile.id} movieId={movieId} mode={mode} verified={account.emailVerified} preferenceScope={account.id} /> : <div className={styles.startup}><h2>Choose your viewing identity</h2><p>A profile keeps your watch progress separate.</p><Link to="/profiles">Create a profile</Link></div>}</section>
    <div className={styles.watchInfo}><p>{trailer ? 'Trailers are available after email verification and do not change your full-film position.' : 'Premium full-film playback. Your position is saved every ten seconds and when you pause or seek.'} Up to two signed-in devices can play at once.</p><nav aria-label="Playback help"><Link to={`/movies/${encodeURIComponent(movieId)}`}>Back to film</Link><Link to="/subscription">Subscription</Link><Link to="/settings">Email verification</Link></nav></div>
    <p className={styles.message}>Episode navigation and next-episode autoplay are unavailable: the current catalog supplies movies only.</p>
  </main>
}

function close(id: string) { return playbackWrite(() => closePlayback(id)) }

export function Playback({ profileId, movieId, verified, mode, preferenceScope }: { profileId: string; movieId: string; verified: boolean; mode: PlaybackMode; preferenceScope?: string }) {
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
  return <>
    {!session ? <div className={styles.startup}><Film size={40} strokeWidth={1} aria-hidden="true" /><h2>{trailer ? 'A first look at the story' : 'Your movie night starts here'}</h2><p>{verified ? trailer ? 'Start the available trailer. Your full-film position stays untouched.' : 'Start your secure Premium session. Your saved position will be restored when available.' : 'Verify your email before starting playback.'}</p><Button loading={busy} disabled={!verified} onClick={() => void start()}>{trailer ? 'Start trailer' : 'Start Premium playback'}</Button></div>
      : <><MediaPlayer preferences={preferences} grant={session} label={trailer ? 'Trailer playback' : 'Premium playback'} expiredText="Playback session expired. Start again to request fresh access." resumePosition={resume}
        onPosition={trailer ? undefined : position => recorder.current?.position(position)} onCheckpoint={trailer ? undefined : () => recorder.current?.flush()}
        onFailure={() => stop('Playback stopped. The media may be unavailable or your access may have expired. Start again, or check your account.')} /><Button variant="ghost" className={styles.stop} onClick={() => stop()}>Stop playback</Button></>}
    {error && <div className={styles.message} role="alert"><p>{error}</p><Link to="/login">Sign in</Link> · <Link to="/subscription">Check subscription</Link> · <Link to={`/movies/${encodeURIComponent(movieId)}`}>Back to film</Link></div>}
    {progressWarning && <p className={styles.message} role="status">{progressWarning}</p>}
  </>
}
