import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import { LibraryPage } from './LibraryPage'
import styles from './MyListPages.module.css'

export function MyListPage({ account }: { account: Account | null }) {
  return <LibraryPage account={account} kind="watchlist" />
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
