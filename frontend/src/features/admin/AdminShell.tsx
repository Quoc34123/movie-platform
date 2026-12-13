import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Bell, Clapperboard, ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react'
import { Avatar, Dialog, Drawer, IconButton } from '../../ui'
import { identity, type Account } from '../../services/identity'
import { AdminDataProvider } from './AdminContext'
import { useAdminData } from './useAdminData'
import { AdminSearch } from './AdminSearch'
import { adminNavigation, adminRouteTitle } from './adminNavigation'
import s from './Admin.module.css'

export function AdminSidebar({ collapsed = false, close }: { collapsed?: boolean; close?: () => void }) {
  return <><Link to="/admin" className={s.brand} onClick={close} aria-label="Movie Platform administration"><Clapperboard aria-hidden="true" /><span hidden={collapsed}>MOVIE PLATFORM<small>ADMIN WORKSPACE</small></span></Link><nav className={s.navigation} aria-label="Admin navigation">{adminNavigation.map(item => <NavLink key={item.path} to={item.path} end={item.path === '/admin'} onClick={close} aria-label={item.label} title={collapsed ? item.label : undefined}><item.icon size={19} aria-hidden="true" /><span hidden={collapsed}>{item.label}</span></NavLink>)}<Link to="/admin/uploads" onClick={close} title={collapsed ? 'Upload studio' : undefined} aria-label="Upload studio"><FolderUploadIcon /><span hidden={collapsed}>Upload studio</span></Link></nav><div className={s.sidebarFoot}><span hidden={collapsed}>Portfolio sandbox</span><Link to="/" onClick={close} aria-label="View site">{collapsed ? '↗' : 'View site ↗'}</Link></div></>
}
function FolderUploadIcon() { return <Clapperboard size={19} aria-hidden="true" /> }
export function AdminTopbar({ account, collapsed, toggle, openMobile, openSearch, openNotifications }: { account: Account; collapsed: boolean; toggle: () => void; openMobile: () => void; openSearch: () => void; openNotifications: () => void }) {
  const location = useLocation()
  const current = adminRouteTitle(location.pathname)
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => { menu.current?.removeAttribute('open') }, [location.pathname])
  return <header className={s.topbar}><span className={s.desktopOnly}><IconButton variant="ghost" label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={toggle}>{collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</IconButton></span><span className={s.mobileOnly}><IconButton variant="ghost" label="Open admin navigation" onClick={openMobile}><Menu size={20} /></IconButton></span><nav aria-label="Breadcrumb" className={s.breadcrumb}><Link to="/admin">Admin</Link><ChevronRight size={14} aria-hidden="true" /><span aria-current="page">{current}</span></nav><div className={s.topActions}><IconButton variant="ghost" label="Search administration" onClick={openSearch}><Search size={20} /></IconButton><IconButton variant="ghost" label="Admin notifications" onClick={openNotifications}><Bell size={20} /></IconButton><details className={s.profile} ref={menu} onKeyDown={event => { if (event.key === 'Escape') { menu.current?.removeAttribute('open'); menu.current?.querySelector('summary')?.focus() } }}><summary aria-label="Administrator profile"><Avatar name={account.profiles[0]?.name || account.email} size="sm" /></summary><div className={s.profileMenu}><strong>Administrator</strong><span>{account.email}</span><Link to="/account">My account</Link><Link to="/account/security">Security & sign out</Link><Link to="/">View streaming site</Link></div></details></div></header>
}
function AdminWorkspace({ children, account, onSessionExpired }: { children: ReactNode; account: Account; onSessionExpired?: () => void }) {
  const [collapsed, setCollapsed] = useState(false), [drawerKey, setDrawerKey] = useState<string | null>(null), [searchKey, setSearchKey] = useState<string | null>(null), [notificationKey, setNotificationKey] = useState<string | null>(null)
  const location = useLocation()
  const { denied, expired, ensureSnapshot } = useAdminData()
  useEffect(() => { if (location.pathname === '/admin' || location.pathname === '/admin/') ensureSnapshot?.() }, [location.pathname, ensureSnapshot])
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key === 'k') { event.preventDefault(); setSearchKey(location.key) } }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [location.key])
  useEffect(() => { document.title = `${adminRouteTitle(location.pathname)} | Movie Platform Admin`; document.getElementById('admin-content')?.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'instant' }) }, [location.pathname])
  if (denied || expired) return <main className={s.denied}><h1>{expired ? 'Administrator session ended' : 'Admin access required'}</h1><p>{expired ? 'Sign in again to reopen this workspace.' : 'The server denied administration access. No cached admin records are displayed.'}</p><Link to={expired ? `/login?next=${encodeURIComponent(location.pathname)}` : '/'} onClick={() => { if (expired) { identity.clear(); onSessionExpired?.() } }}>{expired ? 'Sign in again' : 'Return home'}</Link></main>
  return <div className={s.shell} data-collapsed={collapsed}><a className={s.skip} href="#admin-content">Skip to admin content</a><aside className={s.sidebar}><AdminSidebar collapsed={collapsed} /></aside><div className={s.workspace}><AdminTopbar account={account} collapsed={collapsed} toggle={() => setCollapsed(value => !value)} openMobile={() => setDrawerKey(location.key)} openSearch={() => setSearchKey(location.key)} openNotifications={() => setNotificationKey(location.key)} /><div id="admin-content" className={s.content} tabIndex={-1}>{children}</div></div><Drawer open={drawerKey === location.key} onOpenChange={open => { if (!open) setDrawerKey(null) }} title="Administration"><AdminSidebar close={() => setDrawerKey(null)} /></Drawer>{searchKey === location.key && <AdminSearch open onClose={() => setSearchKey(null)} />}<Dialog open={notificationKey === location.key} onOpenChange={open => { if (!open) setNotificationKey(null) }} title="Admin notifications"><p>System notification and audit feeds are not exposed by the current backend. No unread count is available.</p><Link to="/admin/media" onClick={() => setNotificationKey(null)}>Inspect media processing</Link></Dialog></div>
}
export function AdminShell({ children, account, onSessionExpired }: { children: ReactNode; account: Account | null; onSessionExpired?: () => void }) {
  const location = useLocation()
  if (account?.role !== 'ADMIN') return <main className={s.denied}><h1>Admin access required</h1><p>{account ? 'This account does not have permission to access administration.' : 'Sign in with an administrator account to continue.'}</p><Link to={account ? '/' : `/login?next=${encodeURIComponent(location.pathname + location.search)}`}>{account ? 'Return home' : 'Sign in'}</Link></main>
  return <AdminDataProvider key={account.id}><AdminWorkspace account={account} onSessionExpired={onSessionExpired}>{children}</AdminWorkspace></AdminDataProvider>
}
