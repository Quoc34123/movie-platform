/** Explicit development preview only. */
import type { Account } from '../../services/identity'
import { HomeExperience } from './HomePage'
import { movies, feeds, genres, collections, progress } from './homeDemoData'
function ready<T>(items: T[]) { return { data: { items, nextCursor: null }, loading: false, error: false, retry: () => {} } }
export default function HomeDemo({ account }: { account: Account | null }) { return <HomeExperience account={account} demo feeds={feeds} movies={ready(movies)} genres={ready(genres)} collections={ready(collections)} demoProgress={progress} /> }
