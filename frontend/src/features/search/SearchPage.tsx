import { contentKind } from '../../services/catalog'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Search, SlidersHorizontal } from 'lucide-react'
import { Button, Drawer, EmptyState, ErrorState, Input, Select, Tabs } from '../../ui'
import { MovieCard, MovieGrid } from '../discovery/DiscoveryComponents'
import { discover, readFilters, readSort } from '../discovery/discoveryModel'
import { useDiscoveryGenres } from '../discovery/useDiscoveryFeed'
import { Highlight } from './SearchText'
import { rememberSearch, validQuery } from './searchModel'
import { useSearchResults } from './useSearchResults'
import s from './Search.module.css'

export function SearchPage({ scope = 'guest' }: { scope?: string }) {
  const [filterOpen, setFilterOpen] = useState(false)
  const [params, setParams] = useSearchParams(); const query = (params.get('q') || '').trim()
  const latest = useRef(params); useLayoutEffect(() => { latest.current = params }, [params])
  const results = useSearchResults(query); const genres = useDiscoveryGenres()
  const tab = params.get('tab') === 'movies' ? 'movies' : 'all'
  function update(key: string, value: string) { const next = new URLSearchParams(latest.current); if (value) next.set(key, value); else next.delete(key); latest.current = next; setParams(next) }
  function submit(value: string) { if (!validQuery(value)) return; rememberSearch(scope, value); const next = new URLSearchParams({ q: value.trim() }); latest.current = next; setParams(next) }
  function clear() { const next = new URLSearchParams(latest.current); next.delete('genre'); next.delete('year'); latest.current = next; setParams(next) }
  const filters = readFilters(new URLSearchParams({ genre: params.get('genre') || '', year: params.get('year') || '' }))
  const requestedSort = readSort(params); const sort = requestedSort === 'popular' || requestedSort === 'rating' ? 'latest' : requestedSort
  const filtered = discover(results.items.map(movie => ({ ...movie, kind: contentKind(movie) })), filters, sort)
  const matchingIds = new Set(filtered.map(movie => movie.id))
  const visible = params.has('sort') && params.get('sort') !== 'relevance' ? filtered : results.items.filter(movie => matchingIds.has(movie.id))
  const years = [...new Set(results.items.map(movie => movie.releaseYear).filter((year): year is number => year !== null))].sort((a, b) => b - a)
  const filterControls = <><Select label="Genre" value={filters.genre} onChange={event => update('genre', event.target.value)}><option value="">All genres</option>{filters.genre && !genres.genres.some(genre => genre.id === filters.genre) && <option value={filters.genre}>Selected genre</option>}{genres.genres.map(genre => <option key={genre.id} value={genre.id}>{genre.name}</option>)}</Select><Select label="Release year" value={filters.year} onChange={event => update('year', event.target.value)}><option value="">All years</option>{filters.year && !years.includes(Number(filters.year)) && <option value={filters.year}>{filters.year}</option>}{years.map(year => <option key={year} value={year}>{year}</option>)}</Select><Select label="Sort by" value={params.get('sort') === 'relevance' ? 'relevance' : params.has('sort') ? sort : 'relevance'} onChange={event => update('sort', event.target.value)}><option value="relevance">Newest added</option><option value="latest">Latest releases</option><option value="az">Title A–Z</option><option value="za">Title Z–A</option></Select>{(filters.genre || filters.year) && <Button variant="ghost" onClick={clear}>Clear filters</Button>}</>
  const content = <>
    <div className={`${s.filterToolbar} ${s.desktopFilter}`}>{filterControls}</div>
    <div className={s.mobileFilter}><Button variant="secondary" onClick={() => setFilterOpen(true)}><SlidersHorizontal size={18} aria-hidden="true" />Filters and sort{(filters.genre || filters.year) ? ' (active)' : ''}</Button></div>
    {filterOpen && <Drawer open onOpenChange={setFilterOpen} title="Filter search results"><div className={s.drawerFilters}>{filterControls}<Button onClick={() => setFilterOpen(false)}>Show results</Button></div></Drawer>}
    {genres.error && <div className={s.inlineError} role="alert"><span>Genres could not be loaded.</span><Button variant="secondary" size="sm" onClick={genres.retry}>Retry genres</Button></div>}
    <p className={s.scope}>Filtering and sorting apply to loaded results. The search API currently supports movies; TV series, people, ratings and popularity are not available.</p>
    <p className={s.resultCount} role="status" aria-live="polite">{results.loading && !results.items.length ? 'Searching the collection…' : `${filtered.length} ${filtered.length === 1 ? 'result' : 'results'} · ${results.items.length} loaded`}{results.hasMore && ' · more available'}</p>
    {!results.loading && !results.error && !filtered.length && <EmptyState title="No films found" description={filters.genre || filters.year ? 'Try removing a filter, or load more titles to find a match.' : 'Try a shorter title, check the spelling, or search for a word from the story.'} action={filters.genre || filters.year ? <Button variant="secondary" onClick={clear}>Clear filters</Button> : <Link to="/browse">Explore the collection <ArrowRight size={16} aria-hidden="true" /></Link>} />}
    <MovieGrid view="grid" loading={results.loading && !results.items.length}>{visible.map(movie => <MovieCard movie={{ ...movie, kind: contentKind(movie) }} key={movie.id} demo={false} onPreview={() => {}} renderText={text => <Highlight text={text} query={query} />} showSynopsis save={null} />)}</MovieGrid>
    {results.error && <ErrorState title="Could not load search results" description={results.items.length ? 'Your loaded results are preserved. Retry the next page.' : 'Check your connection and try again.'} onRetry={results.retry} />}
    {results.hasMore && !results.error && <div className={s.more}><Button variant="secondary" loading={results.loading} onClick={() => void results.loadMore()}>Load more</Button></div>}
  </>
  return <main className={s.page}><header className={s.pageHeading}><span className={s.eyebrow}>FOLLOW YOUR CURIOSITY</span><h1>{results.valid ? <>Results for <span>“{query}”</span></> : 'Find your next great story.'}</h1><p>There is always something worth discovering.</p></header><SearchForm key={query} query={query} onSubmit={submit} />
    {results.valid ? <><Tabs label="Search content type" value={tab} onValueChange={value => update('tab', value)} items={[{ id: 'all', label: 'All', content: tab === 'all' ? content : null }, { id: 'movies', label: 'Movies', content: tab === 'movies' ? content : null }, { id: 'series', label: 'TV Series (unavailable)', disabled: true, content: null }, { id: 'people', label: 'People (unavailable)', disabled: true, content: null }]} /></> : <EmptyState title="A title. A word. A whole new world." description="Enter 2–120 characters to search the movie collection." action={<Link to="/browse">Browse films by genre</Link>} />}
  </main>
}
function SearchForm({ query, onSubmit }: { query: string; onSubmit: (query: string) => void }) {
  const [value, setValue] = useState(query)
  function submit(event: FormEvent) { event.preventDefault(); onSubmit(value) }
  return <form role="search" className={s.searchForm} onSubmit={submit}><div className={s.inputWrap}><Search aria-hidden="true" size={24} /><Input label="Search films" type="search" name="q" value={value} onChange={event => setValue(event.target.value)} placeholder="Search titles and stories…" minLength={2} maxLength={120} required /></div><Button type="submit" disabled={!validQuery(value)}>Search</Button></form>
}
