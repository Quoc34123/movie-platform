import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Check, CreditCard, LockKeyhole } from 'lucide-react'
import { Button, Checkbox, ErrorState, Skeleton } from '../../ui'
import { ApiError, identity, type Account } from '../../services/identity'
import { hostedCheckout, type BillingPlan, type BillingSubscription } from '../../services/billing'
import { LoginRedirect } from '../auth/AuthRedirect'
import { BillingLogin, BillingSandbox, BillingSecurity } from './BillingShared'
import { checkoutEligible, checkoutPath, planPrice, samePlan, validCatalog } from './billingModel'
import { useBillingEntry } from './useBillingEntry'
import s from './Checkout.module.css'

export function CheckoutPage({ account, onSessionExpired }: { account: Account | null; onSessionExpired?: () => void }) {
  const [params] = useSearchParams()
  if (!account) return <LoginRedirect />
  return <CheckoutExperience key={`${account.id}:${account.emailVerified}:${params.get('plan')}`} account={account} selected={params.get('plan') ?? 'premium'} onSessionExpired={onSessionExpired} />
}
function CheckoutExperience({ account, selected, onSessionExpired }: { account: Account; selected: string; onSessionExpired?: () => void }) {
  const root = useBillingEntry()
  const [catalog, setCatalog] = useState<BillingPlan | null>(null), [subscription, setSubscription] = useState<BillingSubscription | null>(null)
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState(''), [error, setError] = useState('')
  const [revision, setRevision] = useState(0), [agreed, setAgreed] = useState(false), [busy, setBusy] = useState(false), [expired, setExpired] = useState(false)
  const mounted = useRef(false), pending = useRef(false)
  useEffect(() => {
    mounted.current = true; let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      setLoading(true); setLoadError('')
      try {
        const [plans, current] = await Promise.all([identity.billingPlans(), identity.billingSubscription()])
        if (!active) return
        if (!validCatalog(plans) || !current.sandbox) throw new Error('Sandbox catalog required')
        setCatalog(plans); setSubscription(current)
      } catch (failure) {
        if (!active) return
        if (failure instanceof ApiError && failure.status === 401) setExpired(true)
        setLoadError('Could not load the plan and verify your subscription. No payment has been initiated by this page.')
      } finally { if (active) setLoading(false) }
    })
    return () => { active = false; mounted.current = false }
  }, [revision])
  const plan = catalog?.plans?.find(item => item.id === selected && item.id === 'premium' && item.interval === 'month')
  const blocked = !!subscription && !checkoutEligible(subscription)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !plan || !agreed || loading || !account.emailVerified || !catalog?.available || !subscription || !checkoutEligible(subscription) || expired) return
    pending.current = true; setBusy(true); setError('')
    try {
      const [current, latest] = await Promise.all([identity.billingSubscription(), identity.billingPlans()])
      if (!mounted.current) return
      setSubscription(current)
      if (!checkoutEligible(current)) { setError('This account already has a subscription or an unresolved billing state. Manage it before starting another checkout.'); return }
      const next = latest.plans?.find(item => item.id === plan.id)
      if (!validCatalog(latest) || !latest.available || !next) { setError('Checkout is currently unavailable. Refresh the page to review availability.'); return }
      if (!samePlan(plan, next)) { setCatalog(latest); setAgreed(false); setError('Plan details changed. Review the updated order and agree to the terms again before continuing.'); return }
      const result = await identity.billingCheckout()
      if (!mounted.current) return
      if (!result.sandbox) throw new Error('Sandbox required')
      window.location.assign(hostedCheckout(result.url))
    } catch (failure) {
      if (!mounted.current) return
      if (failure instanceof ApiError && failure.status === 401) { setExpired(true); setError('Your session expired. Sign in again before continuing.') }
      else if (failure instanceof ApiError && failure.status === 409) { setSubscription(null); setLoadError('Your billing state changed. Check payment status or reload the subscription before retrying.'); setError('A checkout or subscription may already exist. No new payment is assumed.') }
      else if (failure instanceof ApiError && failure.status === 403) setError('Checkout requires an active account with verified email. Check your account before trying again.')
      else setError('The checkout request could not be confirmed. It may have reached the provider. Check payment status before retrying; an existing valid checkout is reused by the backend.')
    } finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  return <main ref={root} tabIndex={-1} className={s.page}><Link className={s.back} to="/pricing"><ArrowLeft size={16} aria-hidden="true" /> Back to plans</Link><header className={s.heading}><span className={s.eyebrow}>ONE STEP CLOSER TO YOUR NEXT STORY</span><h1>Review your membership.</h1><p>A clear summary before you continue to secure hosted checkout.</p></header><BillingSandbox />
    {expired && <BillingLogin next={checkoutPath} onSessionExpired={onSessionExpired} />}
    {loading ? <div className={s.grid} aria-label="Loading checkout"><Skeleton height={360} /><Skeleton height={360} /></div> : loadError ? <ErrorState title="Checkout unavailable" description={loadError} onRetry={() => setRevision(value => value + 1)} /> : !plan ? <ErrorState title="Plan unavailable" description="This checkout supports the configured monthly Premium sandbox plan only. Choose an available plan from pricing." /> : <form className={s.grid} onSubmit={event => void submit(event)}>
      <div className={s.details}><section className={s.panel} aria-labelledby="selected-plan"><span className={s.eyebrow}>YOUR SELECTED PLAN</span><div className={s.planHeading}><h2 id="selected-plan">{plan.name}</h2><span>Monthly sandbox</span></div><p className={s.lead}>The full-film experience, for your next great watch.</p><dl className={s.rows}><div><dt>Billing period</dt><dd>Every {plan.interval}</dd></div><div><dt>Video quality</dt><dd>{plan.quality}</dd></div><div><dt>Simultaneous playback</dt><dd>{plan.simultaneousStreams} sessions per account</dd></div></dl><ul className={s.features}>{plan.features.map(feature => <li key={feature}><Check size={16} aria-hidden="true" />{feature}</li>)}</ul></section>
      <section className={s.panel} aria-labelledby="billing-account"><span className={s.eyebrow}>ACCOUNT</span><h2 id="billing-account">Your membership belongs to you.</h2><p>{account.email}</p><p className={s.muted}>Checkout is associated with this signed-in account, not the email you may enter on Stripe.</p>{!account.emailVerified && <p className={s.warning}>Verify your email before starting checkout. <Link to="/account/profile">Manage verification</Link></p>}</section>
      <section className={s.panel} aria-labelledby="payment-methods"><CreditCard size={28} aria-hidden="true" /><h2 id="payment-methods">Payment methods</h2><p>Available payment options are displayed by Stripe for your checkout and location. Enter payment details only on the Stripe-hosted page.</p><p className={s.muted}>Promo codes are not enabled in the current billing integration.</p><BillingSecurity /></section></div>
      <aside className={`${s.panel} ${s.summary}`} aria-labelledby="order-summary"><span className={s.eyebrow}>ORDER SUMMARY</span><h2 id="order-summary">Your next chapter.</h2><p className={s.baseLabel}>{plan.name} · monthly base price</p><div className={s.amount}><strong>{planPrice(plan)}</strong><span>/ {plan.interval}</span></div><p className={s.muted}>{plan.currency.toUpperCase()} · recurring sandbox subscription</p><dl className={s.rows}><div><dt>Subtotal</dt><dd>{planPrice(plan)}</dd></div><div><dt>Discount</dt><dd>No app promo codes</dd></div><div><dt>Tax, if applicable</dt><dd>Confirmed by Stripe</dd></div><div className={s.total}><dt>Final total</dt><dd>Confirmed on Stripe</dd></div></dl><p className={s.muted}>This is the configured base price, not a final tax or localized-currency quote. Review the final total and recurring interval on Stripe before confirming.</p>
        {blocked ? <div className={s.notice}><p>This account already has a subscription or an unresolved billing state. Checkout is blocked to prevent duplicate subscriptions.</p><Link to="/account/subscription">Manage subscription</Link></div> : <><Checkbox label="I agree to the subscription terms and privacy policy." required checked={agreed} disabled={busy || expired} onChange={event => setAgreed(event.target.checked)} /><p className={s.legal}>Read the <Link to="/terms">Terms of service</Link> and <Link to="/privacy">Privacy policy</Link>. Premium renews monthly until cancellation at period end is confirmed. This checkbox confirms your review in this browser.</p><Button type="submit" size="lg" className={s.submit} loading={busy} disabled={!agreed || !account.emailVerified || !catalog?.available || !subscription || expired}><LockKeyhole size={18} aria-hidden="true" />Continue securely to Stripe<ArrowUpRight size={18} aria-hidden="true" /></Button></>}
        {!catalog?.available && <p className={s.warning}>Sandbox checkout is not configured.</p>}<p className={s.legal}>No payment is initiated until you use the secure checkout button. A network error does not prove that a request failed at the provider.</p><Link to="/payment/pending">Check payment status</Link><BillingSecurity />
      </aside>
    </form>}{error && <p className={s.error} role="alert">{error}</p>}{loadError && <p className={s.notice}><Link to="/payment/pending">Check payment status</Link> before starting another checkout.</p>}
  </main>
}
