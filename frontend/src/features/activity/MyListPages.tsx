import { useEffect, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import type { SavedMovie } from '../../services/activity'
import styles from './MyListPages.module.css'

export function MyListPage({ account }: { account: Account | null }) {
  if (!account) return <Navigate to="/login" replace />
  return <ProfileLists account={account} />
}

function ProfileLists({ account }: { account: Account }) {
  const [selection, setSelection] = useState(account.profiles[0]?.id ?? '')
  const profile = account.profiles.find(item => item.id === selection) ?? account.profiles[0]
  return <main className={styles.page}><span className={styles.tag}>YOUR COLLECTION</span><h1>My List</h1><p>Films for your next movie night, saved separately for each profile.</p>
    {profile ? <><label className={styles.profile}>Viewing profile<select value={profile.id} onChange={event => setSelection(event.target.value)}>
      {account.profiles.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <ProfileList key={profile.id} profileId={profile.id} /></> : <Link to="/profiles">Manage profiles</Link>}
  </main>
}

function ProfileList({ profileId }: { profileId: string }) {
  const [items, setItems] = useState<SavedMovie[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    let active = true
    identity.myList(profileId).then(page => {
      if (active) { setItems(page.items); setNext(page.nextCursor) }
    }).catch(() => { if (active) setError('Could not load your list. Please try again.') })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [profileId, attempt])
  async function more() {
    setBusy(true); setError('')
    try {
      const page = await identity.myList(profileId, next)
      if (mounted.current) { setItems(previous => [...previous, ...page.items.filter(item => !previous.some(old => old.movieId === item.movieId))]); setNext(page.nextCursor) }
    } catch { if (mounted.current) setError('Could not load your list. Please try again.') }
    finally { if (mounted.current) setBusy(false) }
  }
  async function remove(movie: SavedMovie) {
    setBusy(true); setError('')
    try {
      await identity.removeMovie(profileId, movie.movieId)
      if (mounted.current) setItems(previous => previous.filter(item => item.movieId !== movie.movieId))
    } catch { if (mounted.current) setError('Could not remove this film. Please try again.') }
    finally { if (mounted.current) setBusy(false) }
  }
  return <>
    <div className={styles.grid}>{items.map(movie => <article className={styles.movie} key={movie.movieId}>
      <Link to={`/movies/${movie.movieId}`}><h2>{movie.title}</h2><span>{movie.releaseYear ?? 'Film'}</span></Link>
      <button disabled={busy} onClick={() => void remove(movie)} aria-label={`Remove ${movie.title}`}>Remove</button>
    </article>)}</div>
    {busy && <p role="status">Loading your list…</p>}
    {error && <div role="alert" className={styles.error}>{error}{error.startsWith('Could not load') && <button disabled={busy} onClick={() => {
      if (next) void more()
      else { setBusy(true); setError(''); setAttempt(value => value + 1) }
    }}>Try again</button>}</div>}
    {!busy && !error && !items.length && !next && <p>Your list is empty. Save films from their detail pages.</p>}
    {next && <button className={styles.more} disabled={busy} onClick={() => void more()}>Load more</button>}
    <p><Link to="/browse">Browse films</Link></p>
  </>
}

export function SaveMovie({ account, movieId }: { account: Account | null; movieId: string }) {
  const [selection, setSelection] = useState('')
  if (!account) return <p><Link to="/login">Sign in to save this film</Link></p>
  const profile = account.profiles.find(item => item.id === selection) ?? account.profiles[0]
  if (!profile) return <Link to="/profiles">Create a profile to save films</Link>
  return <section className={styles.save} aria-label="Save film"><label className={styles.profile}>Save for profile<select value={profile.id} onChange={event => setSelection(event.target.value)}>
    {account.profiles.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
    <MovieActions key={`${profile.id}:${movieId}`} profileId={profile.id} profileName={profile.name} movieId={movieId} />
    <Link to="/my-list">Open My List</Link>
  </section>
}

function MovieActions({ profileId, profileName, movieId }: { profileId: string; profileName: string; movieId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function update(remove = false) {
    setBusy(true); setError(''); setMessage('')
    try {
      if (remove) await identity.removeMovie(profileId, movieId)
      else await identity.saveMovie(profileId, movieId)
      if (mounted.current) setMessage(remove ? `Removed from ${profileName}.` : `Saved to ${profileName}.`)
    } catch { if (mounted.current) setError('Could not update My List. Check the profile and try again; lists hold up to 500 films.') }
    finally { if (mounted.current) setBusy(false) }
  }
  return <><div className={styles.actions}><button disabled={busy} onClick={() => void update()}>Save to My List</button><button disabled={busy} onClick={() => void update(true)}>Remove from My List</button></div>
    {message && <p role="status">{message}</p>}{error && <p role="alert" className={styles.error}>{error}</p>}</>
}
