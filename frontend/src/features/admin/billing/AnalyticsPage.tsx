import { useCallback } from 'react'
import { UserPlus, Users, CalendarClock, Clock3 } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import { AdminPageHeader, ChartCard, StatCard } from '../AdminComponents'
import { useAdminResource } from '../content/useAdminResource'
import { BillingStatus, DateFilter, SandboxNotice } from './BillingShared'
import { timeLabel, useBillingFilters } from './billingModel'
import s from './BillingAdmin.module.css'
const unavailable = [
  ['Revenue trends', 'Confirmed transaction amounts, currencies and payment dates are not retained in a reporting ledger.'],
  ['Subscription growth', 'Historical subscriber snapshots and subscription start dates are unavailable. Current state is shown separately.'],
  ['Subscription cancellation trends', 'The current cancellation flags do not establish when a cancellation occurred.'],
  ['Most watched content', 'No aggregate viewing event feed is available. Saved playback positions do not establish viewing counts.'],
  ['Genre popularity', 'Movie assignments are catalog metadata; viewing popularity is unavailable.'],
  ['Viewing duration', 'Playback resume positions are not cumulative time spent watching. A viewing telemetry feed is required.'],
  ['User retention', 'Cohort activity and retention windows are unavailable. Registration counts alone do not establish retention.'],
]
export function AnalyticsPage() {
  const filters = useBillingFilters()
  const read = useCallback((signal: AbortSignal) => identity.adminBillingAnalytics({ from: filters.from, to: filters.to }, signal), [filters.from, filters.to])
  const resource = useAdminResource(`analytics:${filters.from}:${filters.to}`, read), data = resource.data
  return <main><AdminPageHeader title="Analytics" description="Recorded account registrations and current subscription snapshots." actions={<Button variant="secondary" disabled={resource.loading} onClick={resource.reload}>Refresh analytics</Button>} /><SandboxNotice>Subscription values describe sandbox billing. All figures below come from backend records; no demonstration metrics are mixed into this report.</SandboxNotice><DateFilter key={`${filters.from}:${filters.to}`} from={filters.from} to={filters.to} apply={filters.change} label="Registration dates (UTC), maximum 366 days" paired />
    {resource.loading ? <div className={s.charts}><Skeleton height="12rem" /><Skeleton height="12rem" /></div> : resource.error ? <ErrorState title="Analytics unavailable" description={resource.error} onRetry={resource.reload} /> : data && <>
      <p className={s.muted}>Registration range: {data.from} to {data.to}, inclusive UTC. Observed {timeLabel(data.observedAt)}. Subscription counts are a current snapshot and do not change with the registration date filter.</p>
      <div className={s.stats}><StatCard label="Retained registrations in range" value={data.registrations.total} detail="Accounts still present, grouped by registration date" icon={<UserPlus />} /><StatCard label="Active Premium subscribers" value={data.subscriptions.activeSubscribers} detail="Current active status and unexpired entitlement" icon={<Users />} /><StatCard label="Scheduled cancellations" value={data.subscriptions.scheduledCancellations} detail="Current period-end cancellation flags" icon={<CalendarClock />} /><StatCard label="Cancellation requests" value={data.subscriptions.cancellationRequests} detail="Current requests awaiting confirmation" icon={<Clock3 />} /></div>
      <div className={s.charts}><ChartCard title="Retained account registrations" description="Counts come from currently retained accounts. Account deletion can restate historical registration counts.">
        {data.registrations.total ? <><div className={s.dailyChart} tabIndex={0} role="region" aria-label="Daily registrations chart; scroll horizontally for more dates">{data.registrations.daily.map(day => <div className={s.dailyColumn} key={day.date}><strong>{day.count}</strong><div className={s.track}><span style={{ height: `${day.count / Math.max(1, ...data.registrations.daily.map(point => point.count)) * 100}%` }} /></div><time dateTime={day.date}>{day.date.slice(5)}</time></div>)}</div><details className={s.dataDisclosure}><summary>View daily data</summary><div className={s.tableScroll}><table aria-label="Daily registrations data"><thead><tr><th scope="col">UTC date</th><th scope="col">Registrations</th></tr></thead><tbody>{data.registrations.daily.map(day => <tr key={day.date}><th scope="row">{day.date}</th><td>{day.count}</td></tr>)}</tbody></table></div></details></> : <EmptyState title="No retained registrations in this range" />}
      </ChartCard><ChartCard title="Current subscription distribution" description="Latest synchronized statuses of retained provider subscription records, excluding accounts pending deletion.">{data.subscriptions.statusCounts.length ? <ul className={s.statusChart}>{data.subscriptions.statusCounts.map(item => <li key={item.status}><div><BillingStatus status={item.status} /><strong>{item.count.toLocaleString()}</strong></div><div className={s.horizontalTrack} aria-hidden="true"><span style={{ width: `${item.count / Math.max(1, ...data.subscriptions.statusCounts.map(point => point.count)) * 100}%` }} /></div></li>)}</ul> : <EmptyState title="No retained subscription records" />}</ChartCard></div>
    </>}
    <section className={s.coverage} aria-labelledby="reporting-coverage"><div className={s.sectionHeading}><h2 id="reporting-coverage">Reporting coverage</h2><Badge>Available data only</Badge></div><p className={s.muted}>The following metrics need additional recorded data. No estimated values are displayed.</p><dl>{unavailable.map(([title, description]) => <div key={title}><dt>{title}</dt><dd>{description}</dd></div>)}</dl></section>
  </main>
}
