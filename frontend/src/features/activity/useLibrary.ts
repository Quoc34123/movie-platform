import { useEffect, useRef, useState } from 'react'
import { ApiError, identity } from '../../services/identity'
import type { ContinueMovie, SavedMovie } from '../../services/activity'

export type LibraryKind = 'watchlist' | 'continue' | 'history'
export type LibraryEntry = SavedMovie | ContinueMovie
export function entryDate(item: LibraryEntry) { return 'savedAt' in item ? item.savedAt : item.updatedAt }

/** Mounted once per account/profile/kind. No private records persist in browser storage. */
export function useLibrary(profile: string, kind: LibraryKind) {
  const [items, setItems] = useState<LibraryEntry[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unauthorized, setUnauthorized] = useState(false)
  const [mutating, setMutating] = useState(false)
  const [notice, setNotice] = useState<{ title: string; error?: boolean } | null>(null)
  const mounted = useRef(false), pending = useRef(false), mutation = useRef(false)
  const failedCursor = useRef<string | null>(null)
  const request = useRef(0)
  const pages = useRef(new Set<string>())
  async function load(cursor: string | null = null) {
    if (!mounted.current || pending.current || mutation.current) return
    const version = ++request.current
    pending.current = true; failedCursor.current = cursor; setLoading(true); setError(''); setUnauthorized(false)
    try {
      const page = kind === 'watchlist' ? await identity.myList(profile, cursor)
        : kind === 'continue' ? await identity.continueWatching(profile, cursor) : await identity.watchHistory(profile, cursor)
      if (!mounted.current || version !== request.current) return
      if (!cursor) pages.current.clear()
      else pages.current.add(cursor)
      setItems(old => cursor ? [...old, ...page.items.filter(item => !old.some(entry => entry.movieId === item.movieId))] : page.items)
      if (page.nextCursor && (pages.current.has(page.nextCursor) || page.nextCursor === cursor)) {
        setNext(null); setError('The server returned a repeated page. Refresh your library to continue.')
      } else setNext(page.nextCursor)
    } catch (failure) {
      if (mounted.current && version === request.current) {
        const expired = failure instanceof ApiError && failure.status === 401
        setUnauthorized(expired)
        setError(expired ? 'Your session has expired. Sign in again to open your library.' : 'Could not load your library. Please try again.')
      }
    }
    finally { if (mounted.current && version === request.current) { pending.current = false; setLoading(false) } }
  }
  // The parent keys this hook by account/profile/kind; cleanup rejects all late responses.
  useEffect(() => {
    mounted.current = true
    void Promise.resolve().then(() => load())
    return () => { mounted.current = false; pending.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, kind])
  async function remove(item: LibraryEntry) {
    if (mutation.current || pending.current) return
    mutation.current = true; setMutating(true); setNotice(null)
    const snapshot = items
    setItems(old => old.filter(entry => entry.movieId !== item.movieId))
    try {
      if (kind === 'watchlist') await identity.removeMovie(profile, item.movieId)
      else if (kind === 'continue') await identity.hideContinueWatching(profile, item.movieId)
      else await identity.removeWatchHistory(profile, item.movieId)
      if (mounted.current) setNotice({ title: kind === 'continue' ? 'Removed from Continue Watching. Your history and resume position are saved.' : `${item.title} removed.` })
    } catch {
      if (mounted.current) { setItems(snapshot); setNotice({ title: 'Could not remove this film. Please try again.', error: true }) }
    } finally { mutation.current = false; if (mounted.current) setMutating(false) }
  }
  async function clear() {
    if (mutation.current || pending.current) return false
    mutation.current = true; setMutating(true); setNotice(null)
    try {
      await identity.clearWatchHistory(profile)
      if (mounted.current) { setItems([]); setNext(null); setError(''); setNotice({ title: 'Watch history cleared for this profile.' }) }
      return true
    } catch { if (mounted.current) setNotice({ title: 'Could not clear your history. Please try again.', error: true }); return false }
    finally { mutation.current = false; if (mounted.current) setMutating(false) }
  }
  return { items, next, loading, error, unauthorized, mutating, notice, dismissNotice: () => setNotice(null), remove, clear,
    more: () => next && void load(next), retry: () => void load(failedCursor.current), refresh: () => void load() }
}
