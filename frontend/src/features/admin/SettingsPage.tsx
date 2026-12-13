import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LockKeyhole, ShieldCheck } from 'lucide-react'
import { Badge, Button, EmptyState, ErrorState, Input, Skeleton, Tabs } from '../../ui'
import { identity } from '../../services/identity'
import { AdminPageHeader } from './AdminComponents'
import { useAdminResource } from './content/useAdminResource'
import { settingsSections, validAccountId } from './settingsModel'
import s from './Settings.module.css'

function AccountEvents({ accountId }: { accountId: string }) {
  const read = useCallback((signal: AbortSignal) => identity.adminUser(accountId, signal), [accountId])
  const resource = useAdminResource(accountId, read)
  if (resource.loading) return <Skeleton height="10rem" />
  if (resource.error) return <ErrorState title="Activity unavailable" description={resource.error} onRetry={resource.reload} />
  return <section aria-label="Account activity results"><div className={s.resultHeading}><h3>Recent account events</h3><Button variant="secondary" onClick={resource.reload}>Refresh activity</Button></div><p className={s.note}>Latest retained events only. Account deletion can remove this history. Account reference: <code>{accountId}</code></p>{resource.data?.recentActivity.length ? <ol className={s.events}>{resource.data.recentActivity.map((event, index) => <li key={`${event.createdAt}:${index}`}><strong>{event.event.replaceAll('_', ' ')}</strong><time dateTime={event.createdAt}>{Number.isFinite(Date.parse(event.createdAt)) ? new Date(event.createdAt).toLocaleString() : 'Date unavailable'}</time></li>)}</ol> : <EmptyState title="No retained account events" />}</section>
}
function AuditLookup() {
  const [draft, setDraft] = useState(''), [selected, setSelected] = useState(''), [error, setError] = useState('')
  return <><form className={s.lookup} noValidate onSubmit={event => { event.preventDefault(); const value = draft.trim(); if (!validAccountId(value)) { setError('Enter a valid account UUID.'); return } setError(''); setSelected(value) }}><Input label="Account ID" value={draft} onChange={event => setDraft(event.target.value)} hint="Use an account UUID from the user directory. This lookup does not change account settings." error={error} /><div className={s.actions}><Button type="submit">Load activity</Button><Button variant="secondary" onClick={() => { setDraft(''); setSelected(''); setError('') }}>Clear lookup</Button><Link to="/admin/users">Find an account</Link></div>{error && <p role="alert" className={s.error}>{error}</p>}</form>{selected && <AccountEvents key={selected} accountId={selected} />}</>
}
export function SettingsPage() {
  const [params, setParams] = useSearchParams()
  const selected = settingsSections.find(section => section.id === params.get('section'))?.id || 'general'
  return <main><AdminPageHeader title="System settings" description="Platform capabilities, configuration ownership and authorized account activity." /><section className={s.notice}><ShieldCheck aria-hidden="true" /><div><strong>Configuration stays under operator control</strong><p>There is currently no administrator settings write API. This workspace describes supported capabilities; it does not read deployment environment variables or expose credentials.</p></div><Badge>Read-only</Badge></section><Tabs label="System settings sections" value={selected} onValueChange={id => setParams({ section: id })} items={settingsSections.map(section => ({ id: section.id, label: section.label, content: selected === section.id ? <section className={s.panel}><div className={s.heading}><LockKeyhole aria-hidden="true" /><div><p className={s.eyebrow}>System settings / {section.label}</p><h2>{section.title}</h2></div></div><p className={s.description}>{section.description}</p><div className={s.dependency}><Badge tone="warning">Backend implementation required</Badge><p>{section.dependency}</p></div>{'link' in section && <Link className={s.link} to={section.link}>{section.action} <span aria-hidden="true">→</span></Link>}{section.id === 'audit' && <AuditLookup />}<p className={s.note}>No editable settings in this section. Save, reset, unsaved-change warnings and sensitive-change confirmations require a supported, authorized persistence operation.</p></section> : null }))} /></main>
}
