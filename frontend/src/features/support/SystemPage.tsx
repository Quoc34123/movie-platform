import { Component, useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Clapperboard } from 'lucide-react'
import { Button } from '../../ui'
import s from './Support.module.css'

export type SystemKind = '403' | '404' | '500' | 'offline' | '503'
const messages: Record<SystemKind, { title: string; text: string; label: string }> = {
  '403': { title: 'This scene is restricted', text: 'Your current account does not have permission to open this page. Try an authorized account or return to the collection.', label: '403 / FORBIDDEN' },
  '404': { title: 'A scene we could not find', text: 'This address does not match a page. The link may have changed, or the page may no longer be available.', label: '404 / NOT FOUND' },
  '500': { title: 'An unexpected interruption', text: 'Something prevented this page from opening. Reload to try again. If it keeps happening, share the steps with the deployment operator.', label: '500 / APPLICATION ERROR' },
  offline: { title: 'Your connection took a break', text: 'Check Wi-Fi or mobile data, then try again. Streaming and account updates need a working connection.', label: 'OFFLINE' },
  '503': { title: 'A brief intermission', text: 'The service is temporarily unavailable. Wait a moment and retry. No payment or account changes are confirmed by this page.', label: '503 / SERVICE UNAVAILABLE' },
}
export function SystemPage({ kind, onRetry }: { kind: SystemKind; onRetry?: () => void }) {
  const message = messages[kind]
  return <main tabIndex={-1} className={`${s.page} ${s.system}`}><div className={s.filmFrame} aria-hidden="true"><Clapperboard strokeWidth={1} /><span>{kind === 'offline' ? '—' : kind}</span></div><span className={s.eyebrow}>{message.label}</span><h1>{message.title}</h1><p>{message.text}</p><div className={s.actions}><Link className={s.primaryLink} to="/">Go home</Link>{['500', '503', 'offline'].includes(kind) ? <Button variant="secondary" onClick={onRetry || (() => window.location.reload())}>Retry</Button> : <Button variant="secondary" onClick={() => { if (window.history.state?.idx > 0) window.history.back(); else window.location.assign('/') }}>Go back</Button>}<Link to="/help#contact">Contact & help</Link></div></main>
}
export class SystemBoundary extends Component<{ children: ReactNode; resetKey?: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidUpdate(previous: Readonly<{ children: ReactNode; resetKey?: string }>) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }
  render() { return this.state.failed ? <SystemPage kind="500" /> : this.props.children }
}
/** Browser offline is a connection hint, never proof of payment or server status. */
export function OfflineNotice() {
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine, () => true)
  return online ? null : <div className={s.offlineNotice} role="status">Your browser is offline. <Link to="/offline">Connection help</Link></div>
}
function subscribeConnection(listener: () => void) {
  window.addEventListener('online', listener); window.addEventListener('offline', listener)
  return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener) }
}
