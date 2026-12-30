import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronLeft, ChevronRight, Film, Pause, Play, Star } from 'lucide-react'
import { Badge, Button, IconButton } from '../../ui'
import { runtime, type HomeMovie } from './homeModel'
import backdrop from '../../assets/home-horizon.jpg'
import backdrop640 from '../../assets/home-horizon-640.webp'
import backdrop1024 from '../../assets/home-horizon-1024.webp'
import backdrop1672 from '../../assets/home-horizon-1672.webp'
import s from './HomePage.module.css'

export function Metadata({ movie }: { movie: HomeMovie }) { return <div className={s.metadata}>{movie.rating && <span className={s.rating}><Star size={14} fill="currentColor" aria-hidden="true" />{movie.rating.value.toFixed(1)} <span>{movie.rating.source}</span></span>}{movie.releaseYear && <span>{movie.releaseYear}</span>}{movie.runtimeMinutes && <span>{runtime(movie.runtimeMinutes)}</span>}{movie.ageRating && <Badge>{movie.ageRating}</Badge>}{movie.genres.slice(0, 2).map(genre => <span key={genre.id}>{genre.name}</span>)}</div> }
export interface HeroProps { movies: HomeMovie[]; demo: boolean; save: (movie: HomeMovie) => ReactNode; action: (movie: HomeMovie, trailer?: boolean) => ReactNode }
export function HomeHero({ movies, demo, save, action }: HeroProps) {
  const [index, setIndex] = useState(0); const [autoplay, setAutoplay] = useState(false); const [hovered, setHovered] = useState(false); const [focused, setFocused] = useState(false)
  const active = movies[index % Math.max(1, movies.length)]
  const imageSource = active?.backdrop || backdrop
  useEffect(() => {
    if (!autoplay || hovered || focused || movies.length < 2) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)'); let timer: ReturnType<typeof setInterval> | undefined
    const update = () => { clearInterval(timer); if (!document.hidden && !motion.matches) timer = setInterval(() => setIndex(previous => (previous + 1) % movies.length), 7000) }
    update(); document.addEventListener('visibilitychange', update); motion.addEventListener('change', update)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); motion.removeEventListener('change', update) }
  }, [autoplay, hovered, focused, movies.length])
  const move = (offset: number) => { setAutoplay(false); setIndex(previous => (previous + offset + movies.length) % movies.length) }
  return <section className={s.hero} role="region" aria-roledescription="carousel" aria-label="Featured films" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setFocused(false) }}>
    <picture key={imageSource}>
      {!active?.backdrop && <source type="image/webp" srcSet={`${backdrop640} 640w, ${backdrop1024} 1024w, ${backdrop1672} 1672w`} sizes="(max-width: 480px) max(100vw, 1155px), (max-width: 820px) max(100vw, 1173px), (max-width: 1231px) max(100vw, 1138px), 100vw" />}
      <img className={s.heroImage} src={imageSource} alt="" fetchPriority="high" width="1672" height="941" decoding="async" />
    </picture>
    <div className={s.heroShade} />
    <div className={s.heroCopy} key={`copy-${active?.id || 'empty'}`}>
      <div className={s.eyebrow}><span className={s.redLine} />{demo ? 'THE SPOTLIGHT · DEVELOPMENT PREVIEW' : active ? 'IN THE SPOTLIGHT' : 'A NEW PERSPECTIVE ON MOVIE NIGHT'}</div>
      <h1>{active?.title || <>Stories worth<br />staying in for.</>}</h1>
      {active && <Metadata movie={active} />}
      <p className={s.heroSynopsis}>{active?.synopsis || 'Great stories stay with you. Discover a collection of films, find a new favorite, and make your next movie night yours.'}</p>
      <div className={s.heroActions}>{active ? <>{action(active)}{action(active, true)}{save(active)}</> : <><Link to="/browse" className={s.primaryLink}><Film size={18} />Explore the collection</Link><Link to="/pricing" className={s.secondaryLink}>Explore membership <ArrowRight size={16} /></Link></>}</div>
      {!active?.backdrop && <span className={s.artworkNote}>Original platform artwork{active ? ' · Film artwork not provided' : ''}</span>}
    </div>
    <div className={s.heroBottom}><span className={s.heroCaption}>{active ? `${String(index % movies.length + 1).padStart(2, '0')} / ${String(movies.length).padStart(2, '0')}` : 'CURATED STORIES. YOUR OWN PACE.'}</span>{movies.length > 1 && <><div className={s.indicators} aria-label="Choose featured film">{movies.map((movie, slide) => <button key={movie.id} type="button" className={s.indicator} aria-label={`Feature ${movie.title}`} aria-current={slide === index % movies.length ? 'true' : undefined} onClick={() => { setAutoplay(false); setIndex(slide) }}><span /></button>)}</div><div className={s.heroControls}><IconButton variant="ghost" label={autoplay ? 'Pause featured carousel' : 'Play featured carousel'} onClick={() => { setHovered(false); setFocused(false); setAutoplay(!autoplay) }}>{autoplay ? <Pause size={17} /> : <Play size={17} />}</IconButton><IconButton variant="secondary" label="Previous featured film" onClick={() => move(-1)}><ChevronLeft size={20} /></IconButton><IconButton variant="secondary" label="Next featured film" onClick={() => move(1)}><ChevronRight size={20} /></IconButton></div></> }</div>
    <span className={s.srOnly} aria-live={autoplay ? 'off' : 'polite'}>{active?.title}</span>
  </section>
}
export function HeroSkeleton() { return <section className={`${s.hero} ${s.loadingHero}`} aria-label="Loading featured films" role="status"><div className={s.heroCopy}><span className={s.eyebrow}>FIND YOUR NEXT GREAT STORY</span><h1>Setting the scene.</h1><p>Loading the collection…</p></div></section> }
export function PreviewAction({ movie, trailer, onClick }: { movie: HomeMovie; trailer?: boolean; onClick: () => void }) { return <Button variant={trailer ? 'secondary' : 'primary'} onClick={onClick}>{trailer ? <Film size={18} aria-hidden="true" /> : <Play size={18} fill="currentColor" aria-hidden="true" />}{trailer ? 'Watch Trailer' : 'Watch Now'}<span className={s.srOnly}> {movie.title}</span></Button> }
