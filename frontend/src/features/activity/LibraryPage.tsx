import { LoginRedirect } from '../auth/AuthRedirect'
import { useViewingProfile } from '../profiles/useViewingProfile'
import { useCallback, useRef, useState } from 'react'
import { Link, NavLink, useSearchParams } from 'react-router-dom'
import { ArrowRight, Bookmark, Clock3, History, Play, RefreshCw, Trash2 } from 'lucide-react'
import { type Account } from '../../services/identity'
import { catalog } from '../../services/catalog'
import { useDetailResource } from '../movie-detail/useDetailResource'
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, IconButton, Input, ProgressBar, Select, Skeleton, Toast, ToastRegion } from '../../ui'
import { Artwork } from '../home/HomeRail'
import { remainingTime, watchHref } from '../home/homeModel'
import { entryDate, useLibrary, type LibraryEntry, type LibraryKind } from './useLibrary'
import { dayLabel, durationLabel, libraryFilter, progressPercent } from './libraryModel'
import s from './LibraryPage.module.css'

const copy = {
  watchlist: { title: 'My Watchlist', eyebrow: 'YOUR NEXT MOVIE NIGHT', description: 'The stories you want to come back to. A personal collection for every profile.', empty: 'Your watchlist is empty', hint: 'Your list is empty. Save films from their detail pages.', icon: Bookmark },
  continue: { title: 'Continue Watching', eyebrow: 'RIGHT WHERE YOU LEFT OFF', description: 'Your next scene is waiting. Resume an unfinished film from your saved position.', empty: 'Nothing unfinished', hint: 'Start a film and your saved position will appear here.', icon: Clock3 },
  history: { title: 'Watch History', eyebrow: 'THE STORIES YOU HAVE SEEN', description: 'A record of your latest viewing progress, organized by day.', empty: 'Your watch history is empty', hint: 'Films appear here once playback progress has been saved.', icon: History },
}

export function LibraryPage({ account, kind }: { account: Account | null; kind: LibraryKind }) {
  const [params, setParams] = useSearchParams()
  const { profile, selectProfile } = useViewingProfile(account, params.get('profile'))
  if (!account) return <LoginRedirect />
  const content = copy[kind], Mark = content.icon
  return <main className={s.page}>
    <header className={s.hero}><div className={s.heroIcon}><Mark size={80} strokeWidth={.75} aria-hidden="true" /></div><span className={s.eyebrow}>YOUR LIBRARY / {content.eyebrow}</span><h1>{content.title}</h1><p>{content.description}</p>
      {profile && <div className={s.profile}><Select label="Viewing profile" value={profile.id} onChange={event => { selectProfile(event.target.value); setParams({ profile: event.target.value }) }}>{account.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select><Badge>Private to your profile</Badge></div>}
    </header>
    <nav className={s.tabs} aria-label="Personal library"><NavLink to={profile ? `/my-list?profile=${profile.id}` : '/my-list'}><Bookmark size={18} />My Watchlist</NavLink><NavLink to={profile ? `/continue-watching?profile=${profile.id}` : '/continue-watching'}><Clock3 size={18} />Continue Watching</NavLink><NavLink to={profile ? `/watch-history?profile=${profile.id}` : '/watch-history'}><History size={18} />Watch History</NavLink></nav>
    {profile ? <LibraryContent key={`${account.id}:${profile.id}:${kind}`} profile={profile.id} profileName={profile.name} kind={kind} /> : <EmptyState title="Create your first profile" description="Your watchlist and viewing activity belong to a profile." action={<Link to="/profiles">Manage profiles <ArrowRight size={16} /></Link>} />}
  </main>
}

function LibraryContent({ profile, profileName, kind }: { profile: string; profileName: string; kind: LibraryKind }) {
  const data = useLibrary(profile, kind)
  const searchInput = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(''), [sort, setSort] = useState('recent'), [completion, setCompletion] = useState('all'), [since, setSince] = useState('')
  const [clearOpen, setClearOpen] = useState(false), [removeTarget, setRemoveTarget] = useState<LibraryEntry | null>(null)
  const filtered = libraryFilter(data.items, query, sort, completion, since)
  const filtersActive = !!(query || completion !== 'all' || since)
  function reset() { setQuery(''); setCompletion('all'); setSince('') }
  const groups = new Map<string, LibraryEntry[]>()
  for (const item of filtered) { const day = dayLabel(entryDate(item)); groups.set(day, [...(groups.get(day) || []), item]) }
  function remove(item: LibraryEntry) {
    void data.remove(item); setRemoveTarget(null)
    window.setTimeout(() => searchInput.current?.focus(), 0)
  }
  function card(item: LibraryEntry) { return <LibraryCard key={item.movieId} item={item} kind={kind} profile={profile} disabled={data.mutating || data.loading} onRemove={() => kind === 'history' ? setRemoveTarget(item) : remove(item)} /> }
  return <section className={s.content} aria-label={`${copy[kind].title} for ${profileName}`}>
    <div className={s.toolbar}><Input ref={searchInput} label="Search your library" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a film in your library" maxLength={200} />
      <Select label="Content type" defaultValue="all" hint="Series are not available in this catalog yet."><option value="all">All content</option><option value="movie">Movies</option><option value="series" disabled>TV Series — unavailable</option></Select>
      <Select label="Sort by" value={sort} onChange={event => setSort(event.target.value)}><option value="recent">{kind === 'watchlist' ? 'Recently saved' : 'Recently watched'}</option><option value="oldest">Oldest first</option>{kind !== 'history' && <><option value="az">Title A–Z</option><option value="za">Title Z–A</option><option value="year">Release year</option></>}</Select>
      {kind === 'history' && <><Select label="Viewing status" value={completion} onChange={event => setCompletion(event.target.value)}><option value="all">All progress</option><option value="finished">Finished (95%+)</option><option value="unfinished">Unfinished</option></Select><Input label="Watched since" type="date" value={since} onChange={event => setSince(event.target.value)} /></>}
    </div>
    <div className={s.summary}><p aria-live="polite">{filtered.length} {filtered.length === 1 ? 'film' : 'films'}{data.next || filtersActive ? ` · ${data.items.length} loaded${data.next ? ' · more available' : ''}` : ''}</p><div>{filtersActive && <Button variant="ghost" onClick={reset}>Clear filters</Button>}<IconButton label="Refresh library" variant="ghost" disabled={data.loading || data.mutating} onClick={data.refresh}><RefreshCw size={18} /></IconButton>{kind === 'history' && <Button variant="secondary" disabled={data.loading || data.mutating || data.unauthorized} onClick={() => { data.dismissNotice(); setClearOpen(true) }}><Trash2 size={16} />Clear history</Button>}</div></div>
    {data.next && <p className={s.note}>Search, sorting and filters apply to loaded films. Load more to include older entries.</p>}
    {kind === 'history' && <p className={s.note}>Latest saved position per film, including finished films. This is playback position, not total time spent watching.</p>}
    {kind === 'continue' && <p className={s.note}>Removing a film here keeps its history and resume position. Series and episode information will appear when the catalog supports episodes.</p>}
    {kind === 'history' ? <div>{[...groups].map(([day, entries]) => <section className={s.day} key={day}><h2>{day}</h2><div className={s.landscapeGrid}>{entries.map(card)}</div></section>)}</div> : <div className={kind === 'watchlist' ? s.posterGrid : s.landscapeGrid}>{filtered.map(card)}</div>}
    {data.loading && <div className={kind === 'watchlist' ? s.posterGrid : s.landscapeGrid} aria-label="Loading library">{Array.from({ length: 4 }, (_, n) => <Skeleton key={n} height={kind === 'watchlist' ? '22rem' : '16rem'} label="Loading library film" />)}</div>}
    {data.error && <><ErrorState title="Library unavailable" description={data.error} onRetry={data.unauthorized ? undefined : data.retry} />{data.unauthorized && <Link to="/login">Sign in again</Link>}</>}
    {!data.loading && !data.error && !filtered.length && <EmptyState title={filtersActive ? 'No matching films' : copy[kind].empty} description={filtersActive ? 'Try another title or clear your filters. Older entries may be on the next page.' : copy[kind].hint} action={filtersActive ? <Button variant="secondary" onClick={reset}>Clear filters</Button> : <Link className={s.browse} to="/browse">Discover your next film <ArrowRight size={16} /></Link>} />}
    {data.next && !data.error && <div className={s.loadMore}><Button variant="secondary" loading={data.loading} disabled={data.mutating} onClick={data.more}>Load more</Button></div>}
    <ConfirmDialog open={clearOpen} onOpenChange={setClearOpen} title="Clear watch history?" description={data.notice?.error ? data.notice.title : `This removes all saved history and resume positions for ${profileName}, including films on other pages. Your watchlist and other profiles stay intact.`} confirmLabel="Clear this profile’s history" loading={data.mutating} onConfirm={() => { void data.clear().then(ok => { if (ok) { setClearOpen(false); window.setTimeout(() => searchInput.current?.focus(), 0) } }) }} />
    <ConfirmDialog open={!!removeTarget} onOpenChange={open => { if (!open) setRemoveTarget(null) }} title="Remove from watch history?" description={`Remove ${removeTarget?.title || 'this film'} and its saved resume position for ${profileName}?`} confirmLabel="Remove history item" loading={data.mutating} onConfirm={() => { if (removeTarget) remove(removeTarget) }} />
    <ToastRegion>{data.notice && <Toast title={data.notice.title} tone={data.notice.error ? 'error' : 'success'} onDismiss={data.dismissNotice} />}</ToastRegion>
  </section>
}

function LibraryCard({ item, kind, profile, disabled, onRemove }: { item: LibraryEntry; kind: LibraryKind; profile: string; disabled: boolean; onRemove: () => void }) {
  const loadMovie = useCallback((signal: AbortSignal) => catalog.movie(item.movieId, signal), [item.movieId])
  const movie = useDetailResource(item.movieId, loadMovie)
  const progress = 'positionSeconds' in item ? item : null
  const finished = !!progress && progressPercent(progress.positionSeconds, progress.durationSeconds) >= 95
  const Heading = kind === 'history' ? 'h3' : 'h2'
  return <article className={`${s.card} ${kind === 'watchlist' ? s.poster : s.landscape}`}>
    <div className={s.art}><Artwork src={movie.data?.poster || movie.data?.backdrop} title={item.title} /><Link to={watchHref(item.movieId, profile)} className={s.play} aria-label={`${progress && !finished ? 'Resume' : 'Play'} ${item.title}`}><Play size={22} fill="currentColor" aria-hidden="true" /></Link>{finished && <span className={s.finished}>Finished</span>}</div>
    <div className={s.cardBody}><div className={s.cardHeading}><Heading><Link to={`/movies/${item.movieId}?profile=${encodeURIComponent(profile)}`}>{item.title}</Link></Heading><IconButton variant="ghost" label={`Remove ${item.title}`} disabled={disabled} onClick={onRemove}><Trash2 size={18} /></IconButton></div><p className={s.meta}>{item.releaseYear || 'Year unavailable'} · Movie</p>
      {progress ? <><ProgressBar label={`${item.title} progress`} value={progress.positionSeconds} max={progress.durationSeconds} /><div className={s.progressMeta}><span>{durationLabel(progress.positionSeconds)} of {durationLabel(progress.durationSeconds)}</span><span>{finished ? 'Finished' : remainingTime(progress.positionSeconds, progress.durationSeconds)}</span></div><time dateTime={progress.updatedAt}>{new Date(progress.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></> : <time dateTime={entryDate(item)}>Saved {new Date(entryDate(item)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time>}
    </div>
  </article>
}
