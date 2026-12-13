import { Link } from 'react-router-dom'
import { LockKeyhole, ShieldCheck } from 'lucide-react'
import { identity } from '../../services/identity'
import s from './Checkout.module.css'

export function BillingSandbox() {
  return <p className={s.sandbox} role="note"><ShieldCheck size={20} aria-hidden="true" /><span><strong>Sandbox only.</strong> No real charges. Use Stripe test cards only.</span></p>
}
export function BillingSecurity() {
  return <p className={s.secure}><LockKeyhole size={16} aria-hidden="true" /><span>Payment details stay on Stripe. We do not collect raw card numbers.</span></p>
}
export function BillingLogin({ next, onSessionExpired }: { next: string; onSessionExpired?: () => void }) {
  return <p className={s.notice}><Link to={`/login?session=expired&next=${encodeURIComponent(next)}`} onClick={() => { identity.clear(); onSessionExpired?.() }}>Sign in again</Link> to verify this account’s billing information.</p>
}
