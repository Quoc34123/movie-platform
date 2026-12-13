import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, Grid2X2, List, Plus, SlidersHorizontal } from 'lucide-react'
import { identity, type Account } from '../../services/identity'
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, IconButton, Select, Spinner } from '../../ui'
import { Artwork } from '../home/HomeRail'
import type { GenreArtwork, HomeMovie } from '../home/homeModel'
import { ActiveFilterChips, ContentFilter, GenreCard, MovieCard, MovieGrid, SortDropdown } from './DiscoveryComponents'
import { discover, filterKeys, readFilters, readSort, type DiscoveryMovie } from './discoveryModel'
import { useDiscoveryFeed, useDiscoveryGenres } from './useDiscoveryFeed'
import s from './Discovery.module.css'

export interface DiscoveryProps { mode: 'movies' | 'tv' | 'discover' | 'genres'; account: Account | null; restoring?: boolean }
interface ExperienceProps extends DiscoveryProps { demo?: boolean; items: DiscoveryMovie[]; genres: GenreArtwork[]; loading: boolean; error: boolean; hasMore: boolean; loadMore: () => void; retry: () => void; genreError?: boolean; retryGenres?: () => void }
const Demo = import.meta.env.DEV ? lazy(() => import('./DiscoveryDemo')) : null
const copy = {
  movies: ['Movies', 'A world of stories. Find the one that stays with you.', 'THE BIG SCREEN, WHEREVER YOU ARE'],
  tv: ['TV Series', 'Find your next obsession. One episode is only the beginning.', 'MAKE ROOM FOR ONE MORE'],
  discover: ['Discover', 'Follow your curiosity. Your next favorite is waiting.', 'TAKE A DIFFERENT WAY IN'],
  genres: ['Browse by genre', 'A story for every mood. Where will you go tonight?', 'FOLLOW A FEELING'],
}
export function DiscoveryPage(props: DiscoveryProps) { const [params] = useSearchParams(); return Demo && params.get('preview') === 'cinema' ? <Suspense fallback={<main><Spinner label="Loading discovery" /></main>}><Demo {...props} /></Suspense> : <LiveDiscovery key={props.mode} {...props} /> }
function LiveDiscovery(props: DiscoveryProps) {
  const [params] = useSearchParams(); const feed = useDiscoveryFeed(params.get('genre') || '', props.mode === 'tv'); const genres = useDiscoveryGenres()
  return <DiscoveryExperience {...props} {...feed} genres={genres.genres} genreError={genres.error} retryGenres={genres.retry} />
}
export function DiscoveryExperience({ mode, account, restoring = false, demo = false, items, genres, loading, error, hasMore, loadMore, retry, genreError, retryGenres }: ExperienceProps) {
  const [params, setParams] = useSearchParams(); const filters = readFilters(params); const sort = readSort(params)
  const latestParams = useRef(params)
  useLayoutEffect(() => { latestParams.current = params }, [params])
  const view = params.get('view') === 'list' ? 'list' : 'grid'; const kind = mode === 'movies' ? 'movie' : mode === 'tv' ? 'series' : undefined
  const [drawer, setDrawer] = useState(false); const [preview, setPreview] = useState<HomeMovie | null>(null); const [selection, setSelection] = useState('')
  const profile = account?.profiles.find(profile => profile.id === selection) || account?.profiles[0]
  const results = discover(items, filters, sort, kind)
  const category = genres.find(genre => genre.id === filters.genre)
  const [title, description, eyebrow] = copy[mode]
  function change(edit: (next: URLSearchParams) => void) { const next = new URLSearchParams(latestParams.current); edit(next); latestParams.current = next; setParams(next) }
  function update(key: string, value: string) { change(next => { if (value) next.set(key, value); else next.delete(key) }) }
  function clear() { change(next => { filterKeys.forEach(key => next.delete(key)) }) }
  const filterProps = { filters, genres, items, demo, fixedType: kind, update }
  return <main className={s.page}>
    {demo && <div className={s.preview}><Badge tone="warning">Development preview</Badge><span>Fictional titles and metadata. No real playback or account changes.</span><Link to={mode === 'discover' ? '/browse' : `/${mode}`}>Exit preview</Link></div>}
    <nav className={s.sectionNav} aria-label="Browse content">{[['/browse', 'Discover', 'discover'], ['/movies', 'Movies', 'movies'], ['/tv', 'TV Series', 'tv'], ['/genres', 'Genres', 'genres']].map(([path, label, value]) => <Link key={path} aria-current={mode === value ? 'page' : undefined} to={`${path}${demo ? '?preview=cinema' : ''}`}>{label}</Link>)}</nav>
    <header className={s.heading}><span className={s.eyebrow}>YOUR NEXT GREAT STORY</span><h1>{title}</h1><p>{description}</p></header>
    <section className={s.banner} aria-label="Featured category"><Artwork src={category?.artwork || (demo ? items.find(movie => !kind || movie.kind === kind)?.backdrop : undefined)} title={category?.name || title} /><div className={s.bannerShade} /><div><span className={s.eyebrow}>{eyebrow}</span><h2>{category?.name || (mode === 'tv' ? 'Stories worth staying in for.' : 'Find your kind of cinema.')}</h2><p>{category?.description || 'New perspectives. Unforgettable characters. Explore at your own pace.'}</p><a href="#catalog-results">Explore the collection <span aria-hidden="true">↗</span></a></div></section>
    {mode === 'genres' && !filters.genre && genres.length > 0 && <section className={s.genreGrid} aria-label="Choose a genre">{genres.map(genre => <GenreCard key={genre.id} genre={genre} preview={demo} />)}</section>}
    {genreError && <ErrorState title="Could not load genres" onRetry={retryGenres} />}
    <div className={s.catalog} id="catalog-results"><aside className={s.sidebar} aria-label="Content filters"><h2>Refine your discovery</h2><ContentFilter {...filterProps} /></aside><section className={s.results} aria-label="Discover results">
      {account && <div className={s.profile}><Select label="Viewing profile" value={profile?.id || ''} disabled={!profile} onChange={event => setSelection(event.target.value)}>{account.profiles.map(profile => <option value={profile.id} key={profile.id}>{profile.name}</option>)}</Select><Link to="/my-list">Open My List</Link></div>}
      <div className={s.toolbar}><div className={s.mobileFilter}><Button variant="secondary" onClick={() => setDrawer(true)}><SlidersHorizontal size={18} />Filters{filterKeys.filter(key => filters[key]).length ? ` (${filterKeys.filter(key => filters[key]).length})` : ''}</Button></div><p role="status" aria-live="polite">{loading && !items.length ? 'Finding your next story…' : `${results.length} ${results.length === 1 ? 'result' : 'results'} · ${items.filter(movie => !kind || movie.kind === kind).length} loaded`}{hasMore && ' · more available'}</p><SortDropdown value={sort} onChange={value => update('sort', value)} demo={demo} /><div className={s.viewControls} role="group" aria-label="Results view"><IconButton variant="secondary" label="Grid view" aria-pressed={view === 'grid'} onClick={() => update('view', '')}><Grid2X2 size={18} /></IconButton><IconButton variant="secondary" label="List view" aria-pressed={view === 'list'} onClick={() => update('view', 'list')}><List size={18} /></IconButton></div></div>
      <ActiveFilterChips filters={filters} genres={genres} remove={key => update(key, '')} clear={clear} />
      {!demo && <p className={s.scope}>Filters and sorting apply to loaded titles. Genre filtering uses the catalog API. Country, language, ratings, popularity and series require additional catalog data.</p>}
      {!demo && (sort === 'popular' || sort === 'rating') && <p className={s.scope}>This URL requests unavailable sorting metadata. Titles use alphabetical order until it is supplied. <Button size="sm" variant="secondary" onClick={() => update('sort', 'latest')}>Use latest releases</Button></p>}
      {!loading && !error && !results.length && <EmptyState title={!demo && mode === 'tv' ? 'TV series are coming soon' : 'No matching titles'} description={!demo && mode === 'tv' ? 'The current backend supplies movies only. Series and episodes need a dedicated catalog API.' : hasMore ? 'Try different filters or load more titles from the catalog.' : 'Try another genre or clear your filters.'} action={!demo && mode === 'tv' ? <Link to="/movies">Browse movies</Link> : filterKeys.some(key => filters[key]) ? <Button variant="secondary" onClick={clear}>Clear all filters</Button> : undefined} />}
      <MovieGrid view={view} loading={loading && !items.length}>{results.map(movie => <MovieCard showSynopsis={view === 'list'} movie={movie} key={movie.id} demo={demo} onPreview={setPreview} profileId={profile?.id} save={<SaveAction key={`${account?.id}:${profile?.id}:${demo}:${movie.id}`} movie={movie} demo={demo} profileId={profile?.id} signedIn={!!account} restoring={restoring} />} />)}</MovieGrid>
      {error && <ErrorState title="Could not load the catalog" description={items.length ? 'Your loaded titles are still here. Retry to load the next page.' : 'Check your connection and try again.'} onRetry={retry} />}
      {hasMore && !error && <div className={s.more}><Button variant="secondary" loading={loading} onClick={loadMore}>Load more</Button><span>Discover more from the collection</span></div>}
    </section></div>
    {drawer && <Drawer open onOpenChange={setDrawer} title="Filter your discovery" description="Changes are applied immediately and saved in the URL."><ContentFilter {...filterProps} /><div className={s.drawerActions}><Button variant="secondary" disabled={!filterKeys.some(key => filters[key])} onClick={clear}>Clear all filters</Button><Button onClick={() => setDrawer(false)}>Show {results.length} results</Button></div></Drawer>}
    {demo && preview && <Dialog open onOpenChange={open => { if (!open) setPreview(null) }} title={preview.title} description="Fictional development preview"><p>{preview.synopsis}</p><p>Playback and details are demonstrated here. No fictional IDs are sent to the server.</p></Dialog>}
  </main>
}
function SaveAction({ movie, demo, profileId, signedIn, restoring }: { movie: HomeMovie; demo: boolean; profileId?: string; signedIn: boolean; restoring?: boolean }) {
  const [saved, setSaved] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(false)
  if (restoring) return <IconButton label={`Restoring session to save ${movie.title}`} variant="secondary" loading disabled><Plus size={18} /></IconButton>
  if (!demo && !signedIn) return <Link className={s.saveLink} to="/login" aria-label={`Sign in to save ${movie.title}`}><Plus size={18} /></Link>
  if (!demo && !profileId) return <Link className={s.saveLink} to="/profiles" aria-label="Create a profile to save films"><Plus size={18} /></Link>
  async function save() { if (busy || saved) return; setBusy(true); setError(false); try { if (!demo && profileId) await identity.saveMovie(profileId, movie.id); setSaved(true) } catch { setError(true) } finally { setBusy(false) } }
  return <span className={s.saveAction}><IconButton label={saved ? `${movie.title} saved${demo ? ' in preview only' : ' to My List'}` : `${error ? 'Retry saving' : 'Add'} ${movie.title} to My List`} variant="secondary" disabled={saved} loading={busy} onClick={() => void save()}>{saved ? <Check size={18} /> : <Plus size={18} />}</IconButton>{error && <span role="alert">Could not save. Retry.</span>}</span>
}
