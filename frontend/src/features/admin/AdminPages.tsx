import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, CircleDollarSign, Clock3, Film, FileVideo, Tags, Tv, UserPlus, Users, Wallet } from 'lucide-react'
import { Button, EmptyState, ErrorState, Skeleton } from '../../ui'
import { inDateRange, type AdminMovie, type DateRange } from '../../services/admin'
import { useAdminData } from './useAdminData'
import { identity } from '../../services/identity'
import { useAdminResource } from './content/useAdminResource'
import { AdminPageHeader, ChartCard, DataTable, DateRangePicker, StatCard, StatusBadge, type DataColumn } from './AdminComponents'
import s from './Admin.module.css'

const emptyRange = { from: '', to: '' }
function DataGuard({ children }: { children: ReactNode }) {
  const { loading, error, refresh } = useAdminData()
  return loading ? <div className={s.loading} aria-label="Loading administration data"><Skeleton height="8rem" /><Skeleton height="18rem" /><Skeleton height="14rem" /></div> : error ? <ErrorState title="Administration data unavailable" description={error} onRetry={refresh} /> : children
}
function SnapshotNote() {
  const { snapshot } = useAdminData()
  return snapshot && <p className={s.datasetNote}>Live catalog reads · Loaded {new Date(snapshot.loadedAt).toLocaleString()} · {snapshot.movies.length} movies, {snapshot.genres.length} genres. {!snapshot.moviesComplete || !snapshot.genresComplete ? 'Bounded to 1,000 records per collection; counts are lower bounds. Tables and charts cover loaded records only.' : 'All catalog pages loaded. Concurrent updates can change these counts; this is not an analytics snapshot.'}</p>
}
function GenreDistribution({ movies }: { movies: AdminMovie[] }) {
  const counts = new Map<string, { name: string; count: number }>()
  for (const movie of movies) for (const genre of movie.genres) { const previous = counts.get(genre.id); counts.set(genre.id, { name: genre.name, count: (previous?.count || 0) + 1 }) }
  const genres = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 8)
  const max = Math.max(1, ...genres.map(genre => genre.count))
  return genres.length ? <ul className={s.bars} aria-label="Movies by genre in loaded catalog">{genres.map(genre => <li key={genre.name}><div><span>{genre.name}</span><strong>{genre.count}</strong></div><span className={s.barTrack} aria-hidden="true"><span style={{ width: `${genre.count / max * 100}%` }} /></span></li>)}</ul> : <EmptyState title="No genre assignments" description="No genre data matches these catalog dates." />
}
function CatalogGrowth({ movies }: { movies: AdminMovie[] }) {
  const counts = new Map<string, number>()
  for (const movie of movies) { if (Number.isFinite(Date.parse(movie.createdAt))) { const month = new Date(movie.createdAt).toISOString().slice(0, 7); counts.set(month, (counts.get(month) || 0) + 1) } }
  const months = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12)
  const max = Math.max(1, ...months.map(([, count]) => count))
  return months.length ? <div className={s.growth} role="list" aria-label="Catalog additions by UTC month">{months.map(([month, count]) => <div role="listitem" key={month}><strong>{count}</strong><span className={s.growthTrack} aria-hidden="true"><span style={{ height: `${count / max * 100}%` }} /></span><small>{month}</small></div>)}</div> : <EmptyState title="No additions in this range" />
}
const unavailableCharts = [
  { title: 'Revenue over time', description: 'Provider-confirmed revenue, currency and reporting periods.', unavailable: 'The backend does not expose aggregate transaction or revenue data.' },
  { title: 'Viewing activity', description: 'Platform-wide watch time and playback activity.', unavailable: 'Profile watch history is private activity, not an administrative analytics feed.' },
  { title: 'Popular genres', description: 'Genre popularity measured by viewing activity.', unavailable: 'No genre viewing metrics exist. The catalog distribution below measures movie assignments only.' },
  { title: 'Most watched movies', description: 'Titles ranked by verified viewing activity.', unavailable: 'The current backend does not expose movie viewing rankings.' },
]
export function AdminDashboard() {
  const { snapshot, loading, refresh } = useAdminData()
  const readMetrics = useCallback((signal: AbortSignal) => identity.adminBillingAnalytics({}, signal), [])
  const metrics = useAdminResource('dashboard-metrics', readMetrics)
  const [range, setRange] = useState<DateRange>(emptyRange)
  const movies = snapshot?.movies || []
  const filtered = movies.filter(movie => inDateRange(movie.createdAt, range))
  const recent = [...filtered].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5)
  return <main><AdminPageHeader title="Dashboard" description="Your catalog and operations, in one workspace." actions={<><Link className={s.actionLink} to="/admin/uploads"><FileVideo size={17} aria-hidden="true" />Upload media</Link><Button variant="secondary" loading={loading || metrics.loading} onClick={() => { refresh(); metrics.reload() }}>Refresh data</Button></>} /><DataGuard><SnapshotNote />{metrics.loading ? <p role="status">Loading account and subscription metrics…</p> : metrics.error ? <ErrorState title="Account metrics unavailable" description={metrics.error} onRetry={metrics.reload} /> : <p className={s.datasetNote}>Account metrics observed {metrics.data && new Date(metrics.data.observedAt).toLocaleString()}. Registrations cover {metrics.data?.from} through {metrics.data?.to} UTC and retained accounts only; active subscribers are a current sandbox snapshot. <Link to="/admin/analytics">Open analytics</Link></p>}<div className={s.statGrid}>
    <StatCard label="Total users" detail="" icon={<Users />} /><StatCard label="Active subscribers" value={metrics.data?.subscriptions.activeSubscribers} detail="Current sandbox Premium access" icon={<Wallet />} /><StatCard label="Total movies" value={snapshot ? `${movies.length}${snapshot.moviesComplete ? '' : '+'}` : undefined} detail="Published and draft catalog records" icon={<Film />} /><StatCard label="Total TV series" detail="" icon={<Tv />} />
    <StatCard label="Total revenue" detail="" icon={<CircleDollarSign />} /><StatCard label="Total viewing hours" detail="" icon={<Clock3 />} /><StatCard label="New registrations" value={metrics.data?.registrations.total} detail="Retained accounts in the UTC window above" icon={<UserPlus />} /><StatCard label="Catalog genres" value={snapshot ? `${snapshot.genres.length}${snapshot.genresComplete ? '' : '+'}` : undefined} detail="Genre taxonomy records" icon={<Tags />} />
    </div><div className={s.sectionHeading}><div><h2>Catalog intelligence</h2><p>Creation-date filters apply to catalog charts and recently added movies only. Catalog totals remain all time; account metrics use the scope stated above.</p></div><DateRangePicker value={range} onChange={setRange} /></div><div className={s.chartGrid}><ChartCard title="Catalog additions" description="Movies created by UTC month, showing up to 12 months with records. Not user growth."><CatalogGrowth movies={filtered} /></ChartCard><ChartCard title="Catalog genre distribution" description="Movie assignments in the selected creation range; movies can have multiple genres. Not viewing popularity."><GenreDistribution movies={filtered} /></ChartCard>{unavailableCharts.map(chart => <ChartCard key={chart.title} {...chart} />)}</div>
    <div className={s.sectionHeading}><h2>Recent activity</h2><StatusBadge status="read-only" /></div><section className={s.card}><div className={s.cardHeading}><h2>Recently added movies</h2><Link to="/admin/movies">Browse catalog</Link></div><DataTable caption="Most recently created movies in the selected catalog date range" rows={recent} rowKey={movie => movie.id} columns={movieColumns} pageSize={5} /></section><div className={s.widgetGrid}>{[
      ['Payment ledger', 'A settled transaction ledger is not available. The Transactions workspace exposes latest checkout reservations with unknown payment amounts and outcomes.'], ['Viewing analytics', 'Platform-wide viewing duration and retention require aggregate telemetry. Private profile history is not a platform metric.'],
    ].map(([title, description]) => <section className={s.card} key={title}><h2>{title}</h2><p className={s.muted}>{description}</p><StatusBadge status="unavailable" /></section>)}</div></DataGuard></main>
}
const movieColumns: DataColumn<AdminMovie>[] = [
  { id: 'title', label: 'Movie', render: movie => <div className={s.movieCell}><span className={s.filmIcon}><Film size={18} aria-hidden="true" /></span><div><strong>{movie.title}</strong><small>{movie.releaseYear || 'Year not supplied'}</small></div></div>, sortValue: movie => movie.title },
  { id: 'status', label: 'Status', render: movie => <StatusBadge status={movie.published ? 'published' : 'draft'} />, sortValue: movie => movie.published ? 1 : 0 },
  { id: 'created', label: 'Added', render: movie => Number.isFinite(Date.parse(movie.createdAt)) ? new Date(movie.createdAt).toLocaleDateString() : 'Unknown', sortValue: movie => movie.createdAt },
]
const capabilityPages: Record<string, { title: string; description: string; dependency: string }> = {
  tv: { title: 'TV Series', description: 'Series catalog workspace.', dependency: 'The catalog currently supports movies only. TV series, season and episode APIs are not implemented.' },
  episodes: { title: 'Seasons and Episodes', description: 'Episodic content workspace.', dependency: 'Season ordering, episode metadata and episode publishing require a series backend. Movie uploads cannot be treated as episodes.' },
  settings: { title: 'Settings', description: 'Deployment configuration and administration capabilities.', dependency: 'Runtime system settings are managed by the deployment operator. No settings API or editable administrative configuration is exposed.' },
}
export function AdminCapabilityPage({ section }: { section: string }) {
  const page = capabilityPages[section]
  if (!page) return <main><AdminPageHeader title="Page not found" description="This administrative address does not exist." /><Link to="/admin">Return to dashboard</Link></main>
  return <main><AdminPageHeader title={page.title} description={page.description} /><section className={s.card}><EmptyState title="Backend integration required" description={page.dependency} icon={<BarChart3 aria-hidden="true" />} action={<div className={s.actions}><Link to="/admin">Dashboard</Link><Link to="/admin/movies">Available movie catalog</Link></div>} /></section>{section === 'settings' && <section className={s.card}><h2>Available operations</h2><dl className={s.capabilities}><dt>Catalog data</dt><dd>Authenticated movie and genre reads</dd><dt>Private media</dt><dd>MP4 upload, processing inspection and private preview</dd><dt>Payments</dt><dd>Sandbox plans, subscription snapshots and checkout records</dd><dt>Your account security</dt><dd><Link to="/account/security">Manage your password and sessions</Link></dd></dl></section>}</main>
}
