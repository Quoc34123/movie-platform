import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Dialog } from '../../../ui'
import { identity } from '../../../services/identity'
import type { AdminMovie } from '../../../services/admin'
import { useAdminData } from '../useAdminData'
import { ambiguousWrite, contentError, inputFrom } from './movieModel'
import s from './Content.module.css'
export function MovieActions({ movie, onChanged, onDeleted }: { movie: AdminMovie; onChanged: () => void; onDeleted?: () => void }) {
  const navigate = useNavigate(), admin = useAdminData()
  const [action, setAction] = useState<'publish' | 'unpublish' | 'delete' | null>(null)
  const [menu, setMenu] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const pending = useRef(false), mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function confirm() {
    if (pending.current || !action || uncertain) return
    pending.current = true; setBusy(true); setError('')
    let writing = false
    try {
      if (action === 'delete') { writing = true; await identity.adminDeleteMovie(movie.id) }
      else {
        const fresh = await identity.adminMovie(movie.id)
        if (!mounted.current) return
        const published = action === 'publish'
        if (fresh.published !== published) { writing = true; await identity.adminReplaceMovie(movie.id, { ...inputFrom(fresh), published }) }
      }
      admin.refresh()
      if (mounted.current) { setAction(null); if (action === 'delete') (onDeleted || onChanged)(); else onChanged() }
    } catch (failure) { if (mounted.current) { setUncertain(writing && ambiguousWrite(failure)); setError(contentError(failure)); admin.reportFailure(failure) } }
    finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  function choose(value: 'publish' | 'unpublish' | 'delete') { setMenu(false); setError(''); setUncertain(false); setAction(value) }
  return <><Button variant="ghost" aria-label={`Actions for ${movie.title}`} aria-haspopup="dialog" onClick={() => setMenu(true)}>Actions</Button><Dialog open={menu} onOpenChange={setMenu} title={`Actions for ${movie.title}`}><div className={s.actionMenu}><Button variant="secondary" onClick={() => { setMenu(false); navigate(`/admin/movies/${movie.id}`) }}>View</Button><Button variant="secondary" onClick={() => { setMenu(false); navigate(`/admin/movies/${movie.id}/edit`) }}>Edit</Button><Button variant="secondary" onClick={() => choose(movie.published ? 'unpublish' : 'publish')}>{movie.published ? 'Unpublish' : 'Publish'}</Button><Button variant="secondary" onClick={() => { setMenu(false); navigate(`/admin/uploads?movieId=${encodeURIComponent(movie.id)}${movie.contentType === 'SERIES' ? '&kind=TRAILER' : ''}`) }}>{movie.contentType === 'SERIES' ? 'Upload series trailer' : 'Upload video'}</Button><Button variant="danger" onClick={() => choose('delete')}>Delete</Button></div></Dialog><Dialog open={action !== null} closeDisabled={busy} onOpenChange={open => { if (!open && !busy) { setAction(null); setError('') } }} title={`${action === 'delete' ? 'Delete' : action === 'unpublish' ? 'Unpublish' : 'Publish'} “${movie.title}”?`} description={action === 'delete' ? 'Permanently delete this catalog entry. This cannot be undone. Media-file cleanup and archiving are not provided by this operation.' : action === 'unpublish' ? 'Remove this movie from the public catalog. This does not delete its media.' : 'Make this movie visible in the public catalog. Publication does not confirm a ready video source or grant playback access.'}>{error && <p className={s.error} role="alert">{error}</p>}<div className={s.formActions}><Button variant="secondary" disabled={busy} onClick={() => setAction(null)}>Cancel</Button><Button variant={action === 'delete' ? 'danger' : 'primary'} disabled={uncertain} loading={busy} onClick={() => void confirm()}>{action === 'delete' ? 'Delete permanently' : action === 'unpublish' ? 'Unpublish movie' : 'Publish movie'}</Button>{uncertain && <Button variant="secondary" onClick={() => { setAction(null); onChanged() }}>Reload record or page</Button>}</div></Dialog></>
}
