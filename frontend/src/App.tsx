import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { ArrowRight, Clapperboard, Film, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { ApiError, identity, type Account, type Profile } from './services/identity'
import styles from './App.module.css'
import tmdbLogo from './assets/tmdb-logo.svg'
import { Browse, CatalogHome, ListDetail, MovieDetail, SearchPage } from './features/catalog/CatalogPages'
import { Pricing, SubscriptionPage } from './features/billing/BillingPages'
import { AdminUploads } from './features/media/AdminUploads'
import { MyListPage } from './features/activity/MyListPages'
import { ContinueWatching } from './features/activity/ContinueWatching'
import { WatchPage } from './features/playback/WatchPage'
import { AccountDeleted, DeleteAccount, Privacy } from './features/identity/AccountPrivacy'

function errorText(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Too many attempts. Please wait a minute and try again.'
    if (error.status === 503) return 'The service is temporarily unavailable. Please try again soon.'
    return error.message
  }
  return 'Could not connect. Check your connection and try again.'
}

function Notice({ error, success }: { error?: string; success?: string }) {
  return <>{error && <p className={styles.error} role="alert">{error}</p>}{success && <p className={styles.success} role="status">{success}</p>}</>
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setSuccess('')
    try { await action() } catch (failure) { setError(errorText(failure)) } finally { setBusy(false) }
  }
  return { busy, error, success, setSuccess, run }
}

function Page({ tag, title, subtitle, children }: { tag: string; title: string; subtitle: string; children: ReactNode }) {
  return <main className={styles.page}><div className={styles.intro}><span className={styles.tag}>{tag}</span><h1>{title}</h1><p>{subtitle}</p></div><section className={styles.card}>{children}</section></main>
}

function Credits() {
  return <Page tag="ABOUT" title="Credits" subtitle="Sources and acknowledgements for Movie Platform.">
    <div className={styles.credits}>
      <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer"><img src={tmdbLogo} alt="TMDB logo" className={styles.creditsLogo} /></a>
      <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      <p>Movie metadata may come from <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">The Movie Database</a>.</p>
      <p><small>Logo by Travis Bell, via <a href="https://commons.wikimedia.org/wiki/File:Tmdb.new.logo.svg" target="_blank" rel="noreferrer">Wikimedia Commons</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>).</small></p>
    </div>
  </Page>
}

function Input({ label, name, type = 'text', autoComplete, minLength }: { label: string; name: string; type?: string; autoComplete?: string; minLength?: number }) {
  return <label className={styles.field}>{label}<input name={name} type={type} required autoComplete={autoComplete} minLength={minLength} maxLength={type === 'password' ? 72 : type === 'email' ? 300 : 200} /></label>
}

function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <button className={styles.primary} disabled={busy} type="submit">{children}<ArrowRight size={18} /></button>
}

function Login({ onLogin }: { onLogin: (account: Account) => void }) {
  const navigate = useNavigate()
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void action.run(async () => {
      await identity.login(String(data.get('email')), String(data.get('password')))
      onLogin(await identity.me()); navigate('/profiles')
    })
  }
  return <Page tag="WELCOME BACK" title="Sign in" subtitle="Your profiles are one step away."><form className={styles.form} onSubmit={submit}>
    <Input label="Email address" name="email" type="email" autoComplete="email" />
    <Input label="Password" name="password" type="password" autoComplete="current-password" />
    <Notice error={action.error} /><Submit busy={action.busy}>Sign in</Submit></form>
    <div className={styles.links}><Link to="/forgot-password">Forgot password?</Link><Link to="/register">Create an account</Link></div></Page>
}

function Register() {
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void action.run(async () => {
      await identity.register(String(data.get('email')), String(data.get('password')), String(data.get('name')))
      action.setSuccess('If this address can be registered, a verification link is on its way. Check your inbox.')
    })
  }
  return <Page tag="START WATCHING" title="Create your account" subtitle="Set up your first viewing profile. Verify your email before Premium playback.">
    <form className={styles.form} onSubmit={submit}>
      <Input label="Profile name" name="name" autoComplete="nickname" />
      <Input label="Email address" name="email" type="email" autoComplete="email" />
      <Input label="Password (at least 12 characters)" name="password" type="password" autoComplete="new-password" minLength={12} />
      <Notice error={action.error} success={action.success} /><Submit busy={action.busy}>Create account</Submit>
    </form><div className={styles.links}><Link to="/login">Already have an account?</Link><Link to="/resend-verification">Resend verification</Link></div></Page>
}

function EmailRequest({ kind }: { kind: 'verify' | 'forgot' }) {
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email'))
    void action.run(async () => {
      if (kind === 'verify') await identity.resendVerification(email)
      else await identity.forgotPassword(email)
      action.setSuccess('If the address is eligible, an email is on its way. Please check your inbox.')
    })
  }
  return <Page tag="ACCOUNT HELP" title={kind === 'verify' ? 'Request a verification link' : 'Reset your password'} subtitle="Enter your email address and check your inbox.">
    <form className={styles.form} onSubmit={submit}><Input label="Email address" name="email" type="email" autoComplete="email" />
      <Notice error={action.error} success={action.success} /><Submit busy={action.busy}>Send link</Submit></form>
    <div className={styles.links}><Link to="/login">Back to sign in</Link></div></Page>
}

function useEmailToken() {
  const [token] = useState(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? ''
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    return value
  })
  return token
}

function Verify() {
  const token = useEmailToken()
  const [status, setStatus] = useState<'checking' | 'done' | 'invalid'>(token ? 'checking' : 'invalid')
  useEffect(() => {
    if (!token) return
    let active = true
    identity.confirmEmail(token).then(() => { if (active) setStatus('done') }).catch(() => { if (active) setStatus('invalid') })
    return () => { active = false }
  }, [token])
  return <Page tag="EMAIL VERIFICATION" title={status === 'done' ? 'Email verified' : 'Verify your email'} subtitle="Email verification keeps your account secure.">
    {status === 'checking' && <p role="status">Checking your link…</p>}
    {status === 'done' && <><Notice success="Your email is verified. You can sign in." /><Link to="/login">Sign in</Link></>}
    {status === 'invalid' && <><Notice error="This link is missing, expired, or already used." /><Link to="/resend-verification">Request a new link</Link></>}
  </Page>
}

function Reset({ onReset }: { onReset: () => void }) {
  const token = useEmailToken()
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    void action.run(async () => {
      await identity.resetPassword(token, password); onReset()
      action.setSuccess('Password changed. All sessions were signed out. Sign in again.')
    })
  }
  return <Page tag="ACCOUNT RECOVERY" title="Choose a new password" subtitle="This link can be used once and expires after 30 minutes.">
    {!token ? <><Notice error="This reset link is missing." /><Link to="/forgot-password">Request a new link</Link></> :
      <form className={styles.form} onSubmit={submit}><Input label="New password (at least 12 characters)" name="password" type="password" autoComplete="new-password" minLength={12} />
        <Notice error={action.error} success={action.success} />
        {!action.success && <Submit busy={action.busy}>Change password</Submit>}
        {(action.error || action.success) && <div className={styles.links}><Link to={action.success ? '/login' : '/forgot-password'}>{action.success ? 'Sign in' : 'Request a new link'}</Link></div>}
      </form>}</Page>
}

function Profiles({ account, onUpdate }: { account: Account; onUpdate: (value: Account) => void }) {
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const action = useAction()
  async function reload() { onUpdate({ ...account, profiles: await identity.profiles() }) }
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void action.run(async () => { await identity.createProfile(name); setName(''); await reload() })
  }
  function rename(event: FormEvent<HTMLFormElement>, profile: Profile) {
    event.preventDefault()
    const next = String(new FormData(event.currentTarget).get('name'))
    void action.run(async () => { await identity.renameProfile(profile.id, next); setEditing(null); await reload() })
  }
  function remove(profile: Profile) {
    void action.run(async () => { await identity.deleteProfile(profile.id); setDeleting(null); await reload() })
  }
  return <Page tag="YOUR SPACE" title="Who's watching?" subtitle="Create up to three profiles for this account.">
    <div className={styles.profileList}>{account.profiles.map((profile, index) => <div className={styles.profile} key={profile.id}>
      <span className={styles.avatar}>{index + 1}</span><div className={styles.profileName}>
      {editing === profile.id ? <form className={styles.inline} onSubmit={event => rename(event, profile)}>
        <input aria-label="Profile name" name="name" defaultValue={profile.name} required maxLength={200} />
        <button disabled={action.busy}>Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button>
      </form> : <><strong>{profile.name}</strong><small>Viewing profile</small></>}</div>
      {editing !== profile.id && <div className={styles.inline}><button onClick={() => { setEditing(profile.id); setDeleting(null) }}>Rename</button>
        {account.profiles.length > 1 && <button aria-label={`Delete ${profile.name}`} onClick={() => setDeleting(profile.id)}><Trash2 size={17} /></button>}</div>}
      {deleting === profile.id && <div className={styles.confirm}><span>Delete {profile.name}?</span><button disabled={action.busy} onClick={() => remove(profile)}>Delete</button><button onClick={() => setDeleting(null)}>Cancel</button></div>}
    </div>)}</div>
    {account.profiles.length < 3 && <form className={styles.add} onSubmit={add}><input aria-label="New profile name" placeholder="New profile name" value={name} onChange={event => setName(event.target.value)} required maxLength={200} />
      <button disabled={action.busy}><Plus size={18} /> Add profile</button></form>}
    <Notice error={action.error} />
  </Page>
}

function Settings({ account, onUpdate, onLogout }: { account: Account; onUpdate: (value: Account) => void; onLogout: () => void }) {
  const navigate = useNavigate()
  const action = useAction()
  function signOut(all: boolean) {
    void action.run(async () => { await identity.logout(all); onLogout(); navigate('/login') })
  }
  function resend() {
    void action.run(async () => { await identity.resendVerification(account.email); action.setSuccess('If eligible, a verification email is on its way.') })
  }
  return <Page tag="ACCOUNT" title="Settings" subtitle="Manage your sign-in and email verification.">
    <div className={styles.setting}><div><strong>Email address</strong><span>{account.email}</span></div></div>
    <div className={styles.setting}><div><strong>Email verification</strong><span>{account.emailVerified ? 'Verified' : 'Pending'}</span></div>
      {!account.emailVerified && <button disabled={action.busy} onClick={resend}>Resend link</button>}</div>
    <div className={styles.setting}><div><strong>Account role</strong><span>{account.role === 'ADMIN' ? 'Admin' : 'Viewer'}</span></div>
      <button disabled={action.busy} onClick={() => void action.run(async () => { onUpdate(await identity.me()); action.setSuccess('Status updated.') })}>Refresh</button></div>
    <div className={styles.setting}><div><strong>Sign out</strong><span>End this browser session.</span></div><button disabled={action.busy} onClick={() => signOut(false)}>Sign out</button></div>
    <div className={styles.setting}><div><strong>Sign out everywhere</strong><span>Revoke every device session.</span></div><button disabled={action.busy} onClick={() => signOut(true)}>Sign out all</button></div>
    <Notice error={action.error} success={action.success} />
    {account.role === 'VIEWER' ? <DeleteAccount onDeleted={onLogout} /> : <p>Admin account deletion is managed by the deployment operator. <Link to="/privacy">Privacy notice</Link></p>}
  </Page>
}

function Home({ account }: { account: Account | null }) {
  return <><main className={styles.home}><div className={styles.heroCopy}><span className={styles.tag}><Film size={16} /> MOVIE STREAMING PLATFORM</span>
    <h1>Stories worth <em>staying in</em> for.</h1><p>A home for memorable films and the people who love them. Set up your account and make movie night yours.</p>
    <div className={styles.heroLinks}><Link className={styles.primaryLink} to={account ? '/profiles' : '/register'}>{account ? 'Choose a profile' : 'Get started'} <ArrowRight size={18} /></Link>
      {!account && <Link to="/login">Sign in</Link>}</div>
    <div className={styles.note}><ShieldCheck size={18} /> Discover films and curated collections. Make your next movie night yours.</div></div>
    <div className={styles.poster} aria-hidden="true"><span>01 / 03</span><Clapperboard size={90} strokeWidth={1} /><strong>THE NEXT<br />SCENE</strong><small>YOUR STORY STARTS HERE</small></div></main><CatalogHome /></>
}

function Shell() {
  const [account, setAccount] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [startupError, setStartupError] = useState('')
  useEffect(() => {
    let active = true
    identity.refresh().then(() => identity.me()).then(value => { if (active) setAccount(value) })
      .catch(error => { if (active && !(error instanceof ApiError && error.status === 401)) setStartupError(errorText(error)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])
  return <div className={styles.app}><header className={styles.header}><Link className={styles.brand} to="/"><span><Clapperboard size={20} /></span>MOVIE<b>PLATFORM</b></Link>
    <nav aria-label="Main navigation"><Link to="/">Home</Link><Link to="/browse">Browse</Link><Link to="/search">Search</Link><Link to="/pricing">Plans</Link>{account ? <><Link to="/profiles">Profiles</Link><Link to="/my-list">My List</Link><Link to="/continue-watching">Continue Watching</Link><Link to="/subscription">Subscription</Link><Link to="/settings">Settings</Link>{account.role === 'ADMIN' && <Link to="/admin/uploads">Upload studio</Link>}</> : <><Link to="/login">Sign in</Link><Link className={styles.navCta} to="/register">Join now</Link></>}</nav></header>
    {startupError && <div className={styles.banner} role="alert">{startupError}</div>}
    {loading ? <main className={styles.loading} role="status">Restoring your session…</main> : <Routes>
      <Route path="/" element={<Home account={account} />} />
      <Route path="/browse" element={<Browse />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/pricing" element={<Pricing account={account} />} />
      <Route path="/admin/uploads" element={<AdminUploads account={account} />} />
      <Route path="/subscription" element={account ? <SubscriptionPage /> : <Navigate to="/login" replace />} />
      <Route path="/my-list" element={<MyListPage account={account} />} />
      <Route path="/continue-watching" element={<ContinueWatching account={account} />} />
      <Route path="/watch/:movieId" element={<WatchPage account={account} />} />
      <Route path="/movies/:id" element={<MovieDetail account={account} />} />
      <Route path="/lists/:slug" element={<ListDetail />} />
      <Route path="/login" element={account ? <Navigate to="/profiles" replace /> : <Login onLogin={setAccount} />} />
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<Verify />} />
      <Route path="/resend-verification" element={<EmailRequest kind="verify" />} />
      <Route path="/forgot-password" element={<EmailRequest kind="forgot" />} />
      <Route path="/reset" element={<Reset onReset={() => setAccount(null)} />} />
      <Route path="/profiles" element={account ? <Profiles account={account} onUpdate={setAccount} /> : <Navigate to="/login" replace />} />
      <Route path="/settings" element={account ? <Settings account={account} onUpdate={setAccount} onLogout={() => setAccount(null)} /> : <Navigate to="/login" replace />} />
      <Route path="/credits" element={<Credits />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/account-deleted" element={<AccountDeleted />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>}
    <footer className={styles.footer}><span>© {new Date().getFullYear()} Movie Platform</span><div className={styles.inline}><Link to="/privacy">Privacy</Link><Link to="/credits">Credits</Link></div></footer>
  </div>
}

export default function App() { return <BrowserRouter><Shell /></BrowserRouter> }
