import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Input } from '../../../ui'
import type { BillingCustomer } from '../../../services/adminBilling'
import { pageRangeError } from './billingModel'
import s from './BillingAdmin.module.css'
export function Customer({ customer, id }: { customer: BillingCustomer | null; id: string }) { return <div className={s.customer}><strong>{customer?.name || 'Name unavailable'}</strong><small>{customer?.email || id}</small>{customer && <Link to={`/admin/users?q=${encodeURIComponent(customer.email)}`}>User directory</Link>}</div> }
export function BillingStatus({ status }: { status: string }) { return <Badge tone={status === 'active' ? 'success' : ['canceled', 'unpaid', 'incomplete_expired'].includes(status) ? 'error' : 'neutral'}>{status.replaceAll('_', ' ')}</Badge> }
export function SandboxNotice({ children }: { children?: React.ReactNode }) { return <section className={s.notice}><Badge tone="warning">Sandbox billing</Badge><p>No real charges. {children || 'Values come from the configured plan policy and locally synchronized subscriptions.'}</p></section> }
export function DateFilter({ from, to, apply, label, paired = false }: { from: string; to: string; apply: (dates: Record<string, string>) => void; label: string; paired?: boolean }) {
  const [start, setStart] = useState(from), [end, setEnd] = useState(to), [error, setError] = useState('')
  return <form className={s.dateForm} onSubmit={event => { event.preventDefault(); const problem = pageRangeError(start, end, paired); setError(problem); if (!problem) apply({ from: start, to: end }) }}><fieldset><legend>{label}</legend><Input label="From date" type="date" value={start} max={end || undefined} onChange={event => setStart(event.target.value)} /><Input label="To date" type="date" value={end} min={start || undefined} onChange={event => setEnd(event.target.value)} /><Button variant="secondary" type="submit">Apply dates</Button><Button variant="ghost" onClick={() => { setStart(''); setEnd(''); setError(''); apply({ from: '', to: '' }) }}>Reset dates</Button></fieldset>{error && <p role="alert" className={s.error}>{error}</p>}</form>
}
export function CursorNavigation({ before, next, disabled, change }: { before: string; next?: string | null; disabled: boolean; change: (values: Record<string, string>) => void }) { return <nav className={s.pagination} aria-label="Billing pagination"><Button variant="secondary" disabled={disabled || !before} onClick={() => change({ before: '' })}>Newest page</Button><Button variant="secondary" disabled={disabled || !next} onClick={() => change({ before: next! })}>Next page</Button></nav> }
