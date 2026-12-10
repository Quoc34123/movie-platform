import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import type { ContinueMovie } from '../../services/activity'
import styles from './MyListPages.module.css'

export function ContinueWatching({ account }: { account: Account | null }) {
  const [selection, setSelection] = useState('')
  if (!account) return <Navigate to="/login" replace />
  const profile = account.profiles.find(item => item.id === selection) ?? account.profiles[0]
  return <main className={styles.page}><span className={styles.tag}>PICK UP WHERE YOU LEFT OFF</span><h1>Continue Watching</h1>
    <p>Your unfinished films, saved separately for each profile. Premium is required to resume a full film.</p>
    {profile && <><label className={styles.profile}>Viewing profile<select value={profile.id} onChange={event => setSelection(event.target.value)}>
      {account.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <ProgressList key={profile.id} profile={profile.id} /></>}
    <p><Link to="/browse">Browse films</Link></p>
  </main>
}

function ProgressList({ profile }: { profile: string }) {
  const [items, setItems] = useState<ContinueMovie[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    identity.continueWatching(profile, cursor).then(page => {
      if (!active) return
      setItems(previous => cursor ? [...previous, ...page.items.filter(item => !previous.some(old => old.movieId === item.movieId))] : page.items)
      setNext(page.nextCursor)
    }).catch(() => { if (active) setError('Could not load your saved positions. Please try again.') })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [profile, cursor, attempt])
  return <><div className={styles.grid}>{items.map(movie => <article className={styles.movie} key={movie.movieId}>
    <h2>{movie.title}</h2><p>{Math.floor(movie.positionSeconds / 60)} of {Math.ceil(movie.durationSeconds / 60)} minutes</p>
    <progress max={movie.durationSeconds} value={movie.positionSeconds} aria-label={`${movie.title} progress`} />
    <Link to={`/watch/${movie.movieId}?profile=${encodeURIComponent(profile)}`}>Resume {movie.title}</Link>
  </article>)}</div>
    {busy && <p role="status">Loading saved positions…</p>}
    {error && <div className={styles.error} role="alert">{error}<button disabled={busy} onClick={() => { setBusy(true); setError(''); setAttempt(value => value + 1) }}>Try again</button></div>}
    {!busy && !error && !items.length && !next && <p>No unfinished films yet. Start a film to save your place.</p>}
    {next && !error && <button disabled={busy} onClick={() => { setBusy(true); setCursor(next); setError('') }}>Load more</button>}
  </>
}
