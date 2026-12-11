import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { identity, type Account } from '../../services/identity'
import { hostedCheckout, type BillingPlan, type BillingSubscription } from '../../services/billing'
import styles from '../../App.module.css'

function SandboxBanner() {
  return <p className={styles.banner} role="note"><strong>SANDBOX ONLY</strong> — No real charges. Use Stripe test cards only.</p>
}

export function Pricing({ account }: { account: Account | null }) {
  const [plan, setPlan] = useState<BillingPlan | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    identity.billingPlans().then(value => { if (active) setPlan(value) }).catch(() => { if (active) setError('Pricing is temporarily unavailable. Please try again.') })
    return () => { active = false }
  }, [])
  async function checkout() {
    setBusy(true); setError('')
    try {
      const result = await identity.billingCheckout()
      if (!result.sandbox) throw new Error('Sandbox required')
      window.location.assign(hostedCheckout(result.url))
    } catch { setError('Could not start sandbox checkout. Check your subscription and try again.'); setBusy(false) }
  }
  return <main className={styles.page}><div className={styles.intro}><span className={styles.tag}>MEMBERSHIP</span><h1>Plans</h1><p>Explore the portfolio with a test subscription.</p></div>
    <section className={styles.card}><SandboxBanner /><h2>Free</h2><p>Browse the catalog and watch available trailers after signing in and verifying your email. Full films require Premium.</p>
      <h2>Premium sandbox</h2>{plan ? <p>{plan.plan}</p> : <p>Loading plan…</p>}
      <p>Monthly test subscription. Cancel at the end of the paid test period. Premium playback is coming in the next phase.</p>
      {!account ? <Link to="/login">Sign in to try sandbox checkout</Link> : <>
        {!account.emailVerified && <p>Verify your email before starting checkout.</p>}
        <button className={styles.primary} disabled={busy || !plan?.available || !account.emailVerified} onClick={() => void checkout()}>Checkout in Stripe test mode</button>
        <p><Link to="/subscription">Manage subscription</Link></p></>}
      {plan && !plan.available && <p>Sandbox checkout is not configured yet.</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </section></main>
}

export function SubscriptionPage() {
  const [subscription, setSubscription] = useState<BillingSubscription | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const location = useLocation()
  useEffect(() => {
    let active = true
    identity.billingSubscription().then(value => { if (active) setSubscription(value) }).catch(() => { if (active) setError('Could not load your subscription. Please try again.') })
    return () => { active = false }
  }, [])
  async function update(cancel = false) {
    setBusy(true); setError('')
    try { if (cancel) await identity.billingCancel(); setSubscription(await identity.billingSubscription()) }
    catch { setError('Could not update your subscription. Please try again.') }
    finally { setBusy(false) }
  }
  return <main className={styles.page}><div className={styles.intro}><span className={styles.tag}>MEMBERSHIP</span><h1>Your subscription</h1><p>Manage your test membership.</p></div>
    <section className={styles.card}><SandboxBanner />
      {new URLSearchParams(location.search).get('checkout') === 'returned' && <p>Checkout returned. Activation waits for verified provider confirmation. Refresh to check.</p>}
      {subscription ? <><h2>{subscription.premium ? 'Premium active' : subscription.status === 'free' ? 'Free' : 'Premium inactive'}</h2>
        <p>Status: {subscription.status}</p>{subscription.periodEnd && <p>Current period ends: {new Date(subscription.periodEnd).toLocaleString()}</p>}
        {subscription.cancellationPending && <p role="status">Cancellation pending — waiting for provider confirmation.</p>}
        {subscription.cancelAtPeriodEnd && <p>Cancellation scheduled. Access continues until the current period ends.</p>}
        {!['free', 'canceled', 'incomplete_expired'].includes(subscription.status) && <button disabled={busy || subscription.cancellationPending || subscription.cancelAtPeriodEnd} onClick={() => void update(true)}>Cancel at period end</button>}
      </> : <p>Loading subscription…</p>}
      <p><button disabled={busy} onClick={() => void update()}>Refresh subscription</button></p><Link to="/pricing">View plans</Link>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section></main>
}
