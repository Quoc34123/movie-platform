import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import type { PlaybackSession, PlaybackMode } from '../../services/playback'
import { MediaPlayer } from '../media/MediaPlayer'
import { closePlayback, playbackWrite } from './playbackLifecycle'
import { progressRecorder, type ProgressRecorder } from './progressRecorder'
import styles from '../../App.module.css'

export function WatchPage({ account }: { account: Account | null }) {
  const { movieId = '' } = useParams()
  const [search, setSearch] = useSearchParams()
  const selection = search.get('profile')
  const mode = search.get('mode') ?? 'FULL'
  if (!account) return <Navigate to="/login" replace />
  if (mode !== 'FULL' && mode !== 'TRAILER') return <main className={styles.page}><p className={styles.error} role="alert">Unknown playback type. Open the film page and choose a trailer or full film.</p><Link to={`/movies/${movieId}`}>Back to film</Link></main>
  const selected = account.profiles.find(item => item.id === selection)
  if (selection !== null && !selected) return <main className={styles.page}><p className={styles.error} role="alert">This viewing profile is no longer available. Choose your default profile or manage your profiles before starting playback.</p>
    <Link to={`/watch/${movieId}?mode=${mode}`}>Use your default profile</Link> · <Link to="/profiles">Manage profiles</Link></main>
  const profile = selected ?? account.profiles[0]
  const trailer = mode === 'TRAILER'
  return <main className={styles.page} style={{ width: 'min(960px, calc(100% - 32px))' }}><div className={styles.intro}><span className={styles.tag}>MOVIE NIGHT</span><h1>{trailer ? 'Watch trailer' : 'Watch film'}</h1><p>{trailer ? 'Trailers are available to Free and Premium accounts after email verification.' : 'Premium full-film playback. Verify your email and activate a sandbox subscription first.'} Up to two signed-in devices can play at once.</p></div>
    <section className={styles.card}><label className={styles.field}>Viewing profile<select value={profile?.id ?? ''} onChange={event => {
      const next = new URLSearchParams(search); next.set('profile', event.target.value); setSearch(next, { replace: true })
    }}>
      {account.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {profile && <Playback key={`${mode}:${profile.id}:${movieId}`} profileId={profile.id} movieId={movieId} mode={mode} verified={account.emailVerified} />}
      <p><Link to={`/movies/${movieId}`}>Back to film</Link> · <Link to="/subscription">Subscription</Link> · <Link to="/settings">Email verification</Link></p>
      {trailer ? <p>Trailer playback does not change your saved full-film position. <Link to={`/watch/${movieId}${profile ? `?profile=${encodeURIComponent(profile.id)}` : ''}`}>Watch the full film with Premium</Link></p>
        : <p>Position is saved every ten seconds while connected. <Link to="/continue-watching">Continue Watching</Link> keeps unfinished films for each profile.</p>}
    </section></main>
}

function close(id: string) { return playbackWrite(() => closePlayback(id)) }

function Playback({ profileId, movieId, verified, mode }: { profileId: string; movieId: string; verified: boolean; mode: PlaybackMode }) {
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
  useEffect(() => {
    mounted.current = true
    const checkpoint = window.setInterval(() => recorder.current?.flush(), 10_000)
    return () => {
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
    } catch { if (mounted.current) setError(trailer ? 'Could not start the trailer. Check email verification, available device slots and whether a trailer is ready.' : 'Could not start playback. Check email verification, Premium access, available device slots and whether this film is ready.') }
    finally { if (mounted.current) setBusy(false) }
  }
  return <>
    {!verified && <p>Verify your email before starting playback.</p>}
    {!session ? <button className={styles.primary} disabled={busy || !verified} onClick={() => void start()}>{trailer ? 'Start trailer' : 'Start Premium playback'}</button>
      : <><MediaPlayer grant={session} label={trailer ? 'Trailer playback' : 'Premium playback'} expiredText="Playback session expired." resumePosition={resume}
        onPosition={trailer ? undefined : position => recorder.current?.position(position)} onCheckpoint={trailer ? undefined : () => recorder.current?.flush()}
        onFailure={() => stop('Playback stopped. Start again or check your account.')} /><button onClick={() => stop()}>Stop playback</button></>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {progressWarning && <p className={styles.error} role="status">{progressWarning}</p>}
  </>
}
