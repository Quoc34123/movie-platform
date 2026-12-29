import { contentKind } from '../../services/catalog'
import { useEffect, useRef, useState } from 'react'
import { catalog, type Genre } from '../../services/catalog'
import type { DiscoveryMovie } from './discoveryModel'

export function useDiscoveryFeed(genre: string, series: boolean) {
  const [revision, setRevision] = useState(0)
  const key = `${genre}:${series}:${revision}`
  const initial = { key, items: [] as DiscoveryMovie[], cursor: null as string | null, loading: true, error: false }
  const [state, setPage] = useState(initial)
  const page = state.key === key ? state : initial
  const controller = useRef<AbortController | null>(null)
  const busy = useRef(false)
  useEffect(() => {
    const request = new AbortController(); controller.current = request; busy.current = true
    void catalog.movies(request.signal, undefined, genre || undefined, series ? 'SERIES' : undefined).then(data => {
      if (!request.signal.aborted) setPage({ key, items: data.items.map(movie => ({ ...movie, kind: contentKind(movie) })), cursor: data.nextCursor, loading: false, error: false })
    }).catch(() => { if (!request.signal.aborted) setPage({ key, items: [], cursor: null, loading: false, error: true }) }).finally(() => { if (!request.signal.aborted) busy.current = false })
    return () => request.abort()
  }, [genre, series, key])
  async function loadMore() {
    if (busy.current || !page.cursor || !controller.current) return
    const request = controller.current; busy.current = true
    setPage(previous => ({ ...previous, loading: true, error: false }))
    try {
      const data = await catalog.movies(request.signal, page.cursor, genre || undefined, series ? 'SERIES' : undefined)
      if (!request.signal.aborted) setPage(previous => ({ key, items: Array.from(new Map([...previous.items, ...data.items.map(movie => ({ ...movie, kind: contentKind(movie) }))].map(movie => [movie.id, movie])).values()), cursor: data.nextCursor, loading: false, error: false }))
    } catch { if (!request.signal.aborted) setPage(previous => ({ ...previous, loading: false, error: true })) }
    finally { if (!request.signal.aborted) busy.current = false }
  }
  return { items: page.items, loading: page.loading, error: page.error, hasMore: !!page.cursor, loadMore, retry: () => { if (page.items.length && page.cursor) void loadMore(); else setRevision(value => value + 1) } }
}
export function useDiscoveryGenres() {
  const [state, setState] = useState({ genres: [] as Genre[], error: false })
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    void (async () => {
      const genres: Genre[] = []; let cursor: string | null = null
      do { const page = await catalog.genres(request.signal, cursor); genres.push(...page.items); cursor = page.nextCursor } while (cursor && !request.signal.aborted)
      if (!request.signal.aborted) setState({ genres: Array.from(new Map(genres.map(genre => [genre.id, genre])).values()), error: false })
    })().catch(() => { if (!request.signal.aborted) setState(previous => ({ ...previous, error: true })) })
    return () => request.abort()
  }, [revision])
  return { ...state, retry: () => setRevision(value => value + 1) }
}
