import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, EmptyState, ErrorState, Input, Skeleton } from '../../../ui'
import { identity } from '../../../services/identity'
import { UUID_PATTERN } from '../../../services/media'
import type { Genre } from '../../../services/catalog'
import { useAdminData } from '../useAdminData'
import { AdminPageHeader, DataTable } from '../AdminComponents'
import { useAdminResource } from '../content/useAdminResource'
import { GenreDelete, GenreEditor } from './GenreDialogs'
import s from './Management.module.css'
export function GenreManager() {
  const [params, setParams] = useSearchParams(), [query, setQuery] = useState(''), [dialog, setDialog] = useState<{ action: 'create' | 'edit' | 'delete'; genre?: Genre } | null>(null)
  const after = UUID_PATTERN.test(params.get('after') || '') ? params.get('after')! : '', { refresh } = useAdminData()
  const read = useCallback(async (signal: AbortSignal) => {
    const page = await identity.adminGenrePage(after, signal)
    const counts: Record<string, number> = {}
    for (let offset = 0; offset < page.items.length; offset += 4) {
      signal.throwIfAborted()
      await Promise.all(page.items.slice(offset, offset + 4).map(async genre => { const usage = await identity.adminGenreUsage(genre.id, signal); if (usage.name !== genre.name) throw new Error('Genre changed during read'); counts[genre.id] = usage.associatedContentCount }))
    }
    return { ...page, counts }
  }, [after])
  const resource = useAdminResource(`genres:${after}`, read)
  const items = (resource.data?.items || []).filter(genre => genre.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  function changed() { resource.reload(); refresh() }
  function page(cursor: string) { setQuery(''); setParams(cursor ? { after: cursor } : {}) }
  return <main><AdminPageHeader title="Genres" description="Maintain the catalog taxonomy and inspect movie assignments." actions={<><Button variant="secondary" disabled={resource.loading} onClick={resource.reload}>Refresh genres</Button><Button onClick={() => setDialog({ action: 'create' })}>Create genre</Button></>} />
    <section className={s.notice}><Badge>Catalog taxonomy</Badge><p>The catalog stores genre names and references. Slug and description fields are unavailable. Counts include published and draft movie assignments at the time of each read.</p></section>
    <div className={s.toolbar}><Input label="Search genres on this page" type="search" value={query} maxLength={60} placeholder="Filter this server page by name" onChange={event => setQuery(event.target.value)} /><span className={s.muted}>{items.length} matching genres on this page</span></div>
    {resource.loading ? <Skeleton height="20rem" /> : resource.error ? <ErrorState title="Genres unavailable" description={resource.error} onRetry={resource.reload} /> : !items.length ? <EmptyState title="No matching genres" description="Clear the page search, browse another page or create a genre." /> : <section className={s.panel}><DataTable key={`${after}:${query}`} caption="Genre catalog, alphabetical server pages; sorting applies to this page" rows={items} rowKey={genre => genre.id} pageSize={20} columns={[
      { id: 'name', label: 'Genre name', render: genre => <strong>{genre.name}</strong>, sortValue: genre => genre.name },
      { id: 'count', label: 'Associated movies', render: genre => resource.data!.counts[genre.id], sortValue: genre => resource.data!.counts[genre.id] },
      { id: 'reference', label: 'Reference', render: genre => <code className={s.reference}>{genre.id}</code> },
      { id: 'actions', label: 'Actions', render: genre => <div className={s.actions}><Button variant="ghost" aria-label={`Edit ${genre.name}`} onClick={() => setDialog({ action: 'edit', genre })}>Edit</Button><Button variant="ghost" aria-label={`Delete ${genre.name}`} onClick={() => setDialog({ action: 'delete', genre })}>Delete</Button></div> },
    ]} /></section>}
    <nav className={s.pagination} aria-label="Genre pagination"><Button variant="secondary" disabled={resource.loading || !after} onClick={() => page('')}>First page</Button><Button variant="secondary" disabled={resource.loading || !resource.data?.nextCursor} onClick={() => page(resource.data!.nextCursor!)}>Next page</Button></nav>
    {dialog?.action === 'delete' && dialog.genre ? <GenreDelete genre={dialog.genre} close={() => setDialog(null)} changed={changed} /> : dialog && <GenreEditor genre={dialog.genre} close={() => setDialog(null)} changed={changed} />}
  </main>
}
