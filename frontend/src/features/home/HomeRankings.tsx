import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { catalog, contentKind } from '../../services/catalog'
import { HomeRail, RetryFeed } from './HomeRail'
import type { HomeMovie } from './homeModel'
import { useHomeResource } from './useHomeResource'

export function HomeRankings({ cards }: { cards: (movies: HomeMovie[], ranked?: boolean) => ReactNode }) {
  const rankings = useHomeResource(catalog.rankings)
  const trending = rankings.data?.trending.map(movie => ({ ...movie, kind: contentKind(movie) })) || []
  const popular = rankings.data?.popular.map(movie => ({ ...movie, kind: contentKind(movie) })) || []
  const error = rankings.error ? <RetryFeed message="Could not load rankings." retry={rankings.retry} /> : null
  return <>
    <HomeRail title="Trending Now" eyebrow="THE CONVERSATION STARTS HERE" description="Most watched over the last 7 days." count={trending.length} ranked loading={rankings.loading}
      empty={error || <>No films have viewing activity in the last 7 days yet. <Link to="/movies">Explore the collection</Link></>}>{cards(trending, true)}</HomeRail>
    <HomeRail title="Popular Movies" description="The most watched movies of all time." count={popular.length} loading={rankings.loading}
      empty={error || <>No movies have viewing activity yet. <Link to="/movies">Browse movies</Link></>}>{cards(popular)}</HomeRail>
  </>
}
