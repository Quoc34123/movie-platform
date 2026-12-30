import { LoginRedirect } from './features/auth/AuthRedirect'
import './features/account/accountHistoryEvents'
import { lazy, Suspense, useEffect, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useSearchParams, useLocation, useNavigate, createRoutesFromElements, matchRoutes } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { ApiError, identity, type Account, type Profile } from './services/identity'
import styles from './App.module.css'
import tmdbLogo from './assets/tmdb-logo.svg'
import { Spinner } from './ui'
import { ApplicationLayout } from './layouts/Layouts'
import { SystemBoundary, SystemPage, OfflineNotice } from './features/support/SystemPage'
import { HomePage } from './features/home/HomePage'
import { useViewingProfile } from './features/profiles/useViewingProfile'

const AccountPage = lazy(() => import('./features/account/AccountPage').then(module => ({ default: module.AccountPage })))
const Login = lazy(() => import('./features/auth/AuthPages').then(module => ({ default: module.Login })))
const Register = lazy(() => import('./features/auth/AuthPages').then(module => ({ default: module.Register })))
const EmailRequest = lazy(() => import('./features/auth/AuthPages').then(module => ({ default: module.EmailRequest })))
const Reset = lazy(() => import('./features/auth/AuthPages').then(module => ({ default: module.Reset })))
const Verify = lazy(() => import('./features/auth/AuthPages').then(module => ({ default: module.Verify })))
const MovieDetailPage = lazy(() => import('./features/movie-detail/MovieDetailPage').then(module => ({ default: module.MovieDetailPage })))
const SearchPage = lazy(() => import('./features/search/SearchPage').then(module => ({ default: module.SearchPage })))
const DiscoveryPage = lazy(() => import('./features/discovery/DiscoveryPage').then(module => ({ default: module.DiscoveryPage })))
const ListDetail = lazy(() => import('./features/catalog/CatalogPages').then(module => ({ default: module.ListDetail })))
const Pricing = lazy(() => import('./features/billing/BillingPages').then(module => ({ default: module.Pricing })))
const CheckoutPage = lazy(() => import('./features/billing/CheckoutPage').then(module => ({ default: module.CheckoutPage })))
const PaymentResultPage = lazy(() => import('./features/billing/PaymentResultPage').then(module => ({ default: module.PaymentResultPage })))
const AdminUploads = lazy(() => import('./features/media/AdminUploads').then(module => ({ default: module.AdminUploads })))
const MyListPage = lazy(() => import('./features/activity/MyListPages').then(module => ({ default: module.MyListPage })))
const ContinueWatching = lazy(() => import('./features/activity/ContinueWatching').then(module => ({ default: module.ContinueWatching })))
const LibraryPage = lazy(() => import('./features/activity/LibraryPage').then(module => ({ default: module.LibraryPage })))
const WatchPage = lazy(() => import('./features/playback/WatchPage').then(module => ({ default: module.WatchPage })))
const AccountDeleted = lazy(() => import('./features/identity/AccountPrivacy').then(module => ({ default: module.AccountDeleted })))
const Privacy = lazy(() => import('./features/identity/AccountPrivacy').then(module => ({ default: module.Privacy })))
const SupportPage = lazy(() => import('./layouts/SupportPages').then(module => ({ default: module.SupportPage })))
const AdminDashboard = lazy(() => import('./features/admin/AdminPages').then(module => ({ default: module.AdminDashboard })))
const SettingsPage = lazy(() => import('./features/admin/SettingsPage').then(module => ({ default: module.SettingsPage })))
const SubscriptionManagement = lazy(() => import('./features/admin/billing/SubscriptionManagement').then(module => ({ default: module.SubscriptionManagement })))
const TransactionManagement = lazy(() => import('./features/admin/billing/TransactionManagement').then(module => ({ default: module.TransactionManagement })))
const AnalyticsPage = lazy(() => import('./features/admin/billing/AnalyticsPage').then(module => ({ default: module.AnalyticsPage })))
const GenreManager = lazy(() => import('./features/admin/management/GenreManager').then(module => ({ default: module.GenreManager })))
const UserManager = lazy(() => import('./features/admin/management/UserManager').then(module => ({ default: module.UserManager })))
const MediaLibraryPage = lazy(() => import('./features/media/library/MediaLibraryPage').then(module => ({ default: module.MediaLibraryPage })))
const MovieManager = lazy(() => import('./features/admin/content/MovieManager').then(module => ({ default: module.MovieManager })))
const TmdbImport = lazy(() => import('./features/admin/content/TmdbImport').then(module => ({ default: module.TmdbImport })))
const TmdbSeriesImport = lazy(() => import('./features/admin/content/TmdbSeriesImport').then(module => ({ default: module.TmdbSeriesImport })))
const MovieForm = lazy(() => import('./features/admin/content/MovieForm').then(module => ({ default: module.MovieForm })))
const MovieDetail = lazy(() => import('./features/admin/content/MovieDetail').then(module => ({ default: module.MovieDetail })))
const HelpPage = lazy(() => import('./features/support/HelpPage').then(module => ({ default: module.HelpPage })))
const NotificationCenter = lazy(() => import('./features/support/NotificationCenter').then(module => ({ default: module.NotificationCenter })))
const LegalPage = lazy(() => import('./features/support/LegalPage').then(module => ({ default: module.LegalPage })))

const NotificationPreview = import.meta.env.DEV ? lazy(() => import('./features/support/NotificationPreview')) : null
const DesignSystemShowcase = import.meta.env.DEV ? lazy(() => import('./ui/Showcase')) : null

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

function Profiles({ account, onUpdate }: { account: Account; onUpdate: (value: Account) => void }) {
  const { profile: viewing, selectProfile } = useViewingProfile(account)
  const navigate = useNavigate()
  function watch(id: string) { selectProfile(id); navigate('/') }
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
  return <Page tag="YOUR SPACE" title="Who's watching?" subtitle="Choose a profile to start watching. You can create up to three profiles for this account.">
    <div className={styles.profileList}>{account.profiles.map((profile, index) => <div className={styles.profile} key={profile.id}>
      <span className={styles.avatar}>{index + 1}</span><div className={styles.profileName}>
      {editing === profile.id ? <form className={styles.inline} onSubmit={event => rename(event, profile)}>
        <input aria-label="Profile name" name="name" defaultValue={profile.name} required maxLength={200} />
        <button disabled={action.busy}>Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button>
      </form> : <button type="button" className={styles.profileChoice} disabled={action.busy} aria-label={`Watch as ${profile.name}`} onClick={() => watch(profile.id)}><strong>{profile.name}</strong><small>{viewing?.id === profile.id ? 'Current profile · Start watching' : 'Start watching with this profile'}</small></button>}</div>
      {editing !== profile.id && <div className={styles.inline}><button onClick={() => { setEditing(profile.id); setDeleting(null) }}>Rename</button>
        {account.profiles.length > 1 && <button aria-label={`Delete ${profile.name}`} onClick={() => setDeleting(profile.id)}><Trash2 size={17} /></button>}</div>}
      {deleting === profile.id && <div className={styles.confirm}><span>Delete {profile.name}?</span><button disabled={action.busy} onClick={() => remove(profile)}>Delete</button><button onClick={() => setDeleting(null)}>Cancel</button></div>}
    </div>)}</div>
    {account.profiles.length < 3 && <form className={styles.add} onSubmit={add}><input aria-label="New profile name" placeholder="New profile name" value={name} onChange={event => setName(event.target.value)} required maxLength={200} />
      <button disabled={action.busy}><Plus size={18} /> Add profile</button></form>}
    <Notice error={action.error} />
  </Page>
}

function SubscriptionDestination(props: ComponentProps<typeof AccountPage>) {
  const [params] = useSearchParams()
  return params.get('checkout') === 'returned' ? <Navigate replace to="/payment/pending" /> : <AccountPage {...props} section="subscription" />
}
function Shell() {
  const location = useLocation()
  const supportRoute = /^\/(help|faq|terms|privacy|cookies|notifications|403|404|500|offline|503|service-unavailable)(\/|$)/.test(location.pathname)
  useEffect(() => {
    if (!supportRoute) return
    const previous = document.title
    document.title = `${location.pathname.slice(1).replaceAll('-', ' ')} | Movie Platform`
    const target = location.hash === '#contact' ? document.getElementById('contact') : document.querySelector<HTMLElement>('main')
    target?.focus({ preventScroll: true })
    if (location.hash === '#contact') target?.scrollIntoView({ block: 'start' })
    else window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    return () => { document.title = previous }
  }, [location.pathname, location.hash, supportRoute])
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
  const routeElements = <>
      <Route path="/" element={<HomePage account={account} restoring={loading} />} />
      <Route path="/browse" element={<DiscoveryPage mode="discover" account={account} restoring={loading} />} />
      <Route path="/movies" element={<DiscoveryPage mode="movies" account={account} restoring={loading} />} />
      <Route path="/genres" element={<DiscoveryPage mode="genres" account={account} restoring={loading} />} />
      <Route path="/tv" element={<DiscoveryPage mode="tv" account={account} restoring={loading} />} />
      <Route path="/discover" element={<DiscoveryPage mode="discover" account={account} restoring={loading} />} />
      <Route path="/notifications" element={<NotificationCenter />} />
      <Route path="/help" element={<HelpPage />} />
      <Route path="/faq" element={<HelpPage faq />} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />
      <Route path="/cookies" element={<LegalPage kind="cookies" />} />
      <Route path="/403" element={<SystemPage kind="403" />} />
      <Route path="/404" element={<SystemPage kind="404" />} />
      <Route path="/500" element={<SystemPage kind="500" />} />
      <Route path="/offline" element={<SystemPage kind="offline" />} />
      <Route path="/503" element={<SystemPage kind="503" />} />
      <Route path="/service-unavailable" element={<SystemPage kind="503" />} />
      {NotificationPreview && <Route path="/dev/notifications" element={<Suspense fallback={<Spinner />}><NotificationPreview /></Suspense>} />}
      <Route path="/social" element={<SupportPage kind="social" />} />
      <Route path="/admin" element={<AdminDashboard />} />
      <Route path="/admin/movies" element={<MovieManager />} />
      <Route path="/admin/movies/new" element={<MovieForm />} />
      <Route path="/admin/movies/import" element={<TmdbImport />} />
      <Route path="/admin/tv/import" element={<TmdbSeriesImport />} />
      <Route path="/admin/movies/:id" element={<MovieDetail />} />
      <Route path="/admin/movies/:id/edit" element={<MovieForm />} />
      <Route path="/admin/genres" element={<GenreManager />} />
      <Route path="/admin/users" element={<UserManager />} />
      <Route path="/admin/media" element={<MediaLibraryPage />} />
      <Route path="/admin/analytics" element={<AnalyticsPage />} />
      <Route path="/admin/subscriptions" element={<SubscriptionManagement />} />
      <Route path="/admin/transactions" element={<TransactionManagement />} />
      <Route path="/admin/settings" element={<SettingsPage />} />
      <Route path="/admin/tv" element={<MovieManager key="series" mode="series" />} />
      <Route path="/admin/episodes" element={<MovieManager key="episodes" mode="episodes" />} />
      <Route path="/search" element={<SearchPage key={account?.id || 'guest'} scope={account?.id || 'guest'} />} />
      <Route path="/pricing" element={<Pricing account={account} onSessionExpired={() => setAccount(null)} />} />
      <Route path="/checkout" element={<CheckoutPage account={account} onSessionExpired={() => setAccount(null)} />} />
      <Route path="/payment" element={<PaymentResultPage account={account} onSessionExpired={() => setAccount(null)} />} />
      <Route path="/payment/:result" element={<PaymentResultPage account={account} onSessionExpired={() => setAccount(null)} />} />
      <Route path="/admin/uploads" element={<AdminUploads account={account} />} />
      <Route path="/subscription" element={<SubscriptionDestination account={account} onUpdate={setAccount} onLogout={() => setAccount(null)} />} />
      <Route path="/my-list" element={<MyListPage account={account} />} />
      <Route path="/continue-watching" element={<ContinueWatching account={account} />} />
      <Route path="/watch-history" element={<LibraryPage account={account} kind="history" />} />
      <Route path="/watchlist" element={<MyListPage account={account} />} />
      <Route path="/watch/:movieId" element={<WatchPage account={account} />} />
      <Route path="/movies/:id" element={<MovieDetailPage account={account} />} />
      <Route path="/lists/:slug" element={<ListDetail />} />
      <Route path="/login" element={<Login account={account} onLogin={setAccount} />} />
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<Verify onVerified={() => { if (account) void identity.me().then(setAccount).catch(failure => setStartupError(errorText(failure))) }} />} />
      <Route path="/resend-verification" element={<EmailRequest kind="verify" />} />
      <Route path="/forgot-password" element={<EmailRequest kind="forgot" />} />
      <Route path="/reset" element={<Reset onReset={() => setAccount(null)} />} />
      <Route path="/profiles" element={account ? <Profiles account={account} onUpdate={setAccount} /> : <LoginRedirect />} />
      <Route path="/settings" element={<AccountPage account={account} onUpdate={setAccount} onLogout={() => setAccount(null)} section="profile" />} />
      <Route path="/account" element={<AccountPage account={account} onUpdate={setAccount} onLogout={() => setAccount(null)} section="profile" />} />
      <Route path="/account/:section" element={<AccountPage account={account} onUpdate={setAccount} onLogout={() => setAccount(null)} />} />
      <Route path="/credits" element={<Credits />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/account-deleted" element={<AccountDeleted />} />
      <Route path="*" element={<SystemPage kind="404" />} />
  </>
  const missingRoute = matchRoutes(createRoutesFromElements(routeElements), location)?.at(-1)?.route.path === '*'
  const publicCatalogRoute = ['/', '/browse', '/discover', '/movies', '/genres', '/tv', '/search'].includes(location.pathname)
  return <ApplicationLayout account={account} restoring={loading} onSessionExpired={() => setAccount(null)}>
    {startupError && <div className={styles.banner} role="alert">{startupError}</div>}
    {loading && !supportRoute && !missingRoute && !publicCatalogRoute ? <main className={styles.routeLoading} role="status">Restoring your session…</main> : <Suspense fallback={<main className={styles.routeLoading}><Spinner label="Loading page" /></main>}><Routes>{routeElements}</Routes></Suspense>}
  </ApplicationLayout>
}

function RoutedApplication() {
  const location = useLocation()
  return <SystemBoundary resetKey={location.pathname}><OfflineNotice /><Shell /></SystemBoundary>
}
export default function App() {
  if (DesignSystemShowcase && window.location.pathname === '/dev/design-system') return <Suspense fallback={<Spinner label="Loading design system" />}><DesignSystemShowcase /></Suspense>
  return <BrowserRouter><RoutedApplication /></BrowserRouter>
}
