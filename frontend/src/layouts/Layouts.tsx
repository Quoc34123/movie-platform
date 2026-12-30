import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Bell, ChevronDown, Clapperboard, Compass, Heart, Home, Menu, Search, User, ArrowLeft } from 'lucide-react'
import { Avatar, Button, Dialog, Drawer, IconButton, Spinner } from '../ui'
import { catalog, type Genre } from '../services/catalog'
import type { Account } from '../services/identity'
import s from './Layouts.module.css'
import { useViewingProfile } from '../features/profiles/useViewingProfile'

const AdminShell = lazy(() => import('../features/admin/AdminShell').then(module => ({ default: module.AdminShell })))
const SearchOverlay = lazy(() => import('../features/search/SearchOverlay').then(module => ({ default: module.SearchOverlay })))

type Props = { children: ReactNode; account: Account | null; onSessionExpired?: () => void }
function Brand() { return <Link className={s.brand} to="/" aria-label="Movie Platform home"><Clapperboard aria-hidden="true" /><span>MOVIE<span>PLATFORM</span></span></Link> }
function Genres() {
  const [genres, setGenres] = useState<Genre[]>([]); const [failed, setFailed] = useState(false); const [loading, setLoading] = useState(false); const root = useRef<HTMLDetailsElement>(null)
  const location = useLocation()
  useEffect(() => { root.current?.removeAttribute('open') }, [location.key])
  async function load() {
    if (genres.length || loading) return
    setLoading(true); setFailed(false)
    try { const result = await catalog.genres(new AbortController().signal); setGenres(result.items) } catch { setFailed(true) } finally { setLoading(false) }
  }
  return <details ref={root} className={s.dropdown} onToggle={event => { if (event.currentTarget.open) void load() }} onKeyDown={event => { if (event.key === 'Escape') { root.current?.removeAttribute('open'); root.current?.querySelector('summary')?.focus() } }}><summary>Genres <ChevronDown size={14} aria-hidden="true" /></summary><div className={s.dropdownPanel}><Link to="/genres">All genres</Link>{loading && <p role="status">Loading genres…</p>}{failed && <Button variant="ghost" onClick={() => void load()}>Retry loading genres</Button>}{genres.map(genre => <Link key={genre.id} to={`/browse?genre=${encodeURIComponent(genre.id)}`}>{genre.name}</Link>)}</div></details>
}
function AccountMenu({ account }: { account: Account }) {
  const { profile } = useViewingProfile(account)
  const root = useRef<HTMLDetailsElement>(null); const location = useLocation()
  useEffect(() => { root.current?.removeAttribute('open') }, [location.key])
  return <details className={s.dropdown} ref={root} onKeyDown={event => { if (event.key === 'Escape') { root.current?.removeAttribute('open'); root.current?.querySelector('summary')?.focus() } }}><summary aria-label="Account menu"><Avatar name={profile?.name || account.email} size="sm" /><ChevronDown size={14} aria-hidden="true" /></summary><div className={s.dropdownPanel}><span className={s.accountEmail}>{account.email}</span><Link to="/profiles">Profiles</Link><Link to="/continue-watching">Continue watching</Link><Link to="/watch-history">Watch history</Link><Link to="/subscription">Subscription</Link><Link to="/settings">Account settings</Link>{account.role === 'ADMIN' && <Link to="/admin">Admin dashboard</Link>}</div></details>
}
function Footer() {
  return <footer className={s.footer}><div className={s.footerGrid}><div><Brand /><p>A home for memorable films and the people who love them.</p><p className={s.muted}>Sandbox memberships. A portfolio streaming experience.</p></div><div><h2>Explore</h2><Link to="/movies">Movies</Link><Link to="/tv">TV Series</Link><Link to="/genres">Movie categories</Link><Link to="/browse">Discover</Link></div><div><h2>Support</h2><Link to="/help">Help center</Link><Link to="/faq">FAQ</Link><Link to="/terms">Terms of service</Link><Link to="/privacy">Privacy policy</Link><Link to="/cookies">Cookies &amp; storage</Link></div><div><h2>About the platform</h2><Link to="/credits">Credits</Link><Link to="/social">Social channels</Link><Link to="/pricing">Membership plans</Link></div></div><div className={s.copyright}>© {new Date().getFullYear()} Movie Platform. All rights reserved.</div></footer>
}
export function PublicLayout({ children, account }: Props) {
  const location = useLocation(); const [scrolled, setScrolled] = useState(() => window.scrollY > 24); const [searchKey, setSearchKey] = useState<string | null>(null); const [menuKey, setMenuKey] = useState<string | null>(null)
  useEffect(() => { const scroll = () => setScrolled(window.scrollY > 24); window.addEventListener('scroll', scroll, { passive: true }); return () => window.removeEventListener('scroll', scroll) }, [])
  const openSearch = () => setSearchKey(location.key)
  useEffect(() => { function shortcut(event: KeyboardEvent) { if ((event.metaKey || event.ctrlKey) && event.key === 'k') { event.preventDefault(); setSearchKey(location.key) } } document.addEventListener('keydown', shortcut); return () => document.removeEventListener('keydown', shortcut) }, [location.key])
  const cinematic = location.pathname === '/' && !scrolled
  return <div className={s.layout}><a className={s.skip} href="#page-content">Skip to content</a><header className={`${s.header} ${cinematic ? s.transparent : ''}`}><Brand /><nav className={s.desktopNav} aria-label="Main navigation"><NavLink to="/" end>Home</NavLink><NavLink to="/movies">Movies</NavLink><NavLink to="/tv">TV Series</NavLink><Genres /><NavLink to="/my-list">My List</NavLink></nav><div className={s.actions}><IconButton variant="ghost" label="Open search" onClick={openSearch}><Search size={20} /></IconButton><Link className={s.iconLink} to="/notifications" aria-label="Notifications"><Bell size={20} /></Link>{account ? <AccountMenu account={account} /> : <><Link className={s.signIn} to="/login">Sign in</Link><Link className={s.join} to="/register">Join now</Link></>}<span className={s.mobileOnly}><IconButton variant="ghost" label="Open navigation menu" onClick={() => setMenuKey(location.key)}><Menu size={22} /></IconButton></span></div></header><div id="page-content" tabIndex={-1} className={s.content}>{children}</div><Footer /><nav className={s.bottomNav} aria-label="Mobile navigation"><NavLink to="/" end><Home size={20} />Home</NavLink><NavLink to="/browse"><Compass size={20} />Discover</NavLink><button type="button" onClick={openSearch}><Search size={20} />Search</button><NavLink to="/my-list"><Heart size={20} />My List</NavLink><NavLink to={account ? '/profiles' : '/login'}><User size={20} />Profile</NavLink></nav>
    {searchKey !== null && searchKey === location.key && <Suspense fallback={<Dialog open title="Opening search" onOpenChange={open => { if (!open) setSearchKey(null) }}><Spinner label="Loading search" /></Dialog>}><SearchOverlay key={account?.id || 'guest'} scope={account?.id || 'guest'} onClose={() => setSearchKey(null)} /></Suspense>}
    <Drawer open={menuKey !== null && menuKey === location.key} onOpenChange={open => { if (!open) setMenuKey(null) }} title="Explore Movie Platform"><nav className={s.drawerNav} aria-label="Drawer navigation"><NavLink to="/" end>Home</NavLink><NavLink to="/movies">Movies</NavLink><NavLink to="/tv">TV Series</NavLink><NavLink to="/genres">Genres</NavLink><NavLink to="/my-list">My List</NavLink><NavLink to="/continue-watching">Continue watching</NavLink><NavLink to="/watch-history">Watch history</NavLink><NavLink to="/pricing">Plans</NavLink><NavLink to={account ? '/profiles' : '/login'}>{account ? 'Profiles' : 'Sign in'}</NavLink><NavLink to="/settings">Account settings</NavLink>{account?.role === 'ADMIN' && <NavLink to="/admin">Admin dashboard</NavLink>}</nav></Drawer>
  </div>
}
export function AuthLayout({ children }: { children: ReactNode }) { return <div className={s.auth}><header className={s.authHeader}><Brand /><Link to="/browse">Explore the collection</Link></header><div id="page-content" className={s.content}>{children}</div><footer className={s.authFooter}><Link to="/help">Help center</Link><Link to="/privacy">Privacy</Link><Link to="/terms">Terms of service</Link></footer></div> }
export function PlayerLayout({ children }: { children: ReactNode }) { return <div className={s.player}><header className={s.playerHeader}><Link to="/browse"><ArrowLeft size={18} aria-hidden="true" />Back to collection</Link><Brand /></header>{children}</div> }
export function AdminLayout(props: Props) { return <Suspense fallback={<AuthLayout><main className={s.info}><Spinner label="Loading administration" /></main></AuthLayout>}><AdminShell {...props} /></Suspense> }
export function ApplicationLayout({ restoring = false, ...props }: Props & { restoring?: boolean }) { const { pathname } = useLocation(); if (pathname.startsWith('/watch/')) return <PlayerLayout>{props.children}</PlayerLayout>; if (pathname.startsWith('/admin')) return restoring ? <AuthLayout><main className={s.info}><Spinner label="Restoring admin session" /></main></AuthLayout> : <AdminLayout {...props} />; if (['/login', '/register', '/forgot-password', '/reset', '/verify', '/resend-verification'].includes(pathname)) return <AuthLayout>{props.children}</AuthLayout>; return <PublicLayout {...props} /> }
