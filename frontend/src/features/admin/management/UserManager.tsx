import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Avatar, Badge, Button, Drawer, EmptyState, ErrorState, Input, Select, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import { UUID_PATTERN } from '../../../services/media'
import { AdminPageHeader, DataTable } from '../AdminComponents'
import { useAdminResource } from '../content/useAdminResource'
import { activityLabel } from './managementModel'
import s from './Management.module.css'
const date = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Unavailable'
export function UserManager() {
  const [params, setParams] = useSearchParams(), [selected, setSelected] = useState('')
  const q = Array.from(params.get('q') || '').slice(0, 100).join(''), [debounced, setDebounced] = useState(q.trim())
  const role = ['ADMIN', 'VIEWER'].includes(params.get('role') || '') ? params.get('role')! : ''
  const verified = ['true', 'false'].includes(params.get('verified') || '') ? params.get('verified')! : ''
  const before = UUID_PATTERN.test(params.get('before') || '') ? params.get('before')! : ''
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(q.trim()), 300); return () => window.clearTimeout(timer) }, [q])
  const read = useCallback((signal: AbortSignal) => identity.adminUsers({ limit: 20, q: debounced, role, verified, before }, signal), [debounced, role, verified, before])
  const resource = useAdminResource(`users:${debounced}:${role}:${verified}:${before}`, read)
  function filter(key: string, value: string) { const next = new URLSearchParams(params); next.delete('before'); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: key === 'q' }) }
  const loading = resource.loading || debounced !== q.trim()
  return <main><AdminPageHeader title="Users" description="Search registered accounts and inspect authorized identity information." actions={<Button variant="secondary" disabled={loading} onClick={resource.reload}>Refresh users</Button>} />
    <section className={s.notice}><Badge>Identity directory</Badge><p>Names and initials come from the primary viewing profile. A separate full name, avatar image, suspension status and cross-account billing data are not stored in this directory.</p></section>
    <div className={s.toolbar}><Input label="Search users" type="search" placeholder="Email or primary profile name" maxLength={200} value={q} onChange={event => filter('q', event.target.value)} /><Select label="Role" value={role} onChange={event => filter('role', event.target.value)}><option value="">All roles</option><option value="VIEWER">Viewer</option><option value="ADMIN">Administrator</option></Select><Select label="Verification status" value={verified} onChange={event => filter('verified', event.target.value)}><option value="">All accounts</option><option value="true">Email verified</option><option value="false">Email unverified</option></Select><Button variant="ghost" disabled={!q && !role && !verified && !before} onClick={() => setParams({})}>Clear filters</Button></div>
    {loading ? <Skeleton height="20rem" /> : resource.error ? <ErrorState title="Users unavailable" description={resource.error} onRetry={resource.reload} /> : !resource.data?.items.length ? <EmptyState title="No matching users" description="Try another email, profile name or filter." /> : <section className={s.panel}><DataTable caption={`${resource.data.items.length} accounts on this page, newest registrations first`} rows={resource.data.items} rowKey={user => user.id} pageSize={20} columns={[
      { id: 'user', label: 'User', render: user => <div className={s.userCell}><Avatar name={user.name || user.email} size="sm" /><div><strong>{user.name || 'No primary profile'}</strong><small>{user.email}</small></div></div> },
      { id: 'role', label: 'Role', render: user => <Badge>{user.role === 'ADMIN' ? 'Administrator' : 'Viewer'}</Badge> },
      { id: 'plan', label: 'Subscription', render: () => <span className={s.muted}>Not exposed</span> },
      { id: 'created', label: 'Registered', render: user => date(user.createdAt) },
      { id: 'status', label: 'Email status', render: user => <Badge tone={user.emailVerified ? 'success' : 'warning'}>{user.emailVerified ? 'Verified' : 'Unverified'}</Badge> },
      { id: 'actions', label: 'Actions', render: user => <Button variant="ghost" aria-label={`Inspect ${user.email}`} onClick={() => setSelected(user.id)}>Inspect</Button> },
    ]} /></section>}
    <nav className={s.pagination} aria-label="User pagination"><Button variant="secondary" disabled={loading || !before} onClick={() => filter('before', '')}>Newest page</Button><Button variant="secondary" disabled={loading || !resource.data?.nextCursor} onClick={() => filter('before', resource.data!.nextCursor!)}>Next page</Button></nav>
    <section className={s.notice}><strong>Administrative account actions</strong><p>Role changes, suspension, restoration and administrative deletion are not exposed by the current identity API. No self-service endpoint is used to change another account. Administrator provisioning remains an operator command.</p></section>
    {selected && <UserDetails key={selected} id={selected} close={() => setSelected('')} />}
  </main>
}
function UserDetails({ id, close }: { id: string; close: () => void }) {
  const read = useCallback((signal: AbortSignal) => identity.adminUser(id, signal), [id]), resource = useAdminResource(`user:${id}`, read), user = resource.data
  return <Drawer open onOpenChange={open => { if (!open) close() }} title="User details"><div className={s.details}>{resource.loading ? <Skeleton height="20rem" /> : resource.error ? <ErrorState description={resource.error} onRetry={resource.reload} /> : user && <>
    <div className={s.userCell}><Avatar name={user.name || user.email} /><div><h3>{user.name || 'No primary profile'}</h3><p>{user.email}</p></div></div><dl><dt>Account reference</dt><dd>{user.id}</dd><dt>Role</dt><dd>{user.role}</dd><dt>Email verification</dt><dd>{user.emailVerified ? 'Verified' : 'Unverified'}</dd><dt>Registered</dt><dd>{date(user.createdAt)}</dd><dt>Suspension status</dt><dd>Not supported by the identity API</dd></dl>
    <h3>Viewing profiles</h3>{user.profiles.length ? <ul>{user.profiles.map(profile => <li key={profile.id}>{profile.name}</li>)}</ul> : <p>No viewing profiles.</p>}
    <h3>Subscription & transactions</h3><p>Open this account's synchronized subscription records or retained checkout reservations. A confirmed transaction ledger is not available.</p><div className={s.actions}><Link to={`/admin/subscriptions?q=${encodeURIComponent(user.id)}`}>View subscriptions</Link><Link to={`/admin/transactions?q=${encodeURIComponent(user.id)}`}>View checkout records</Link></div>
    <h3>Recent identity activity</h3><p>Up to 10 recorded account and profile events. Viewing history and session identifiers are private.</p>{user.recentActivity.length ? <ol className={s.activity}>{user.recentActivity.map((item, index) => <li key={`${item.createdAt}:${index}`}><strong>{activityLabel(item.event)}</strong><time dateTime={item.createdAt}>{date(item.createdAt)}</time></li>)}</ol> : <p>No identity activity recorded.</p>}
    <Button variant="secondary" onClick={resource.reload}>Refresh user</Button>
  </>}</div></Drawer>
}
