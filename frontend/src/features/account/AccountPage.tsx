import { startTransition, useCallback, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Bell, ReceiptText } from 'lucide-react'
import { Button, ConfirmDialog } from '../../ui'
import { identity, type Account } from '../../services/identity'
import { LoginRedirect } from '../auth/AuthRedirect'
import { DeleteAccount } from '../identity/AccountPrivacy'
import { AccountLayout } from './AccountLayout'
import { accountSections, type AccountSection } from './accountSections'
import { AccountProfile } from './AccountProfile'
import { AccountSecurity } from './AccountSecurity'
import { AccountSubscription } from './AccountSubscription'
import { AccountPreferences } from './AccountPreferences'
import { useUnsavedChanges } from './useUnsavedChanges'
import { clearPreferences } from './playbackPreferences'
import s from './Account.module.css'
import { AccountSessionContext } from './accountSession'

export function AccountPage({ account, onUpdate, onLogout, section: override }: { account: Account | null; onUpdate: (value: Account) => void; onLogout: () => void; section?: AccountSection }) {
  const { section = 'profile' } = useParams()
  if (!account) return <LoginRedirect />
  const active = override || section
  if (!accountSections.some(item => item.id === active)) return <main className={s.page}><h1>Account section not found</h1><Link to="/account/profile">Back to your account</Link></main>
  return <AccountExperience key={account.id} {...{ account, onUpdate, onLogout }} section={active as AccountSection} />
}
function AccountExperience({ account, onUpdate, onLogout, section }: { account: Account; onUpdate: (value: Account) => void; onLogout: () => void; section: AccountSection }) {
  const changes = useUnsavedChanges()
  const location = useLocation(), navigate = useNavigate()
  const { setDirty } = changes
  const expired = useCallback(() => {
    identity.clear(); setDirty(false)
    startTransition(() => { onLogout(); navigate(`/login?session=expired&next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true }) })
  }, [setDirty, onLogout, navigate, location.pathname, location.search])
  return <AccountSessionContext.Provider value={expired}><AccountLayout {...{ account, section }}><div key={section}>
    {section === 'profile' && <AccountProfile {...{ account, onUpdate }} setDirty={changes.setDirty} guard={changes.request} revision={changes.revision} />}
    {section === 'security' && <AccountSecurity key={changes.revision} onLogout={onLogout} setDirty={changes.setDirty} />}
    {section === 'subscription' && <AccountSubscription account={account} />}
    {section === 'billing' && <section className={s.card}><div className={s.unavailable}><ReceiptText size={28} aria-hidden="true" /><div><h3>Billing history unavailable</h3><p>The billing API currently provides subscription status and sandbox checkout. It does not expose transactions, payment history, invoice details or invoice downloads.</p><p>No payment records are inferred from your subscription status.</p><Link className={s.link} to="/account/subscription">View subscription status</Link></div></div></section>}
    {section === 'preferences' && <AccountPreferences key={changes.revision} accountId={account.id} setDirty={changes.setDirty} />}
    {section === 'notifications' && <section className={s.card}><div className={s.unavailable}><Bell size={28} aria-hidden="true" /><div><h3>Account messages</h3><p>Email verification and password recovery messages are sent when you request them. These security messages are necessary for those flows.</p><p>Optional email, new-release and account notification preferences cannot currently be configured: the backend does not provide preference or notification-subscription APIs.</p><p>Your contact email is <strong>{account.email}</strong>.</p><Link className={s.link} to="/account/profile">Manage email verification</Link></div></div></section>}
    {section === 'privacy' && <PrivacySection account={account} onLogout={onLogout} setDirty={changes.setDirty} />}
  </div>{changes.dialog}</AccountLayout></AccountSessionContext.Provider>
}
function PrivacySection({ account, onLogout, setDirty }: { account: Account; onLogout: () => void; setDirty: (value: boolean) => void }) {
  const [confirm, setConfirm] = useState(false), [success, setSuccess] = useState(''), [error, setError] = useState('')
  return <><section className={s.card}><h3>Your viewing data</h3><p>Review viewing activity, remove individual films or clear all history for a selected profile. Clearing history also removes saved resume positions; your watchlist stays intact.</p><div className={s.actions}><Link to="/watch-history">Manage watch history</Link><Link to="/my-list">Manage watchlist</Link></div></section><section className={s.card}><h3>Browser preferences</h3><p>Remove the playback defaults stored for this account in this browser. This does not remove server data or affect another device.</p><Button variant="secondary" onClick={() => { setError(''); setSuccess(''); setConfirm(true) }}>Clear browser preferences</Button>{success && <p className={s.success} role="status">{success}</p>}{error && <p className={s.error} role="alert">{error}</p>}</section><section className={s.card}><h3>Data transparency</h3><p>Automated account data export and retention controls are not implemented. The privacy notice explains what is stored and what can remain after account deletion.</p><Link className={s.link} to="/privacy">Read the privacy notice</Link></section><div className={`${s.card} ${s.danger}`}>{account.role === 'VIEWER' ? <DeleteAccount onDeleted={() => { try { clearPreferences(account.id) } catch { /* Server deletion must not depend on browser storage. */ } onLogout() }} onDirtyChange={setDirty} /> : <><h3>Account deletion</h3><p>Admin account deletion is managed by the deployment operator.</p></>}</div><ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Clear browser preferences?" description="Playback defaults for this account will return to their original values in this browser." confirmLabel="Clear preferences" onConfirm={() => { try { clearPreferences(account.id); setSuccess('Browser preferences cleared.'); setConfirm(false) } catch { setError('Your browser could not clear storage. Check permissions and try again.'); setConfirm(false) } }} /></>
}
