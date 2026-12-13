import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Clock3, CircleX, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button, ErrorState, Skeleton } from '../../ui'
import { ApiError, identity, type Account } from '../../services/identity'
import type { PaymentReceipt } from '../../services/billing'
import { LoginRedirect } from '../auth/AuthRedirect'
import { BillingLogin, BillingSandbox, BillingSecurity } from './BillingShared'
import { awaitingActivation, checkoutPath, formatMoney, validReceipt } from './billingModel'
import { useBillingEntry } from './useBillingEntry'
import s from './Checkout.module.css'

const AUTO_CHECKS = 6
const CHECK_INTERVAL = 5000
export function PaymentResultPage({ account, onSessionExpired }: { account: Account | null; onSessionExpired?: () => void }) {
  const { result } = useParams(), location = useLocation()
  // Also supports direct component use outside a parameterized route in isolated tests.
  const cancelled = result === 'cancelled' || location.pathname === '/payment/cancelled'
  if (!account) return <LoginRedirect />
  return <VerifiedPayment key={account.id} cancelled={cancelled} onSessionExpired={onSessionExpired} next={location.pathname} />
}
function VerifiedPayment({ cancelled, onSessionExpired, next }: { cancelled: boolean; onSessionExpired?: () => void; next: string }) {
  const root = useBillingEntry()
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null), [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false), [error, setError] = useState(''), [expired, setExpired] = useState(false)
  const [revision, setRevision] = useState(0), [checks, setChecks] = useState(0), [checkedAt, setCheckedAt] = useState<string | null>(null)
  useEffect(() => {
    let active = true, timer: ReturnType<typeof setTimeout> | undefined, attempts = 0
    async function check() {
      if (!active) return
      setChecking(true); setError('')
      try {
        const latest = await identity.billingPaymentStatus()
        if (!active) return
        if (!validReceipt(latest)) throw new Error('Unverified receipt')
        attempts += 1; setChecks(attempts); setReceipt(latest); setCheckedAt(new Date().toLocaleTimeString())
        const activationPending = awaitingActivation(latest)
        if ((latest.status === 'pending' && !cancelled || activationPending) && attempts < AUTO_CHECKS) timer = setTimeout(() => void check(), CHECK_INTERVAL)
      } catch (failure) {
        if (!active) return
        if (failure instanceof ApiError && failure.status === 401) setExpired(true)
        setError('The payment status could not be verified. This does not mean your payment failed. Check again before attempting another payment.')
      } finally { if (active) { setLoading(false); setChecking(false) } }
    }
    void Promise.resolve().then(check)
    return () => { active = false; if (timer) clearTimeout(timer) }
  }, [revision, cancelled])
  const active = receipt?.subscription.premium === true
  const paid = receipt?.status === 'succeeded'
  const activating = receipt ? awaitingActivation(receipt) : false
  const leftCheckout = cancelled && (receipt?.status === 'pending' || receipt?.status === 'none')
  const title = paid ? activating ? 'Activating your membership' : 'Payment successful' : receipt?.status === 'expired' ? 'Checkout expired' : leftCheckout ? 'You left checkout' : receipt?.status === 'none' ? 'No checkout to verify' : 'Payment pending'
  const description = paid ? activating ? 'Stripe confirms your payment. Premium access is still waiting for verified subscription confirmation.' : 'Your latest checkout payment has been confirmed by Stripe.' : receipt?.status === 'expired' ? 'Stripe confirms this checkout session expired without completion. Review your account before trying again.' : leftCheckout ? 'You returned from hosted checkout. The provider session may still be open; leaving this page does not cancel a subscription.' : receipt?.status === 'none' ? 'No checkout session was found for this account. We have not inferred a payment or created a receipt.' : 'The provider has not confirmed a completed payment. You can check again without starting a new payment.'
  const ongoing = receipt?.status === 'pending' || activating
  return <main ref={root} tabIndex={-1} className={`${s.page} ${s.resultPage}`}><Link className={s.back} to="/account/subscription">Your subscription <ArrowRight size={16} aria-hidden="true" /></Link><BillingSandbox />
    {expired && <BillingLogin next={next} onSessionExpired={onSessionExpired} />}
    {loading ? <section className={s.result} aria-label="Verifying payment"><Skeleton width={64} height={64} /><h1>Verifying your payment…</h1><Skeleton height={160} /></section> : !receipt ? <ErrorState title="Payment verification unavailable" description={error} onRetry={expired ? undefined : () => setRevision(value => value + 1)} /> : <>
      <header className={s.result} aria-live="polite"><span className={s.resultIcon} data-state={active && paid ? 'success' : receipt.status === 'expired' ? 'error' : 'pending'}>{paid && !activating ? <CheckCircle2 size={40} aria-hidden="true" /> : receipt.status === 'expired' ? <CircleX size={40} aria-hidden="true" /> : <Clock3 size={40} aria-hidden="true" />}</span><span className={s.eyebrow}>{paid ? 'PAYMENT VERIFIED BY THE PROVIDER' : 'SERVER-VERIFIED CHECKOUT STATUS'}</span><h1>{title}</h1><p>{description}</p></header>
      <section className={`${s.panel} ${s.receipt}`} aria-labelledby="receipt-heading"><div className={s.receiptHeading}><ShieldCheck size={24} aria-hidden="true" /><h2 id="receipt-heading">{receipt.reference ? 'Your checkout receipt' : 'Account billing status'}</h2></div><dl className={s.rows}>
        <div><dt>Checkout reference</dt><dd className={s.reference}>{receipt.reference ?? 'Not available'}</dd></div><div><dt>Subscription</dt><dd>{receipt.plan?.name ?? 'No purchased plan confirmed'}</dd></div><div><dt>Billing period</dt><dd>{receipt.plan?.interval ? `Every ${receipt.plan.interval}` : 'Not available'}</dd></div><div><dt>Payment status</dt><dd>{receipt.paymentStatus?.replaceAll('_', ' ') ?? 'Not confirmed'}</dd></div><div><dt>Membership status</dt><dd>{receipt.subscription.status}</dd></div><div><dt>{receipt.subscription.cancelAtPeriodEnd ? 'Access ends' : 'Current subscription period ends'}</dt><dd>{receipt.subscription.periodEnd ? new Date(receipt.subscription.periodEnd).toLocaleString() : 'Not confirmed yet'}</dd></div>
      </dl>{receipt.reference && <><dl className={s.rows}><div><dt>Subtotal</dt><dd>{formatMoney(receipt.subtotalMinor, receipt.currency)}</dd></div><div><dt>Discount</dt><dd>{formatMoney(receipt.discountMinor, receipt.currency)}</dd></div><div><dt>Tax</dt><dd>{formatMoney(receipt.taxMinor, receipt.currency)}</dd></div><div className={s.total}><dt>{paid ? 'Verified payment amount' : 'Provider checkout total'}</dt><dd><strong>{formatMoney(receipt.totalMinor, receipt.currency)}</strong>{receipt.currency && <span> {receipt.currency.toUpperCase()}</span>}</dd></div></dl><p className={s.muted}>These amounts come from the provider’s latest checkout response. This reference identifies a Checkout Session; it is not an invoice or a complete payment/refund history.</p></>}
        {receipt.subscription.cancelAtPeriodEnd && <p className={s.notice}>Cancellation is scheduled. Premium continues until the confirmed period ends.</p>}{paid && !active && !activating && <p className={s.warning}>The checkout payment was confirmed, but your membership is currently inactive. Manage your subscription to review its current state.</p>}
        <div className={s.resultActions}>{paid && active ? <Link className={s.primaryLink} to="/browse">Start watching <ArrowRight size={18} aria-hidden="true" /></Link> : receipt.status === 'none' || receipt.status === 'expired' || leftCheckout ? <Link className={s.primaryLink} to={checkoutPath}>Review checkout <ArrowRight size={18} aria-hidden="true" /></Link> : null}<Link className={s.secondaryLink} to="/account/subscription">View account</Link></div>
      </section>
      {error && <p className={s.error} role="alert">{error} The receipt above is the last verified snapshot.</p>}
      <div className={s.checks}><Button variant="secondary" loading={checking} disabled={expired} onClick={() => setRevision(value => value + 1)}><RefreshCw size={16} aria-hidden="true" />Check status again</Button><p>{checkedAt && `Last checked ${checkedAt}. `}{ongoing && (!cancelled || activating) && !error && checks < AUTO_CHECKS ? 'Checking automatically for a short time.' : 'Use the status button to request a fresh check.'}</p></div>
      <p className={s.resultHelp}>Card declines and payment-method retries are handled securely in Stripe checkout. A failed network check here is not a declined payment. Status always comes from the server, regardless of the return URL.</p>
    </>}
    <BillingSecurity />
  </main>
}
