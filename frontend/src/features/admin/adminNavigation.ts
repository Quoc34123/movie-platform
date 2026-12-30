import { BarChart3, CircleDollarSign, CreditCard, Film, FileVideo, Gauge, Layers, Settings, Tags, Tv, Users } from 'lucide-react'
export const adminNavigation = [
  { path: '/admin', label: 'Dashboard', icon: Gauge },
  { path: '/admin/movies', label: 'Movies', icon: Film },
  { path: '/admin/tv', label: 'TV Series', icon: Tv },
  { path: '/admin/episodes', label: 'Seasons and Episodes', icon: Layers },
  { path: '/admin/genres', label: 'Genres', icon: Tags },
  { path: '/admin/media', label: 'Media Library', icon: FileVideo },
  { path: '/admin/users', label: 'Users', icon: Users },
  { path: '/admin/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { path: '/admin/transactions', label: 'Transactions', icon: CircleDollarSign },
  { path: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  { path: '/admin/settings', label: 'Settings', icon: Settings },
]
export function adminRouteTitle(pathname: string) {
  if (pathname === '/admin/uploads') return 'Upload studio'
  if (pathname === '/admin/movies/import') return 'Import from TMDB'
  if (pathname === '/admin/tv/import') return 'Import series from TMDB'
  if (pathname === '/admin/movies/new') return 'Create movie'
  if (/^\/admin\/movies\/[^/]+\/edit$/.test(pathname)) return 'Edit movie'
  if (/^\/admin\/movies\/[^/]+$/.test(pathname)) return 'Movie details'
  return adminNavigation.find(item => item.path === pathname)?.label || 'Page not found'
}
