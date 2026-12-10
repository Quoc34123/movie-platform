import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import type { PlaybackSession } from '../../services/playback'
import { MediaPlayer } from '../media/MediaPlayer'
import { closePlayback, playbackWrite } from './playbackLifecycle'
import { progressRecorder, type ProgressRecorder } from './progressRecorder'
import styles from '../../App.module.css'

export function WatchPage({ account }: { account: Account | null }) {
  const { movieId = '' } = useParams()
  const [search, setSearch] = useSearchParams()
  const selection = search.get('profile') ?? ''
  if (!account) return <Navigate to="/login" replace />
  const profile = account.profiles.find(item => item.id === selection) ?? account.profiles[0]
  return <main className={styles.page} style={{ width: 'min(960px, calc(100% - 32px))' }}><div className={styles.intro}><span className={styles.tag}>MOVIE NIGHT</span><h1>Watch film</h1><p>Premium full-film playback. Verify your email and activate a sandbox subscription first. Up to two signed-in devices can play at once.</p></div>
    <section className={styles.card}><label className={styles.field}>Viewing profile<select value={profile?.id ?? ''} onChange={event => setSearch({ profile: event.target.value }, { replace: true })}>
      {account.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {profile && <Playback key={`${profile.id}:${movieId}`} profileId={profile.id} movieId={movieId} verified={account.emailVerified} />}
      <p><Link to={`/movies/${movieId}`}>Back to film</Link> · <Link to="/subscription">Subscription</Link> · <Link to="/settings">Email verification</Link></p>
      <p>Position is saved every ten seconds while connected. <Link to="/continue-watching">Continue Watching</Link> keeps unfinished films for each profile. Free trailers are coming next.</p>
    </section></main>
}

function close(id: string) { return playbackWrite(() => closePlayback(id)) }

function Playback({ profileId, movieId, verified }: { profileId: string; movieId: string; verified: boolean }) {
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
        .then(value => { if (value && active && mounted.current) setSession(value) })
        .catch(() => { if (active && mounted.current) stop('Playback stopped. Your session or access could not be renewed. Check your account and start again.') })
    }, Math.min(60_000, Math.max(0, Date.parse(session.expiresAt) - Date.now() - 20_000)))
    return () => { active = false; window.clearTimeout(timer) }
  }, [session, stop])
  async function start() {
    setBusy(true); setError(''); setProgressWarning(''); progressOwner.current = null
    try {
      await playbackWrite(async () => {
        if (!mounted.current) return
        const value = await identity.startPlayback(profileId, movieId)
        if (!mounted.current) { await closePlayback(value.id); return }
        const recording = await progressRecorder(profileId, movieId, value.id, value.writeEpoch, message => {
          if (mounted.current && progressOwner.current === recording) setProgressWarning(message)
        })
        if (!mounted.current) { await closePlayback(value.id); return }
        recorder.current = recording; progressOwner.current = recording; setResume(recording.resumePosition); setProgressWarning(recording.initialWarning)
        current.current = value.id; setSession(value)
      })
    } catch { if (mounted.current) setError('Could not start playback. Check email verification, Premium access, available device slots and whether this film is ready.') }
    finally { if (mounted.current) setBusy(false) }
  }
  return <>
    {!verified && <p>Verify your email before starting playback.</p>}
    {!session ? <button className={styles.primary} disabled={busy || !verified} onClick={() => void start()}>Start Premium playback</button>
      : <><MediaPlayer grant={session} label="Premium playback" expiredText="Playback session expired." resumePosition={resume}
        onPosition={position => recorder.current?.position(position)} onCheckpoint={() => recorder.current?.flush()}
        onFailure={() => stop('Playback stopped. Start again or check your account.')} /><button onClick={() => stop()}>Stop playback</button></>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {progressWarning && <p className={styles.error} role="status">{progressWarning}</p>}
  </>
}
