import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { Badge, Button, EmptyState, Select, Tabs } from '../../ui'
import s from './Support.module.css'

export interface InboxNotification { id: string; title: string; body: string; category: 'account' | 'billing' | 'playback'; createdAt: string; read: boolean }
export interface NotificationInboxProps { initialItems: InboxNotification[]; markRead: (ids: string[]) => Promise<void> }
/** Integration seam: mount with an account key and a complete server snapshot. Never persist another account's inbox. */
export function NotificationInbox({ initialItems, markRead }: NotificationInboxProps) {
  const [items, setItems] = useState(initialItems)
  const [category, setCategory] = useState('all')
  const [tab, setTab] = useState('all')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const unread = items.filter(item => !item.read).length
  async function read(ids: string[]) {
    if (pending.current || !ids.length) return
    pending.current = true; setBusy(true); setError('')
    try { await markRead(ids); setItems(previous => previous.map(item => ids.includes(item.id) ? { ...item, read: true } : item)) }
    catch { setError('Could not mark notifications as read. Nothing changed. Try again.') }
    finally { pending.current = false; setBusy(false) }
  }
  const visible = items.filter(item => (category === 'all' || item.category === category) && (tab !== 'unread' || !item.read))
  const content = visible.length ? <ul className={s.inbox}>{visible.map(item => <li className={s.message} data-unread={!item.read} key={item.id}><Bell size={20} aria-hidden="true" /><div><div className={s.actions}><Badge>{item.category}</Badge>{!item.read && <Badge>Unread</Badge>}</div><h2>{item.title}</h2><p>{item.body}</p><time dateTime={item.createdAt}>{Number.isNaN(Date.parse(item.createdAt)) ? 'Date unavailable' : new Date(item.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></div>{!item.read && <Button variant="ghost" disabled={busy} onClick={() => void read([item.id])}>Mark as read</Button>}</li>)}</ul> : <EmptyState title={tab === 'unread' ? 'You are all caught up' : 'No notifications here'} description="Try another category or check back later." icon={<Bell aria-hidden="true" />} />
  return <><div className={s.toolbar}><p role="status">{unread} unread notifications</p><Button variant="secondary" disabled={!unread || busy} loading={busy} onClick={() => void read(items.filter(item => !item.read).map(item => item.id))}>Mark all as read</Button></div><Select label="Notification category" value={category} onChange={event => setCategory(event.target.value)}><option value="all">All categories</option><option value="account">Account</option><option value="billing">Billing</option><option value="playback">Playback</option></Select>{error && <p role="alert" className={s.error}>{error}</p>}<Tabs label="Notification status" value={tab} onValueChange={setTab} items={[{ id: 'all', label: 'All', content: tab === 'all' ? content : null }, { id: 'unread', label: `Unread (${unread})`, content: tab === 'unread' ? content : null }]} /></>
}
export function NotificationCenter() {
  return <main tabIndex={-1} className={s.page}><header className={s.hero}><span className={s.eyebrow}>YOUR INBOX</span><h1>Notifications</h1><p>Updates, without interrupting the movie.</p></header><section className={s.card}><EmptyState title="Inbox not connected" description="This deployment does not provide a notification delivery or read-state API. Unread counts and read actions are unavailable; this does not mean there are no account updates." icon={<Bell aria-hidden="true" />} action={<div className={s.actions}><Link to="/account">Account overview</Link><Link to="/subscription">Check subscription</Link><Link to="/help">Get help</Link></div>} /></section></main>
}
