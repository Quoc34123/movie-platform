import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Play } from 'lucide-react'
import { identity, type Profile } from '../../services/identity'
import { catalog } from '../../services/catalog'
import { series } from '../../services/series'
import { useDetailResource } from '../movie-detail/useDetailResource'
import type { ContinueMovie } from '../../services/activity'
import { ProgressBar } from '../../ui'
import { Artwork, HomeRail, RetryFeed } from './HomeRail'
import { remainingTime, watchHref, type HomeMovie } from './homeModel'
import s from './HomePage.module.css'

export interface HomeProgress extends ContinueMovie { artwork?: string }
function ProgressCards({ items, movies, profile, onDemo }: { items: HomeProgress[]; movies: HomeMovie[]; profile?: Profile; onDemo?: () => void }) {
  return <>{items.map(item => <ProgressCard key={item.movieId} item={item} movies={movies} profile={profile} onDemo={onDemo} />)}</>
}
function ProgressCard({ item, movies, profile, onDemo }: { item: HomeProgress; movies: HomeMovie[]; profile?: Profile; onDemo?: () => void }) {
  const listed = movies.find(movie => movie.id === item.movieId)
  const provided = item.artwork || listed?.backdrop || listed?.poster
  const loadArtwork = useCallback(async (signal: AbortSignal) => {
    const movie = await catalog.movie(item.movieId, signal)
    if (movie.backdrop) return movie.backdrop
    if (movie.contentType === 'EPISODE') {
      try {
        const context = await series.context(item.movieId, signal)
        return context.series.backdrop || movie.poster || context.series.poster
      } catch (error) {
        if (signal.aborted) throw error
      }
    }
    return movie.poster
  }, [item.movieId])
  const artwork = useDetailResource(item.movieId, provided || onDemo ? null : loadArtwork)
  return <article className={s.continueCard} ><div className={s.continueArt}><Artwork src={provided || artwork.data} title={item.title} /><span className={s.continueShade} />{onDemo ? <button type="button" onClick={onDemo} className={s.resumeLink} aria-label={`Resume ${item.title}`}><Play size={24} fill="currentColor" /></button> : <Link className={s.resumeLink} to={watchHref(item.movieId, profile?.id)} aria-label={`Resume ${item.title}`}><Play size={24} fill="currentColor" /></Link>}<span className={s.remaining}>{remainingTime(item.positionSeconds, item.durationSeconds)}</span></div><ProgressBar label={`${item.title} progress`} value={item.positionSeconds} max={item.durationSeconds} /><h3>{item.title}</h3><p>{item.releaseYear || 'Film'} · {profile?.name || 'Preview profile'}</p></article>
}
function LiveProgress({ profile, movies }: { profile: Profile; movies: HomeMovie[] }) {
  const [state, setState] = useState<{ items: HomeProgress[]; loading: boolean; error: boolean }>({ items: [], loading: true, error: false }); const [attempt, setAttempt] = useState(0)
  useEffect(() => { let active = true; identity.continueWatching(profile.id).then(page => { if (active) setState({ items: page.items, loading: false, error: false }) }).catch(() => { if (active) setState({ items: [], loading: false, error: true }) }); return () => { active = false } }, [profile.id, attempt])
  return <HomeRail title="Continue Watching" eyebrow="RIGHT WHERE YOU LEFT OFF" description={`Your unfinished stories · ${profile.name}`} href="/continue-watching" count={state.items.length} loading={state.loading} empty={state.error ? <RetryFeed message="Could not load your saved positions." retry={() => { setState({ items: [], loading: true, error: false }); setAttempt(value => value + 1) }} /> : <>Your next watch starts here. Play a film to save your place. <Link to="/browse">Explore films</Link></>}><ProgressCards items={state.items} movies={movies} profile={profile} /></HomeRail>
}
export function HomeContinue({ profile, movies, demoItems, onDemo }: { profile?: Profile; movies: HomeMovie[]; demoItems?: HomeProgress[]; onDemo: () => void }) {
  if (demoItems) return <HomeRail title="Continue Watching" eyebrow="RIGHT WHERE YOU LEFT OFF" description="A few stories still on your mind." count={demoItems.length}><ProgressCards items={demoItems} movies={movies} onDemo={onDemo} /></HomeRail>
  if (profile) return <LiveProgress key={profile.id} profile={profile} movies={movies} />
  return <HomeRail title="Continue Watching" eyebrow="YOUR OWN MOVIE NIGHT" empty={<>Sign in to pick up where you left off. <Link to="/login">Sign in</Link></>} />
}
