import { useEffect, useRef, useState } from 'react'
import { catalog, type Movie, type Page } from '../../services/catalog'
import { SEARCH_DELAY, validQuery } from './searchModel'

const CACHE_TTL = 60_000
const CACHE_LIMIT = 20
const cache = new Map<string, { page: Page<Movie>; at: number }>()
function cachePage(query: string, page: Page<Movie>) { cache.delete(query); cache.set(query, { page, at: Date.now() }); if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!) }
interface State { key: string; items: Movie[]; cursor: string | null; loading: boolean; error: boolean }
export function useSearchResults(value: string) {
  const query = value.trim(); const valid = validQuery(query)
  const [attempt, setAttempt] = useState(0); const key = `${query}:${attempt}`
  const [state, setState] = useState<State>({ key: '', items: [], cursor: null, loading: false, error: false })
  const request = useRef<AbortController | null>(null); const busy = useRef(false)
  const current: State = state.key === key && valid ? state : { key, items: [], cursor: null, loading: valid, error: false }
  useEffect(() => {
    if (!valid) return
    const controller = new AbortController(); request.current = controller; busy.current = true
    const timer = setTimeout(() => {
      const saved = cache.get(query)
      const cached = !attempt && saved && Date.now() - saved.at < CACHE_TTL
      const pending = cached ? Promise.resolve(saved.page) : catalog.search(query, controller.signal)
      void pending.then(page => {
        if (controller.signal.aborted) return
        if (!cached) cachePage(query, page)
        setState({ key, items: page.items, cursor: page.nextCursor, loading: false, error: false })
      }).catch(() => { if (!controller.signal.aborted) setState({ key, items: [], cursor: null, loading: false, error: true }) }).finally(() => { if (!controller.signal.aborted) busy.current = false })
    }, SEARCH_DELAY)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, valid, attempt, key])
  async function loadMore() {
    if (!current.cursor || busy.current || !request.current) return
    const controller = request.current; busy.current = true
    setState(previous => ({ ...previous, loading: true, error: false }))
    try {
      const page = await catalog.search(query, controller.signal, current.cursor)
      if (!controller.signal.aborted) setState(previous => ({ key, items: Array.from(new Map([...previous.items, ...page.items].map(movie => [movie.id, movie])).values()), cursor: page.nextCursor, loading: false, error: false }))
    } catch { if (!controller.signal.aborted) setState(previous => ({ ...previous, loading: false, error: true })) }
    finally { if (!controller.signal.aborted) busy.current = false }
  }
  function retry() { if (current.items.length && current.cursor) void loadMore(); else setAttempt(value => value + 1) }
  return { ...current, valid, hasMore: !!current.cursor, loadMore, retry }
}
