import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Check, Clapperboard, LockKeyhole, MonitorPlay, ShieldCheck } from 'lucide-react'
import { Accordion, Badge, Button, ErrorState, Skeleton } from '../../ui'
import { ApiError, identity, type Account } from '../../services/identity'
import { type BillingPlan, type BillingSubscription, type SubscriptionPlan } from '../../services/billing'
import s from './PricingPage.module.css'

import { checkoutEligible as eligible, checkoutPath, validCatalog as validPlans, planPrice as price } from './billingModel'

const login = '/login?next=%2Fpricing'
const comparisonRows: { label: string; value: (plan: SubscriptionPlan) => string }[] = [
  { label: 'Price', value: plan => `${price(plan)}${plan.interval ? ` / ${plan.interval}` : ''}` },
  { label: 'Video quality', value: plan => plan.quality },
  { label: 'Simultaneous sessions', value: plan => String(plan.simultaneousStreams) },
  { label: 'Full-film playback', value: plan => plan.fullFilmPlayback ? 'Included when media is available' : 'Not included' },
  { label: 'Included features', value: plan => plan.features.join(' · ') },
]

export function Pricing({ account, onSessionExpired }: { account: Account | null; onSessionExpired?: () => void }) {
  return <PricingExperience key={`${account?.id ?? 'guest'}:${account?.emailVerified}`} account={account} onSessionExpired={onSessionExpired} />
}
function PricingExperience({ account, onSessionExpired }: { account: Account | null; onSessionExpired?: () => void }) {
  const [catalog, setCatalog] = useState<BillingPlan | null>(null)
  const [subscription, setSubscription] = useState<BillingSubscription | null>(null)
  const [planError, setPlanError] = useState(''), [subscriptionError, setSubscriptionError] = useState('')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true), [expired, setExpired] = useState(false)
  const alive = useRef(false), pending = useRef(false)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  useEffect(() => {
    alive.current = true
    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      setLoading(true); setPlanError(''); setSubscriptionError(''); setError('')
      const results = await Promise.allSettled([identity.billingPlans(), account ? identity.billingSubscription() : Promise.resolve(null)])
      if (!active) return
      const [plans, current] = results
      if (plans.status === 'fulfilled' && validPlans(plans.value)) setCatalog(plans.value)
      else { setCatalog(null); setPlanError('Pricing is temporarily unavailable. Please try again.') }
      if (current.status === 'fulfilled') setSubscription(current.value)
      else { setSubscription(null); setSubscriptionError('Could not verify your current subscription. Checkout is paused until verification succeeds.'); if (current.reason instanceof ApiError && current.reason.status === 401) setExpired(true) }
      setLoading(false)
    })
    return () => { active = false; alive.current = false }
  }, [account, revision])

  async function checkout(plan: SubscriptionPlan) {
    if (pending.current || !account?.emailVerified || !catalog?.available || !subscription || !eligible(subscription) || expired) return
    pending.current = true; setBusy(true); setError('')
    try {
      const [current, latest] = await Promise.all([identity.billingSubscription(), identity.billingPlans()])
      if (!alive.current) return
      setSubscription(current)
      if (!eligible(current)) { setError('Your subscription has changed. Manage your existing subscription below.'); return }
      const selected = latest.plans?.find(item => item.id === plan.id)
      if (!validPlans(latest) || !latest.available || !selected || selected.amountMinor !== plan.amountMinor || selected.currency !== plan.currency || selected.interval !== plan.interval) {
        setError('Plan availability or pricing changed. Refresh plans before continuing.'); setCatalog(null); setPlanError('Refresh to review the latest plan details.'); return
      }
      navigate(checkoutPath)
    } catch (failure) {
      if (!alive.current) return
      if (failure instanceof ApiError && failure.status === 401) { setExpired(true); setError('Your session expired. Sign in again to continue.') }
      else if (failure instanceof ApiError && failure.status === 409) { setSubscription(null); setSubscriptionError('Your subscription changed. Check your current subscription before trying again.'); setError('Checkout was not started. An existing subscription may already be present.') }
      else setError('Could not start sandbox checkout. No activation is assumed. Please retry or check your subscription.')
    } finally { pending.current = false; if (alive.current) setBusy(false) }
  }
  const plans = catalog?.plans ?? []
  const paid = subscription && !eligible(subscription)
  const freeCurrent = subscription && eligible(subscription)
  const retry = () => setRevision(value => value + 1)
  return <main className={s.page}>
    <header className={s.hero}><span className={s.eyebrow}>MEMBERSHIP, WITHOUT THE GUESSWORK</span><h1>Make room for<br /><span>great cinema.</span></h1><p>Find your next story. Choose the access that fits your viewing.</p><div className={s.trust}><span><ShieldCheck size={16} aria-hidden="true" /> Transparent pricing</span><span><LockKeyhole size={16} aria-hidden="true" /> Stripe-hosted checkout</span></div></header>
    <div className={s.notice} role="note"><ShieldCheck aria-hidden="true" size={20} /><p><strong>SANDBOX ONLY</strong><span>{catalog?.notice.replace(/^SANDBOX ONLY\s*-?\s*/, '') || 'No real charges. Use Stripe test cards only.'}</span></p><Badge tone="warning">Test membership</Badge></div>
    {params.get('checkout') === 'canceled' && <p className={s.message} role="status">You returned without completing checkout. No subscription activation is assumed.</p>}
    {account && <section className={s.current} aria-label="Your subscription"><div><span className={s.eyebrow}>YOUR MEMBERSHIP</span><p>{loading ? 'Checking your subscription…' : subscription ? <><strong>{subscription.premium ? 'Premium' : freeCurrent ? 'Free' : 'Premium subscription'}</strong> · {subscription.status}</> : 'Subscription not verified'}</p>{subscription?.periodEnd && <small>{subscription.cancelAtPeriodEnd ? 'Access ends' : 'Current period ends'}: {new Date(subscription.periodEnd).toLocaleDateString()}</small>}{subscription?.cancellationPending && <p role="status">Cancellation requested. Waiting for provider confirmation.</p>}{subscription?.cancelAtPeriodEnd && <p>Cancellation scheduled. Access continues until the current period ends.</p>}</div><Link to="/account/subscription">Manage subscription <ArrowRight size={16} aria-hidden="true" /></Link></section>}
    {subscriptionError && <div className={s.message} role="alert"><p>{subscriptionError}</p><Button variant="secondary" disabled={busy || loading} onClick={retry}>Retry subscription check</Button></div>}
    {expired && <p className={s.message}><Link to="/login?session=expired&next=%2Fpricing" onClick={() => { identity.clear(); onSessionExpired?.() }}>Sign in again</Link> to verify your subscription.</p>}
    {account && !account.emailVerified && <p className={s.message}>Verify your email before starting checkout. <Link to="/account/profile">Manage verification</Link></p>}
    {error && <p className={s.error} role="alert">{error}</p>}
    {loading && !catalog ? <div className={s.plans} aria-label="Loading plans">{[0, 1].map(key => <div className={s.plan} key={key}><Skeleton height={32} /><Skeleton height={80} /><Skeleton height={160} /></div>)}</div> : planError ? <ErrorState title="Plans unavailable" description={planError} onRetry={retry} /> : <>
      <section aria-labelledby="plans-title"><div className={s.sectionHeading}><div><span className={s.eyebrow}>A CLEAR CHOICE</span><h2 id="plans-title">Your seat. Your plan.</h2></div><p>Monthly Premium is currently the only paid tier.<br />Yearly billing is not available.</p></div>
        <div className={s.plans}>{plans.map(plan => {
          const isPaid = plan.id === 'premium', current = isPaid ? subscription?.premium : freeCurrent
          return <article key={plan.id} className={`${s.plan} ${isPaid ? s.premium : ''}`} aria-labelledby={`plan-${plan.id}`}><div className={s.planTop}><span className={s.eyebrow}>{isPaid ? 'THE FULL EXPERIENCE' : 'START EXPLORING'}</span>{current && <Badge tone="success">Current plan</Badge>}</div><h3 id={`plan-${plan.id}`}>{plan.name}</h3><p className={s.planDescription}>{isPaid ? 'Go beyond the trailer.' : 'Discover your next watch.'}</p><div className={s.price}><strong>{price(plan)}</strong><span>{plan.interval ? `/ ${plan.interval}` : ' / no recurring charge'}</span></div><p className={s.currency}>{plan.currency.toUpperCase()}{plan.interval ? ' · recurring sandbox subscription' : ' · no subscription required'}</p><dl className={s.facts}><div><dt>Video quality</dt><dd>{plan.quality}</dd></div><div><dt>Simultaneous playback</dt><dd>{plan.simultaneousStreams} sessions per account</dd></div></dl><ul className={s.features}>{plan.features.map(feature => <li key={feature}><Check size={18} aria-hidden="true" />{feature}</li>)}</ul><div className={s.planAction}>{isPaid ? !account ? <Link className={s.primaryLink} to={login}>Select {plan.name}<ArrowRight size={18} aria-hidden="true" /></Link> : paid ? <Link className={s.secondaryLink} to="/account/subscription">Manage {plan.name}<ArrowRight size={18} aria-hidden="true" /></Link> : <Button size="lg" loading={busy} disabled={loading || !catalog?.available || !account.emailVerified || !subscription || expired} onClick={() => void checkout(plan)}>Checkout in Stripe test mode<ArrowRight size={18} aria-hidden="true" /></Button> : <Link className={s.secondaryLink} to={paid ? '/account/subscription' : '/browse'}>{paid ? 'Return to Free' : 'Explore the catalog'}<ArrowRight size={18} aria-hidden="true" /></Link>}</div><p className={s.cardFoot}>{isPaid ? 'Access activates after verified provider confirmation.' : 'Playback requires sign-in and a verified email.'}</p></article>
        })}</div>{catalog && !catalog.available && <p className={s.message} role="status">Sandbox checkout is not configured. Plans are shown for reference; checkout is unavailable.</p>}
      </section>
      <section className={s.section} aria-labelledby="comparison-title"><div className={s.sectionHeading}><div><span className={s.eyebrow}>THE DETAILS, UP FRONT</span><h2 id="comparison-title">Compare your access.</h2></div></div><div className={s.tableScroll} tabIndex={0} role="region" aria-label="Plan comparison"><table className={s.table}><caption>Included access by plan. Source quality and media availability vary by title.</caption><thead><tr><th scope="col">What is included</th>{plans.map(plan => <th key={plan.id} scope="col">{plan.name}</th>)}</tr></thead><tbody>{comparisonRows.map(({ label, value }) => <tr key={label}><th scope="row">{label}</th>{plans.map(plan => <td key={plan.id}>{value(plan)}</td>)}</tr>)}</tbody></table></div></section>
    </>}
    <section className={`${s.section} ${s.benefits}`} aria-label="Membership benefits"><div><Clapperboard aria-hidden="true" /><h2>A film-first experience.</h2><p>Explore the catalog, save your discoveries and settle into the player. Your membership changes access, while available media determines what can play.</p></div><div><MonitorPlay aria-hidden="true" /><h3>Know what you can watch</h3><p>Free includes available trailers. Premium unlocks full-film playback for titles with playable media.</p></div><div><ShieldCheck aria-hidden="true" /><h3>Stay in control</h3><p>Manage your subscription from your account. Request cancellation at period end and follow its confirmation status.</p></div></section>
    <section className={`${s.section} ${s.faq}`} aria-labelledby="faq-title"><div><span className={s.eyebrow}>BEFORE THE OPENING SCENE</span><h2 id="faq-title">A few good answers.</h2><p>Need more guidance? <Link to="/help">Visit the help center</Link>.</p></div><Accordion items={[
      { id: 'sandbox', title: 'Will I be charged real money?', content: 'No. This platform currently offers Stripe sandbox subscriptions only. Use Stripe test cards, never real payment credentials.' },
      { id: 'access', title: 'When does Premium become active?', content: 'After checkout, access waits for verified provider confirmation. Returning from Stripe alone does not activate Premium. Check or refresh your status in your account.' },
      { id: 'quality', title: 'What video quality and device access do I get?', content: 'The plan details above show the current account playback limit. A session is a simultaneous stream, not a registered device. Quality, audio and subtitles depend on the available media; no fixed resolution is guaranteed.' },
      { id: 'cancel', title: 'Can I upgrade or return to Free?', content: <>Eligible Free accounts with verified email can select Premium through sandbox checkout. To return to Free, <Link to="/account/subscription">manage your subscription</Link> and confirm cancellation at period end. Existing access continues through that period after provider confirmation. Other paid tiers and yearly billing are not supported.</> },
      { id: 'currency', title: 'Why might checkout show another currency?', content: 'The catalog shows the configured base currency. Stripe may offer a localized currency during checkout. Review the final amount and billing interval on the hosted checkout page before confirming.' },
    ]} /></section>
    <section className={s.terms} aria-labelledby="terms-title"><LockKeyhole size={24} aria-hidden="true" /><div><h2 id="terms-title">Secure checkout. Clear terms.</h2><p>Payment details are entered on Stripe’s hosted checkout page. This application does not collect card numbers. Premium renews each billing period until canceled; cancellation takes effect at period end after confirmation. This is a sandbox demonstration, with no real charges.</p><p>Review <Link to="/terms">Terms of service</Link> and <Link to="/privacy">Privacy policy</Link> before continuing. Your final checkout shows the amount and recurring interval.</p></div></section>
  </main>
}
