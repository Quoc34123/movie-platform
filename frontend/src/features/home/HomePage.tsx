import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Plus } from 'lucide-react'
import { catalog, type Movie, type Page } from '../../services/catalog'
import { identity, type Account, type Profile } from '../../services/identity'
import { Badge, Dialog, IconButton, Select, Toast, ToastRegion } from '../../ui'
import { HomeHero, HeroSkeleton, Metadata, PreviewAction } from './HomeHero'
import { HomeMovieCard, HomeRail, RetryFeed } from './HomeRail'
import { HomeContinue, type HomeProgress } from './HomeContinue'
import { HomeRankings } from './HomeRankings'
import { liveFeeds, watchHref, type HomeFeeds, type HomeMovie } from './homeModel'
import { useHomeResource, type HomeResource } from './useHomeResource'
import s from './HomePage.module.css'
import { useViewingProfile } from '../profiles/useViewingProfile'

const DemoHome = import.meta.env.DEV ? lazy(() => import('./HomeDemo')) : null
function LiveHome({ account, restoring = false }: { account: Account | null; restoring?: boolean }) {
  const movies = useHomeResource(catalog.movies)
  const feeds = liveFeeds(movies.data?.items || [], new Date().getFullYear())
  return <HomeExperience account={account} restoring={restoring} feeds={feeds} movies={movies} />
}
export function HomePage({ account, restoring = false }: { account: Account | null; restoring?: boolean }) {
  const [params] = useSearchParams()
  return DemoHome && params.get('preview') === 'cinema' ? <Suspense fallback={<main><HeroSkeleton /></main>}><DemoHome account={account} /></Suspense> : <LiveHome account={account} restoring={restoring} />
}
export interface HomeExperienceProps { account: Account | null; restoring?: boolean; feeds: HomeFeeds; movies: HomeResource<Page<Movie>>; demo?: boolean; demoProgress?: HomeProgress[] }
export function HomeExperience(props: HomeExperienceProps) {
  const { profile, selectProfile: setSelection } = useViewingProfile(props.account)
  return <main className={s.home}>{props.demo && <div className={s.previewBanner}><Badge tone="warning">Development preview</Badge><span>Fictional titles, ratings and artwork. No real playback or account changes.</span><Link to="/">Exit preview</Link></div>}{props.account && <div className={s.profileBar}><span>MAKE THIS MOVIE NIGHT YOURS</span><Select label="Viewing profile" value={profile?.id || ''} onChange={event => setSelection(event.target.value)} disabled={!profile}>{props.account.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></div>}<HomeBody key={`${props.account?.id || 'guest'}:${profile?.id || 'none'}`} {...props} profile={profile} /></main>
}
function HomeBody({ account, restoring = false, feeds, movies, demo = false, demoProgress, profile }: HomeExperienceProps & { profile?: Profile }) {
  const navigate = useNavigate(); const [preview, setPreview] = useState<HomeMovie | null>(null); const [saved, setSaved] = useState<Set<string>>(new Set()); const [saving, setSaving] = useState<Set<string>>(new Set()); const [notice, setNotice] = useState<{ title: string; error?: boolean } | null>(null)
  const mounted = useRef(false); const inflight = useRef(new Set<string>())
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const demoInfo = useCallback((movie: HomeMovie) => setPreview(movie), [])
  async function saveMovie(movie: HomeMovie) {
    if (restoring) return
    if (!demo && !account) { navigate('/login'); return }
    if (!demo && !profile) { navigate('/profiles'); return }
    if (inflight.current.has(movie.id) || saved.has(movie.id)) return
    inflight.current.add(movie.id); setSaving(previous => new Set(previous).add(movie.id))
    try {
      if (!demo && profile) await identity.saveMovie(profile.id, movie.id)
      if (mounted.current) { setSaved(previous => new Set(previous).add(movie.id)); setNotice({ title: demo ? 'Saved in this preview only' : `Saved to ${profile?.name}'s My List` }) }
    } catch { if (mounted.current) setNotice({ title: 'Could not save this film. Please try again.', error: true }) }
    finally { inflight.current.delete(movie.id); if (mounted.current) setSaving(previous => { const next = new Set(previous); next.delete(movie.id); return next }) }
  }
  function save(movie: HomeMovie) { return <IconButton label={saved.has(movie.id) ? `${movie.title} saved to My List` : `Add ${movie.title} to My List`} variant="secondary" disabled={restoring || saved.has(movie.id)} loading={restoring || saving.has(movie.id)} onClick={() => void saveMovie(movie)}>{saved.has(movie.id) ? <Check size={20} /> : <Plus size={20} />}</IconButton> }
  function action(movie: HomeMovie, trailer = false) { return demo ? <PreviewAction movie={movie} trailer={trailer} onClick={() => demoInfo(movie)} /> : <Link className={trailer ? s.secondaryLink : s.primaryLink} to={watchHref(movie.id, profile?.id, trailer)}>{trailer ? 'Watch Trailer' : 'Watch Now'}</Link> }
  function cards(items: HomeMovie[], ranked = false, upcoming = false) { return items.map((movie, index) => <HomeMovieCard key={movie.id} movie={movie} rank={ranked ? index + 1 : undefined} save={save(movie)} demo={demo} onPreview={demoInfo} profileId={profile?.id} upcoming={upcoming} />) }
  const noMovieFeed = movies.error ? 'Catalog data is temporarily unavailable. Use the retry action above.' : undefined
  return <>
    {movies.loading ? <HeroSkeleton /> : <HomeHero key={feeds.featured.map(movie => movie.id).join(':')} movies={feeds.featured} demo={demo} save={save} action={action} />}
    {movies.error && <div className={s.catalogFailure}><RetryFeed message="Could not load films." retry={movies.retry} /></div>}
    <div className={s.content}>
      <HomeContinue profile={profile} movies={feeds.movies} demoItems={demoProgress} onDemo={() => feeds.featured[0] && demoInfo(feeds.featured[0])} />
      {demo ? <><HomeRail title="Trending Now" eyebrow="THE CONVERSATION STARTS HERE" description="The top 10 in this fictional preview." count={feeds.trending.length} ranked>{cards(feeds.trending.slice(0, 10), true)}</HomeRail><HomeRail title="Popular Movies" count={feeds.popular.length}>{cards(feeds.popular)}</HomeRail></> : <HomeRankings cards={cards} />}
      <HomeRail title="Latest Releases" eyebrow="A NEW CHAPTER" description={demo ? 'New worlds. New voices. New favorites.' : 'By release year within the current catalog page.'} count={feeds.latest.length} loading={movies.loading} href={demo ? undefined : '/movies'} empty={noMovieFeed || <>No recent releases are listed yet. <Link to="/movies">Explore films</Link></>}>{cards(feeds.latest)}</HomeRail>
      <HomeRail title="TV Series" description="One episode is never enough." count={feeds.series.length} empty={<>Published series will appear as the collection grows. <Link to="/tv">Explore TV series</Link></>}>{cards(feeds.series)}</HomeRail>
    </div>
    {demo && preview && <Dialog open onOpenChange={open => { if (!open) setPreview(null) }} title={preview.title} description="Development preview · fictional content"><div className={s.previewDetail}>{preview.backdrop && <img src={preview.backdrop} alt={`Original artwork for ${preview.title}`} width="1672" height="941" />}<Metadata movie={preview} /><p>{preview.synopsis}</p><p>Playback and trailer actions are visual demonstrations. No fictional IDs are sent to the server.</p><Link to="/browse">Explore the live collection</Link></div></Dialog>}
    <ToastRegion>{notice && <Toast title={notice.title} tone={notice.error ? 'error' : 'success'} onDismiss={() => setNotice(null)} />}</ToastRegion>
  </>
}
