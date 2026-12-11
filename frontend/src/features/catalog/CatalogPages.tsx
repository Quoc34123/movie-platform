import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, Film, Search } from 'lucide-react'
import { catalog, CatalogError, type Movie, type Page } from '../../services/catalog'
import type { Account } from '../../services/identity'
import { SaveMovie } from '../activity/MyListPages'
import styles from './CatalogPages.module.css'

function Failure({ retry, missing }: { retry: () => void; missing?: string }) {
  return <div className={styles.message} role="alert">{missing || 'Could not load the catalog. Please try again.'}
    {missing ? <Link to="/browse">Browse films</Link> : <button onClick={retry}>Try again</button>}</div>
}

function useResource<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const current = `${key}:${attempt}`
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown }>({ key: '' })
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(data => { if (!controller.signal.aborted) setState({ key: current, data }) })
      .catch(error => { if (!controller.signal.aborted) setState({ key: current, error }) })
    return () => controller.abort()
  }, [load, current])
  return { data: state.key === current ? state.data : undefined, error: state.key === current ? state.error : undefined,
    retry: () => setAttempt(value => value + 1) }
}

function MovieCards({ movies }: { movies: Movie[] }) {
  return <div className={styles.grid}>{movies.map(movie => <Link className={styles.film} to={`/movies/${movie.id}`} key={movie.id}>
    <div className={styles.art} aria-hidden="true"><Film size={40} strokeWidth={1} /><span>{movie.releaseYear ?? 'FILM'}</span></div>
    <h3>{movie.title}</h3><p>{movie.genres.map(genre => genre.name).join(' · ') || 'Explore this film'}<ArrowRight size={16} aria-hidden="true" /></p>
  </Link>)}</div>
}

export function CatalogHome() {
  const load = useCallback(async (signal: AbortSignal) => {
    const [movies, lists] = await Promise.all([catalog.movies(signal), catalog.lists(signal)])
    return { movies, lists }
  }, [])
  const { data, error, retry } = useResource('home', load)
  return <section className={styles.discovery} aria-label="Discover films"><div className={styles.heading}>
    <div><span className={styles.eyebrow}>MAKE IT A MOVIE NIGHT</span><h2>Fresh in the collection</h2></div><Link to="/browse">Browse all <ArrowRight size={16} /></Link></div>
    {error ? <Failure retry={retry} /> : !data ? <p role="status">Loading films…</p> : <>
      {data.movies.items.length ? <MovieCards movies={data.movies.items.slice(0, 8)} /> : <p className={styles.message}>The collection is getting ready. Check back soon.</p>}
      {data.lists.items.length > 0 && <><h2>Curated collections</h2><div className={styles.collections}>{data.lists.items.map(list =>
        <Link key={list.id} to={`/lists/${list.slug}`}><h3>{list.name}</h3><p>{list.description || 'Discover the collection'} <ArrowRight size={17} /></p></Link>)}</div></>}
    </>}
  </section>
}

function MovieFeed({ load }: { load: (signal: AbortSignal, cursor?: string | null) => Promise<Page<Movie>> }) {
  const [cursor, setCursor] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ items: Movie[]; next: string | null; loading: boolean; error: boolean }>({ items: [], next: null, loading: true, error: false })
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal, cursor).then(page => {
      if (!controller.signal.aborted) setState(previous => ({ items: cursor ? [...previous.items, ...page.items.filter(item => !previous.items.some(old => old.id === item.id))] : page.items,
        next: page.nextCursor, loading: false, error: false }))
    }).catch(() => { if (!controller.signal.aborted) setState(previous => ({ ...previous, loading: false, error: true })) })
    return () => controller.abort()
  }, [load, cursor, attempt])
  function retry() { setState(previous => ({ ...previous, loading: true, error: false })); setAttempt(value => value + 1) }
  return <>
    <MovieCards movies={state.items} />
    {state.loading && <p role="status">Loading films…</p>}
    {state.error && <Failure retry={retry} />}
    {!state.loading && !state.error && !state.items.length && <p className={styles.message}>No films found. Try another search or genre.</p>}
    {state.next && !state.error && <button className={styles.more} disabled={state.loading} onClick={() => {
      setState(previous => ({ ...previous, loading: true })); setCursor(state.next)
    }}>Load more</button>}
  </>
}

function GenreFilter({ genre, change }: { genre: string; change: (id: string) => void }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const items = []
    let after: string | null = null
    do { const page = await catalog.genres(signal, after); items.push(...page.items); after = page.nextCursor } while (after)
    return items
  }, [])
  const { data, error, retry } = useResource('genres', load)
  return <div className={styles.filter}>
    <label>Genre <select aria-label="Genre" value={genre} onChange={event => change(event.target.value)} disabled={!data}>
      <option value="">All genres</option>{genre && !data?.some(item => item.id === genre) && <option value={genre}>Selected genre</option>}
      {data?.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></label>{error ? <Failure retry={retry} /> : !data && <span role="status">Loading genres…</span>}
  </div>
}

export function Browse() {
  const [params, setParams] = useSearchParams()
  const genre = params.get('genre') || ''
  const load = useCallback((signal: AbortSignal, cursor?: string | null) => catalog.movies(signal, cursor, genre), [genre])
  return <main className={styles.page}><span className={styles.eyebrow}>THE COLLECTION</span><h1>Find your next film.</h1>
    <p className={styles.lead}>Explore stories by genre, or let something unexpected find you.</p>
    <GenreFilter genre={genre} change={value => setParams(value ? { genre: value } : {})} />
    <MovieFeed key={genre} load={load} />
  </main>
}

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') || '').trim()
  const valid = [...q].length >= 2 && [...q].length <= 120
  const load = useCallback((signal: AbortSignal, cursor?: string | null) => catalog.search(q, signal, cursor), [q])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const value = String(new FormData(event.currentTarget).get('q') || '').trim()
    setParams(value ? { q: value } : {})
  }
  return <main className={styles.page}><span className={styles.eyebrow}>FOLLOW YOUR CURIOSITY</span><h1>Search the collection.</h1>
    <form className={styles.search} role="search" onSubmit={submit} key={q}>
      <Search aria-hidden="true" /><input type="search" aria-label="Search films" name="q" defaultValue={q} placeholder="A title, a word, a world…" minLength={2} maxLength={120} required />
      <button type="submit">Search</button>
    </form>
    {valid ? <><p className={styles.lead}>Results for “{q}”</p><MovieFeed key={q} load={load} /></> : <p className={styles.message}>Enter 2–120 characters to find a film.</p>}
  </main>
}

export function MovieDetail({ account = null }: { account?: Account | null }) {
  const { id = '' } = useParams()
  const load = useCallback((signal: AbortSignal) => catalog.movie(id, signal), [id])
  const { data, error, retry } = useResource(id, load)
  return <main className={styles.page}>
    {error ? <Failure retry={retry} missing={error instanceof CatalogError && error.status === 404 ? 'Film not found' : undefined} /> : !data ? <p role="status">Loading film…</p> :
      <><Link className={styles.back} to="/browse">← Back to the collection</Link><div className={styles.detail}>
        <div className={styles.detailArt} aria-hidden="true"><Film size={90} strokeWidth={1} /></div><div><span className={styles.eyebrow}>IN THE COLLECTION</span>
          <h1>{data.title}</h1><p className={styles.lead}>{data.releaseYear ?? 'Release year unavailable'}</p>
          <div className={styles.tags}>{data.genres.map(genre => <Link key={genre.id} to={`/browse?genre=${genre.id}`}>{genre.name}</Link>)}</div>
          <p className={styles.synopsis}>{data.synopsis || 'A synopsis is not available yet.'}</p>
          <SaveMovie account={account} movieId={data.id} />
          <p><Link to={`/watch/${data.id}?mode=TRAILER`}>Watch trailer (Free)</Link> · <Link to={`/watch/${data.id}`}>Watch with Premium</Link></p>
        </div></div></>}
  </main>
}

export function ListDetail() {
  const { slug = '' } = useParams()
  const load = useCallback((signal: AbortSignal) => catalog.list(slug, signal), [slug])
  const { data, error, retry } = useResource(slug, load)
  return <main className={styles.page}>{error ? <Failure retry={retry} missing={error instanceof CatalogError && error.status === 404 ? 'Collection not found' : undefined} /> : !data ? <p role="status">Loading collection…</p> :
    <><span className={styles.eyebrow}>CURATED FOR YOU</span><h1>{data.name}</h1><p className={styles.lead}>{data.description}</p>
      {data.movies.length ? <MovieCards movies={data.movies} /> : <p className={styles.message}>This collection has no films available yet.</p>}</>}</main>
}
