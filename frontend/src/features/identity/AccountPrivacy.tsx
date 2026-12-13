import { startTransition, useLayoutEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError, identity } from '../../services/identity'
import styles from '../../App.module.css'
import supportStyles from '../support/Support.module.css'
import accountStyles from '../account/Account.module.css'
import { Button, Input } from '../../ui'

export function DeleteAccount({ onDeleted, onDirtyChange }: { onDeleted: () => void; onDirtyChange?: (value: boolean) => void }) {
  const [expanded, setExpanded] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signIn, setSignIn] = useState(false)
  const navigate = useNavigate()

  useLayoutEffect(() => { onDirtyChange?.(!!(password || confirmation)); return () => onDirtyChange?.(false) }, [password, confirmation, onDirtyChange])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setSignIn(false)
    try {
      await identity.deleteAccount(password, confirmation)
      // BrowserRouter transitions navigation. Clear the account at the same
      // priority so Settings cannot redirect to Login before the receipt route.
      onDirtyChange?.(false)
      startTransition(() => {
        onDeleted()
        navigate('/account-deleted', { replace: true, state: { accepted: true } })
      })
    } catch (failure) {
      if (failure instanceof ApiError) {
        if (failure.status === 400) setError('Check your current password and type DELETE exactly.')
        else if (failure.status === 401) { setError('Your session has ended. Sign in again before requesting deletion.'); setSignIn(true) }
        else if (failure.status === 429) setError('Too many attempts. Wait a minute before trying again.')
        else if (failure.status === 403) setError('Deletion was denied. Reload Settings to renew your security token. Admin deletion is operator managed.')
        else { setError('We could not confirm deletion. Try signing in to check whether your account still exists before submitting again.'); setSignIn(true) }
      } else { setError('We could not confirm deletion. Try signing in to check whether your account still exists before submitting again.'); setSignIn(true) }
    } finally { setPassword(''); setBusy(false) }
  }

  return <section className={accountStyles.form} aria-labelledby="delete-account-title">
    <h3 id="delete-account-title">Delete account</h3>
    <p>Permanently remove your account, every profile, My List and watch history. All devices lose access immediately. This cannot be undone.</p>
    <p>Closing open checkouts and canceling sandbox subscriptions happens afterward. Provider outages can delay this work. Minimal recovery records remain. Read our <Link to="/privacy">Privacy notice</Link>.</p>
    {!expanded ? <Button variant="danger" type="button" onClick={() => setExpanded(true)}>Delete my account…</Button> :
      <form className={accountStyles.form} onSubmit={event => void submit(event)}>
        <fieldset className={accountStyles.form} style={{ border: 0, padding: 0 }} disabled={busy}>
          <legend>Confirm permanent deletion</legend>
          <Input label="Current password" type="password" autoComplete="current-password" required maxLength={72} value={password} onChange={event => setPassword(event.target.value)} />
          <Input label="Type DELETE to confirm" autoComplete="off" spellCheck={false} required pattern="DELETE" maxLength={6} value={confirmation} onChange={event => setConfirmation(event.target.value)} />
          <div className={accountStyles.actions}><Button variant="danger" type="submit" disabled={confirmation !== 'DELETE' || !password}>{busy ? 'Deleting…' : 'Permanently delete account'}</Button>
            <Button type="button" onClick={() => { setExpanded(false); setPassword(''); setConfirmation(''); setError('') }}>Keep my account</Button></div>
        </fieldset>
        {error && <p className={accountStyles.error} role="alert">{error}</p>}
        {signIn && <Button type="button" onClick={() => { identity.clear(); onDeleted(); navigate('/login') }}>Return to sign in</Button>}
        {busy && <p role="status">Submitting your deletion request…</p>}
      </form>}
  </section>
}

export function AccountDeleted() {
  const location = useLocation()
  const accepted = location.state?.accepted === true
  return <main className={styles.page}><div className={styles.intro}><span className={styles.tag}>ACCOUNT</span><h1>{accepted ? 'Account deleted' : 'Account deletion'}</h1></div>
    <section className={styles.card}>
      <p>{accepted ? 'Your account, profiles, saved films and watch history have been removed. Every device session has been revoked.' : 'If your deletion request was accepted, your account data has been removed and every device session revoked.'}</p>
      <p>Sandbox provider cleanup is separate: open checkouts are closed and subscriptions canceled by a background worker. This page does not confirm provider completion. Provider errors may require operator recovery.</p>
      <p>Minimal UUID/job/billing references and operational logs or backups may remain. Stripe keeps its own sandbox records. See our <Link to="/privacy">Privacy notice</Link>.</p>
      <Link to="/">Return home</Link>
    </section></main>
}

export function Privacy() {
  return <main tabIndex={-1} className={supportStyles.page}><div className={supportStyles.hero}><span className={supportStyles.eyebrow}>PRIVACY IMPLEMENTATION NOTICE</span><h1>Your data</h1><p>How this portfolio demo uses account information. Updated December 11, 2026.</p></div>
    <article className={supportStyles.document}><p><strong>Draft / not approved as a commercial Privacy Policy.</strong> This notice describes the current demo implementation. Approved legal content and a dedicated privacy contact have not been supplied.</p>
      <h2>What we store</h2>
      <p>Your email, password hash, verification state and profile names support sign-in and profiles. We store session identifiers, hashed refresh and email tokens, and temporarily encrypted email delivery tokens. My List and playback progress are linked to your profiles.</p>
      <h2>Services and operations</h2>
      <p>Stripe handles hosted sandbox checkout. We keep checkout, subscription and event identifiers and subscription state; this demo does not accept real payments or store card numbers. The email service processes your email and verification or recovery links. Hosting, private media storage and delivery services process requests needed to run the platform.</p>
      <p>Operational records can include request identifiers, timestamps and network information. Redis stores temporary authentication limit counters using hashed identifiers. Catalog and public film metadata are shared content.</p>
      <h2>Deleting your account</h2>
      <p>Viewers can request permanent deletion in <Link to="/settings">Settings</Link> using their current password and explicit confirmation. On acceptance we remove the local account, profiles, saved films, progress, sessions, refresh tokens, email tokens and Identity audit entries. Every device loses access; previously buffered media may remain on a device.</p>
      <p>A durable worker closes open sandbox checkouts and immediately cancels subscriptions after provider confirmation. This may take longer during outages. Failed or ambiguous requests remain pending for operator recovery. A deletion acknowledgement confirms local deletion, not completion at Stripe.</p>
      <h2>What can remain</h2>
      <p>Minimal UUID deletion receipts, job routing records, checkout/subscription/event identifiers and cancellation status remain for recovery and deduplication. Provider customer, invoice and sandbox payment records are not erased by this workflow. Providers apply their own retention policies.</p>
      <p>Operational logs, delivered email and backups can retain earlier information. Automated retention deadlines and backup erasure are not implemented. This demo makes no promise of immediate removal from every system. Admin account removal is managed by the deployment operator because shared content needs separate handling.</p>
      <h2>Cookies and browser storage</h2><p>Read the <Link to="/cookies">Cookies &amp; browser storage notice</Link> for session security cookies, search history and playback preferences.</p><h2>Questions</h2>
      <p>Contact the operator of the deployment you are using for pending cleanup or data questions. This portfolio repository does not currently provide a dedicated privacy contact address.</p>
    </article></main>
}
