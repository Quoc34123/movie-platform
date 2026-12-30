import { contentKind } from '../../services/catalog'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, ChevronDown, Play, Plus, Share2, Star } from 'lucide-react'
import { catalog, CatalogError } from '../../services/catalog'
import { ApiError, identity, type Account } from '../../services/identity'
import { Avatar, Badge, Button, Dialog, ErrorState, Input, ProgressBar, Select, Skeleton, Toast, ToastRegion } from '../../ui'
import { Artwork, HomeMovieCard, HomeRail } from '../home/HomeRail'
import { remainingTime, runtime, watchHref, type HomeMovie } from '../home/homeModel'
import { Playback } from '../playback/WatchPage'
import { movieAccess, movieUrl, resumeAvailable, type GalleryImage, type MovieDetails } from './detailModel'
import { useDetailResource } from './useDetailResource'
import { useMovieMetadata } from './useMovieMetadata'
import s from './MovieDetail.module.css'
import { useViewingProfile } from '../profiles/useViewingProfile'

const Demo = import.meta.env.DEV ? lazy(() => import('./MovieDetailDemo')) : null
export function MovieDetailPage({ account }: { account: Account | null }) {
  const { id = '' } = useParams(); const [params] = useSearchParams()
  return Demo && params.get('preview') === 'cinema' ? <Suspense fallback={<DetailSkeleton />}><Demo id={id} /></Suspense> : <LiveDetail key={id} id={id} account={account} />
}
function LiveDetail({ id, account }: { id: string; account: Account | null }) {
  const load = useCallback((signal: AbortSignal) => catalog.movie(id, signal), [id]); const movie = useDetailResource(id, load)
  if (movie.loading) return <DetailSkeleton />
  if (movie.error || !movie.data) return <main className={s.failure}><ErrorState title={movie.error instanceof CatalogError && movie.error.status === 404 ? 'Film not found' : 'Could not load this film'} description="The film may be unavailable, or the catalog could not be reached." onRetry={movie.error instanceof CatalogError && movie.error.status === 404 ? undefined : movie.retry} /><Link to="/browse">Browse films</Link></main>
  return <MovieDetailExperience movie={{ ...movie.data, kind: contentKind(movie.data) }} account={account} />
}
export function DetailSkeleton() { return <main className={s.loading} aria-label="Loading movie details"><Skeleton height="32rem" label="Loading movie details" /><Skeleton width="65%" height="3rem" /><Skeleton height="8rem" /></main> }
export function MovieDetailExperience({ movie, account, demo = false, similar = [], recommendations = [] }: { movie: MovieDetails; account: Account | null; demo?: boolean; similar?: HomeMovie[]; recommendations?: HomeMovie[] }) {
  useLayoutEffect(() => { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }) }, [movie.id])
  const [profileParams, setProfileParams] = useSearchParams()
  const { profile, selectProfile } = useViewingProfile(account, profileParams.get('profile'))
  function setSelected(value: string) { selectProfile(value); setProfileParams(previous => { const next = new URLSearchParams(previous); next.set('profile', value); return next }, { replace: true }) }
  useMovieMetadata(movie, demo)
  return <main className={s.page}>{demo && <div className={s.preview}><Badge tone="warning">Development preview</Badge><span>Fictional film, metadata, credits and reviews. No account changes or real playback.</span><Link to="/browse">Explore live films</Link></div>}
    <MovieBody key={`${movie.id}:${account?.id || 'guest'}:${profile?.id || 'none'}`} movie={movie} account={account} profileId={profile?.id} demo={demo} similar={similar} recommendations={recommendations} profileControl={account && <Select label="Viewing profile" value={profile?.id || ''} disabled={!profile} onChange={event => setSelected(event.target.value)}>{account.profiles.map(profile => <option value={profile.id} key={profile.id}>{profile.name}</option>)}</Select>} />
  </main>
}
function MovieBody({ movie, account, profileId, profileControl, demo, similar, recommendations }: { movie: MovieDetails; account: Account | null; profileId?: string; profileControl: ReactNode; demo: boolean; similar: HomeMovie[]; recommendations: HomeMovie[] }) {
  const [expanded, setExpanded] = useState(false); const [trailer, setTrailer] = useState(false); const [gallery, setGallery] = useState<GalleryImage | null>(null)
  const [share, setShare] = useState(false); const [notice, setNotice] = useState(''); const [mutationError, setMutationError] = useState(''); const [busy, setBusy] = useState(false); const [demoSaved, setDemoSaved] = useState(false)
  const shareInput = useRef<HTMLInputElement>(null); const inFlight = useRef(false); const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const loadBilling = useCallback(() => identity.billingSubscription(), [])
  const billing = useDetailResource(account?.id || 'guest', !demo && account ? loadBilling : null, true)
  const isSeries = movie.contentType === 'SERIES'
  const loadSeriesResume = useCallback((signal: AbortSignal) => identity.seriesResume(profileId!, movie.id, signal), [profileId, movie.id])
  const seriesResume = useDetailResource(`${profileId}:${movie.id}`, isSeries && !demo && profileId ? loadSeriesResume : null, true)
  const loadProgress = useCallback(async () => { try { return await identity.watchProgress(profileId!, movie.id) } catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error } }, [profileId, movie.id])
  const progress = useDetailResource(`${profileId}:${movie.id}`, !demo && profileId && !isSeries ? loadProgress : null, true)
  const loadMembership = useCallback(async (signal: AbortSignal) => {
    let cursor: string | null = null; const seen = new Set<string>()
    do { const page = await identity.myList(profileId!, cursor); if (signal.aborted) throw new Error('Cancelled'); if (page.items.some(item => item.movieId === movie.id)) return true; cursor = page.nextCursor; if (cursor) { if (seen.has(cursor)) throw new Error('Repeated catalog cursor'); seen.add(cursor) } } while (cursor)
    return false
  }, [profileId, movie.id])
  const membership = useDetailResource(`${profileId}:${movie.id}`, !demo && profileId ? loadMembership : null, true)
  const access = demo ? 'allowed' : movieAccess(account, profileId, billing.data?.premium, !!billing.error)
  const resume = demo ? false : (isSeries ? (seriesResume.data?.positionSeconds || 0) > 0 : resumeAvailable(progress.data))
  const saved = demo ? demoSaved : membership.data
  async function toggleSaved() {
    if (inFlight.current || (!demo && saved === undefined)) return
    inFlight.current = true; setBusy(true); setMutationError('')
    try {
      if (demo) setDemoSaved(value => !value)
      else if (saved) await identity.removeMovie(profileId!, movie.id)
      else await identity.saveMovie(profileId!, movie.id)
      if (mounted.current) { setNotice(demo ? 'Watchlist updated in this preview only' : saved ? 'Removed from My List' : 'Added to My List'); if (!demo) membership.retry() }
    } catch { if (mounted.current) setMutationError('Could not update My List. Your previous state is preserved. Try again.') }
    finally { inFlight.current = false; if (mounted.current) setBusy(false) }
  }
  const shareUrl = demo ? `${movieUrl(movie.id)}?preview=cinema` : movieUrl(movie.id)
  async function shareMovie() {
    try { if (navigator.share) { await navigator.share({ title: movie.title, text: movie.synopsis.slice(0, 120), url: shareUrl }); return }; if (navigator.clipboard) { await navigator.clipboard.writeText(shareUrl); if (mounted.current) setNotice('Movie link copied'); return } }
    catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return }
    if (mounted.current) setShare(true)
  }
  function previewAction() { setNotice('Fictional preview — playback is available only for live catalog films.') }
  const gateHref = access === 'signin' ? '/login' : access === 'verify' ? '/settings' : access === 'profile' ? '/profiles' : '/pricing'
  function primaryAction() {
    if (demo) return <Button onClick={previewAction}><Play size={18} fill="currentColor" />Watch Now</Button>
    if (access === 'checking') return <Button loading>Checking access</Button>
    if (access === 'unavailable') return <Button variant="secondary" onClick={billing.retry}>Retry access check</Button>
    if (access === 'allowed' && isSeries && seriesResume.loading) return <Button loading>Loading episodes</Button>
    if (access === 'allowed' && isSeries && seriesResume.error) return <Button variant="secondary" onClick={seriesResume.retry}>Retry episodes</Button>
    if (access === 'allowed' && isSeries && !seriesResume.data?.episodeId) return <Button disabled>No episodes available</Button>
    return <Link className={s.primary} to={access === 'allowed' ? watchHref(isSeries ? seriesResume.data!.episodeId! : movie.id, profileId) : gateHref}><Play size={18} fill="currentColor" />{access === 'signin' ? 'Sign in to watch' : access === 'verify' ? 'Verify email to watch' : access === 'profile' ? 'Create a profile to watch' : access === 'upgrade' ? 'Get Premium to watch' : resume ? 'Resume Watching' : 'Watch Now'}</Link>
  }
  const canTrailer = demo || (!!account?.emailVerified && !!profileId)
  const synopsisId = 'movie-synopsis'
  return <>
    <section className={s.hero} aria-labelledby="movie-title"><div className={s.backdrop}><Artwork src={movie.backdrop} title={movie.title} eager /></div><div className={s.heroShade} /><div className={s.heroInner}><Link className={s.back} to="/browse"><ArrowLeft size={16} aria-hidden="true" />Back to the collection</Link><div className={s.heroGrid}><div className={s.poster}><Artwork src={movie.poster || movie.backdrop} title={movie.title} eager /></div><div className={s.heroCopy}><span className={s.eyebrow}>A STORY WORTH YOUR TIME</span><h1 id="movie-title">{movie.title}</h1>{movie.originalTitle && movie.originalTitle !== movie.title && <p className={s.original}>{movie.originalTitle}</p>}<div className={s.metadata}><span>{movie.releaseYear || 'Year unavailable'}</span>{movie.runtimeMinutes && <span>{runtime(movie.runtimeMinutes)}</span>}{movie.ageRating && <Badge>{movie.ageRating}</Badge>}{movie.rating && <span className={s.rating}><Star size={16} aria-hidden="true" fill="currentColor" />{movie.rating.value.toFixed(1)} <small>{movie.rating.source}</small></span>}</div><div className={s.genres}>{movie.genres.map(genre => <Link key={genre.id} to={`/browse?${new URLSearchParams({ genre: genre.id })}`}>{genre.name}</Link>)}</div>{(movie.country || movie.language) && <p className={s.original}>{[movie.country, movie.language].filter(Boolean).join(' · ')}</p>}<p className={s.synopsis} id={synopsisId} data-expanded={expanded}>{movie.synopsis || 'A synopsis has not been supplied for this film.'}</p>{movie.synopsis.length > 220 && <Button size="sm" variant="ghost" aria-expanded={expanded} aria-controls={synopsisId} onClick={() => setExpanded(value => !value)}>{expanded ? 'Show less' : 'Read more'}<ChevronDown size={16} /></Button>}<div className={s.actions}>{primaryAction()}{canTrailer ? <Button variant="secondary" onClick={() => setTrailer(true)}><Play size={17} />Watch Trailer</Button> : <Link className={s.secondary} to={account ? profileId ? '/settings' : '/profiles' : '/login'}>Watch Trailer</Link>}{demo || profileId ? <Button variant="secondary" loading={busy || membership.loading} disabled={!demo && (membership.loading || saved === undefined)} aria-pressed={!!saved} onClick={() => void toggleSaved()}>{saved ? <Check size={18} /> : <Plus size={18} />}{saved ? 'In My List' : 'Add to Watchlist'}</Button> : <Link className={s.secondary} to={account ? '/profiles' : '/login'}><Plus size={18} />{account ? 'Create a profile to save films' : 'Sign in to save this film'}</Link>}<Button variant="ghost" onClick={() => void shareMovie()}><Share2 size={18} />Share Movie</Button></div>{!demo && <p className={s.accessNote}>{access === 'allowed' ? 'Premium access confirmed. Playback availability is checked by the player.' : access === 'upgrade' ? 'Full films require Premium. Verified Free accounts can watch available trailers.' : access === 'signin' ? 'Sign in and verify your email to watch available trailers. Full films require Premium.' : access === 'verify' ? 'Verify your email in account settings before starting playback.' : access === 'unavailable' ? 'Subscription access could not be confirmed. Retry before watching.' : access === 'profile' ? 'Create a viewing profile to keep your list and progress.' : 'Checking your subscription…'}</p>}{resume && progress.data && <div className={s.progress}><ProgressBar label="Your progress" value={progress.data.positionSeconds} max={progress.data.durationSeconds} /><span>{remainingTime(progress.data.positionSeconds, progress.data.durationSeconds)}</span></div>}<div className={s.profile}>{profileControl}</div>{membership.error && <div className={s.inlineError} role="alert">Could not check your watchlist.<Button size="sm" variant="secondary" onClick={membership.retry}>Retry watchlist</Button></div>}{progress.error && <div className={s.inlineError} role="status">Saved progress is unavailable.<Button size="sm" variant="ghost" onClick={progress.retry}>Retry progress</Button></div>}{mutationError && <p className={s.inlineError} role="alert">{mutationError}</p>}</div></div></div></section>
    <div className={s.content}><section className={s.story} aria-labelledby="storyline"><div><span className={s.eyebrow}>BEHIND THE STORY</span><h2 id="storyline">Full storyline</h2><p>{movie.storyline || movie.synopsis || 'The full storyline has not been supplied yet.'}</p></div><dl className={s.facts}><div><dt>Original title</dt><dd>{movie.originalTitle || 'Not supplied'}</dd></div><div><dt>Country</dt><dd>{movie.country || 'Not supplied'}</dd></div><div><dt>Language</dt><dd>{movie.language || 'Not supplied'}</dd></div><div><dt>Runtime & classification</dt><dd>{movie.runtimeMinutes ? runtime(movie.runtimeMinutes) : 'Runtime not supplied'} · {movie.ageRating || 'Classification not supplied'}</dd></div><div><dt>Director</dt><dd>{movie.directors?.join(', ') || 'Not supplied'}</dd></div><div><dt>Production</dt><dd>{movie.productionCompanies?.join(', ') || 'Not supplied'}</dd></div></dl></section>
      {movie.credits?.length ? <HomeRail title="Cast & crew" description="The people behind the story." count={movie.credits.length}>{movie.credits.map(person => <article className={s.person} key={person.id}><Avatar name={person.name} src={person.image} size="lg" /><h3>{person.name}</h3><p>{person.role}</p></article>)}</HomeRail> : <section className={s.unavailable}><h2>Cast & crew</h2><p>Cast and crew information has not been supplied by the catalog.</p></section>}
      <section className={s.mediaSection} aria-labelledby="videos"><div className={s.sectionHeading}><div><span className={s.eyebrow}>A FIRST LOOK</span><h2 id="videos">Trailers & videos</h2></div><span>Trailer availability is checked when playback starts.</span></div>{canTrailer ? <button type="button" className={s.trailerCard} onClick={() => setTrailer(true)}><Artwork src={movie.backdrop} title={movie.title} /><span className={s.trailerShade} /><span><Play size={32} fill="currentColor" /><strong>Watch the trailer</strong><small>{demo ? 'Fictional development preview' : 'Available to verified Free and Premium accounts'}</small></span></button> : <p className={s.muted}>Sign in with a verified account and choose a profile to play an available trailer. <Link to={account ? profileId ? '/settings' : '/profiles' : '/login'}>Continue</Link></p>}</section>
      {movie.gallery?.length ? <section className={s.gallerySection} aria-labelledby="gallery"><h2 id="gallery">Inside the world</h2><div className={s.gallery}>{movie.gallery.map((image, index) => <button type="button" key={image.src} onClick={() => setGallery(image)} aria-label={`Open gallery image ${index + 1}: ${image.caption}`}><Artwork src={image.src} title={image.caption} /></button>)}</div></section> : <p className={s.muted}>Gallery images have not been supplied for this film.</p>}
      <section className={s.reviews} aria-labelledby="reviews"><h2 id="reviews">Ratings & reviews</h2>{movie.reviews?.length ? movie.reviews.map(review => <blockquote key={review.id}><p>{review.text}</p><footer>{review.author}{review.rating !== undefined && <span> · {review.rating}/10</span>}</footer></blockquote>) : <p>Reviews are not supported by the current catalog. No rating has been inferred.</p>}</section>
      {demo ? <RelatedFilms title="Similar Movies" items={similar} demo /> : <SimilarFilms movie={movie} />}
      {recommendations.length ? <RelatedFilms title="Recommended Movies" items={recommendations} demo={demo} /> : <section className={s.unavailable}><h2>Recommended Movies</h2><p>Personalized recommendations are not available yet. <Link to="/browse">Discover more films</Link></p></section>}
    </div>
    {trailer && <Dialog open className={s.trailerDialog} onOpenChange={setTrailer} title={`${movie.title} — Trailer`} description={demo ? 'Fictional preview. No media sessions are created.' : 'Trailers do not change your saved full-film position.'}>{demo ? <><div className={s.previewStill}><Artwork src={movie.backdrop} title={movie.title} /></div><p>This is original preview artwork. A playable trailer requires a live catalog film and an uploaded trailer.</p></> : profileId && account && <Playback profileId={profileId} movieId={movie.id} verified={account.emailVerified} preferenceScope={account.id} mode="TRAILER" />}</Dialog>}
    {gallery && <Dialog open className={s.trailerDialog} title={gallery.caption} onOpenChange={open => { if (!open) setGallery(null) }}><img className={s.lightbox} src={gallery.src} alt={gallery.caption} /></Dialog>}
    {share && <Dialog open title="Share this movie" onOpenChange={setShare} description="Copy this public movie link. It contains no account or playback tokens." initialFocusRef={shareInput}><Input ref={shareInput} label="Movie link" readOnly value={shareUrl} onFocus={event => event.target.select()} /><Button onClick={() => { shareInput.current?.focus(); shareInput.current?.select() }}>Select link</Button></Dialog>}
    <ToastRegion>{notice && <Toast title={notice} onDismiss={() => setNotice('')} />}</ToastRegion>
  </>
}
function SimilarFilms({ movie }: { movie: MovieDetails }) {
  const genre = movie.genres[0]?.id
  const load = useCallback((signal: AbortSignal) => catalog.movies(signal, undefined, genre), [genre])
  const related = useDetailResource(genre || 'catalog', genre ? load : null)
  if (!genre) return <section className={s.unavailable}><h2>Similar Movies</h2><p>Add a genre to this catalog record to discover related films.</p></section>
  if (related.error) return <ErrorState title="Could not load similar films" onRetry={related.retry} />
  return <RelatedFilms title="Similar Movies" items={(related.data?.items || []).filter(item => item.id !== movie.id).slice(0, 8).map(item => ({ ...item, kind: contentKind(item) }))} loading={related.loading} />
}
function RelatedFilms({ title, items, demo = false, loading = false }: { title: string; items: HomeMovie[]; demo?: boolean; loading?: boolean }) {
  const navigate = useNavigate()
  return <HomeRail title={title} description={title === 'Similar Movies' ? 'More stories in the same genre.' : 'A fictional selection in this development preview.'} count={items.length} loading={loading} empty="More films will appear as the collection grows.">{items.map(movie => <HomeMovieCard key={movie.id} movie={movie} demo={demo} save={null} onPreview={item => navigate(`/movies/${encodeURIComponent(item.id)}?preview=cinema`)} />)}</HomeRail>
}
