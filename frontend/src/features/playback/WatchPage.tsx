import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import type { PlaybackSession } from '../../services/playback'
import { MediaPlayer } from '../media/MediaPlayer'
import { closePlayback, playbackWrite } from './playbackLifecycle'
import styles from '../../App.module.css'

export function WatchPage({ account }: { account: Account | null }) {
  const { movieId = '' } = useParams()
  const [selection, setSelection] = useState('')
  if (!account) return <Navigate to="/login" replace />
  const profile = account.profiles.find(item => item.id === selection) ?? account.profiles[0]
  return <main className={styles.page} style={{ width: 'min(960px, calc(100% - 32px))' }}><div className={styles.intro}><span className={styles.tag}>MOVIE NIGHT</span><h1>Watch film</h1><p>Premium full-film playback. Verify your email and activate a sandbox subscription first. Up to two signed-in devices can play at once.</p></div>
    <section className={styles.card}><label className={styles.field}>Viewing profile<select value={profile?.id ?? ''} onChange={event => setSelection(event.target.value)}>
      {account.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {profile && <Playback key={`${profile.id}:${movieId}`} profileId={profile.id} movieId={movieId} verified={account.emailVerified} />}
      <p><Link to={`/movies/${movieId}`}>Back to film</Link> · <Link to="/subscription">Subscription</Link> · <Link to="/settings">Email verification</Link></p>
      <p>Free trailers and watch progress are coming next. Playback does not save a resume position yet.</p>
    </section></main>
}

function close(id: string) { return playbackWrite(() => closePlayback(id)) }

function Playback({ profileId, movieId, verified }: { profileId: string; movieId: string; verified: boolean }) {
  const [session, setSession] = useState<PlaybackSession | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = useRef<string | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; if (current.current) void close(current.current).catch(() => {}); current.current = null }
  }, [])
  const stop = useCallback((message = '') => {
    const id = current.current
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
    setBusy(true); setError('')
    try {
      await playbackWrite(async () => {
        if (!mounted.current) return
        const value = await identity.startPlayback(profileId, movieId)
        if (!mounted.current) { await closePlayback(value.id); return }
        current.current = value.id; setSession(value)
      })
    } catch { if (mounted.current) setError('Could not start playback. Check email verification, Premium access, available device slots and whether this film is ready.') }
    finally { if (mounted.current) setBusy(false) }
  }
  return <>
    {!verified && <p>Verify your email before starting playback.</p>}
    {!session ? <button className={styles.primary} disabled={busy || !verified} onClick={() => void start()}>Start Premium playback</button>
      : <><MediaPlayer grant={session} label="Premium playback" expiredText="Playback session expired." onFailure={() => stop('Playback stopped. Start again or check your account.')} /><button onClick={() => stop()}>Stop playback</button></>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </>
}
