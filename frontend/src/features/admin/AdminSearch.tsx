import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Dialog, Input } from '../../ui'
import { adminNavigation } from './adminNavigation'
import { useAdminData } from './useAdminData'
import s from './Admin.module.css'

export function AdminSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const { snapshot, loading, error, ensureSnapshot } = useAdminData()
  useEffect(() => { if (open) ensureSnapshot?.() }, [open, ensureSnapshot])
  const search = query.trim().toLocaleLowerCase()
  const pages = adminNavigation.filter(item => item.label.toLocaleLowerCase().includes(search))
  const movies = search ? snapshot?.movies.filter(movie => movie.title.toLocaleLowerCase().includes(search)).slice(0, 8) || [] : []
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose() }} title="Search administration" description="Find a workspace or search titles in the loaded admin catalog. Tab through results; Escape closes search."><Input data-autofocus label="Admin search" type="search" value={query} maxLength={200} onChange={event => setQuery(event.target.value)} placeholder="Movies, genres, a movie title…" /><div className={s.searchResults}><h3>Workspaces</h3>{pages.map(item => <Link key={item.path} to={item.path} onClick={onClose}><item.icon size={18} aria-hidden="true" />{item.label}</Link>)}{search && <><h3>Catalog titles</h3>{loading ? <p role="status">Loading admin catalog…</p> : error ? <p role="status">Catalog search unavailable. Open Movies to retry.</p> : movies.length ? movies.map(movie => <Link key={movie.id} to={`/admin/movies/${movie.id}`} onClick={onClose}>{movie.title}<small>{movie.published ? 'Published' : 'Draft'}</small></Link>) : <p>No matching titles in the loaded catalog.</p>}{snapshot && !snapshot.moviesComplete && <p>Search covers the first {snapshot.movies.length} loaded records.</p>}</>}</div></Dialog>
}
