import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CreditCard } from 'lucide-react'
import { Badge, Button, ConfirmDialog, ErrorState, Skeleton } from '../../ui'
import { ApiError, identity, type Account } from '../../services/identity'
import { type BillingSubscription } from '../../services/billing'
import { accountError, useAccountAction } from './accountFeedback'
import s from './Account.module.css'
import { useAccountSession } from './accountSession'
import { checkoutPath } from '../billing/billingModel'

export function AccountSubscription({ account }: { account: Account }) {
  const [data, setData] = useState<BillingSubscription | null>(null)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const mounted = useRef(true), reading = useRef(false)
  const action = useAccountAction()
  const expired = useAccountSession()
  const load = useCallback(async () => {
    if (reading.current) return
    reading.current = true; setLoading(true); setLoadError('')
    try { const result = await identity.billingSubscription(); if (mounted.current) setData(result) }
    catch (failure) { if (mounted.current) { if (failure instanceof ApiError && failure.status === 401 && expired) expired(); else setLoadError(accountError(failure)) } }
    finally { reading.current = false; if (mounted.current) setLoading(false) }
  }, [expired])
  useEffect(() => {
    mounted.current = true
    void Promise.resolve().then(() => { if (mounted.current) void load() })
    return () => { mounted.current = false }
  }, [load])
  async function cancel() {
    await action.run(async () => {
      await identity.billingCancel()
      if (!mounted.current) return
      // Do not claim provider confirmation just because the local command returned.
      setData(previous => previous ? { ...previous, cancellationPending: true } : previous)
      setConfirm(false)
      try { const result = await identity.billingSubscription(); if (mounted.current) setData(result) }
      catch (failure) { if (!mounted.current) return; if (failure instanceof ApiError && failure.status === 401 && expired) expired(); else action.setSuccess('Cancellation requested. Refresh to check provider confirmation.'); return }
      action.setSuccess('Cancellation requested. Your status below reflects the latest provider confirmation.')
    })
    if (mounted.current) setConfirm(false)
  }
  async function checkout() {
    await action.run(async () => {
      const plan = await identity.billingPlans()
      if (!mounted.current) return
      if (!plan.available || !plan.sandbox) throw new ApiError(409, 'Sandbox checkout is not configured. Please contact the operator.')
      navigate(checkoutPath)
    })
  }
  const cancellable = data && !['free', 'canceled', 'incomplete_expired'].includes(data.status)
  return <><p className={s.note} role="note">SANDBOX ONLY — No real charges. Stripe test cards only.</p>{loading && !data ? <div className={s.card} aria-label="Loading subscription" role="status"><Skeleton height={32} /><Skeleton height={120} /></div> : !data ? <ErrorState title="Subscription unavailable" description={loadError} onRetry={() => void load()} /> : <section className={s.card}>
    <div className={s.summary}><CreditCard size={32} aria-hidden="true" /><div><h3>{data.premium ? 'Premium' : 'Free'}</h3><p>{data.premium ? 'Full-film playback with your sandbox membership.' : 'Discover the catalog and available trailers.'}</p></div><Badge tone={data.premium ? 'success' : 'neutral'}>{data.status}</Badge></div>
    {params.get('checkout') === 'returned' && !data.premium && <p className={s.note}>Checkout returned. Activation waits for verified provider confirmation. Refresh to check.</p>}
    <dl className={s.stats}><div><dt>Subscription status</dt><dd>{data.status}</dd></div><div><dt>{data.cancelAtPeriodEnd ? 'Access ends' : 'Current period ends'}</dt><dd>{data.periodEnd ? new Date(data.periodEnd).toLocaleString() : 'No active billing period'}</dd></div></dl>
    {data.cancellationPending && <p className={s.note} role="status">Cancellation pending — waiting for provider confirmation.</p>}
    {data.cancelAtPeriodEnd && <p className={s.note}>Cancellation scheduled. Access continues until the current period ends, then returns to Free.</p>}
    {!account.emailVerified && <p className={s.note}>Verify your email before starting checkout. <Link to="/account/profile">Manage verification</Link></p>}
    <div className={s.actions}>{data.status === 'free' || data.status === 'canceled' || data.status === 'incomplete_expired' ? <Button loading={action.busy} disabled={!account.emailVerified} onClick={() => void checkout()}>Upgrade to Premium</Button> : null}{cancellable && <Button variant="secondary" disabled={loading || action.busy || data.cancellationPending || data.cancelAtPeriodEnd} onClick={() => setConfirm(true)}>Cancel subscription</Button>}<Button variant="ghost" loading={loading} disabled={action.busy} onClick={() => void load()}>Refresh subscription</Button><Link to="/pricing">Compare plans</Link></div>
    <p className={s.hint}>Premium is the only paid test tier. Returning to Free happens through cancellation at period end; other plan changes are not available.</p>{loadError && <p className={s.error} role="alert">{loadError}</p>}
  </section>}{action.error && <p className={s.error} role="alert">{action.error}</p>}{action.success && <p className={s.success} role="status">{action.success}</p>}
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Cancel your subscription?" description="Request cancellation at the end of the current period. Access continues until then. Provider confirmation can take time." confirmLabel="Cancel at period end" loading={action.busy} onConfirm={() => void cancel()} />
  </>
}
