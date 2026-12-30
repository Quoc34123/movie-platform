import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUpRight, Clock3, Search } from 'lucide-react'
import { Button, Dialog, Input, Skeleton } from '../../ui'
import { catalog, type Movie } from '../../services/catalog'
import { Artwork } from '../home/HomeRail'
import { useHomeResource } from '../home/useHomeResource'
import { clearHistory, readHistory, rememberSearch, validQuery } from './searchModel'
import { useSearchResults } from './useSearchResults'
import { Highlight } from './SearchText'
import s from './Search.module.css'
import { requestApplicationNavigation } from '../../layouts/guardedNavigation'

type Suggestion = { key: string; text: string; movie?: Movie & { poster?: string; backdrop?: string } }
export function SearchOverlay({ scope, onClose }: { scope: string; onClose: () => void }) {
  const [query, setQuery] = useState(''); const [history, setHistory] = useState(() => readHistory(scope)); const [active, setActive] = useState(-1)
  const input = useRef<HTMLInputElement>(null); const navigate = useNavigate(); const id = useId()
  const search = useSearchResults(query)
  const suggestions = search.items.slice(0, 5)
  const recent = !query.trim() ? history : history.filter(item => item.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0, 3)
  const choices: Suggestion[] = [...recent.map(text => ({ key: `recent:${text}`, text })), ...suggestions.map(movie => ({ key: movie.id, text: movie.title, movie }))]
  const selected = choices[active]
  useEffect(() => { if (selected) document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' }) }, [id, active, selected])
  function submit(value: string) { if (!validQuery(value)) return; requestApplicationNavigation(() => { rememberSearch(scope, value); navigate(`/search?${new URLSearchParams({ q: value.trim() })}`); onClose() }) }
  function choose(index: number) {
    const option = choices[index]; if (!option) return
    if (option.movie) { requestApplicationNavigation(() => { rememberSearch(scope, query); navigate(`/movies/${encodeURIComponent(option.movie!.id)}`); onClose() }) }
    else submit(option.text)
  }
  function keys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(previous => choices.length ? (previous + (event.key === 'ArrowDown' ? 1 : previous < 0 ? 0 : -1) + choices.length) % choices.length : -1) }
    else if (event.key === 'Enter' && active >= 0 && selected) { event.preventDefault(); choose(active) }
    else if (event.key === 'Home' && active >= 0) { event.preventDefault(); setActive(0) }
    else if (event.key === 'End' && active >= 0) { event.preventDefault(); setActive(choices.length - 1) }
  }
  function form(event: FormEvent) { event.preventDefault(); submit(query) }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }} title="Find your next film" description="A title, a word, a world. Start with two characters." initialFocusRef={input} className={s.overlay}>
    <form role="search" className={s.searchForm} onSubmit={form}><div className={s.inputWrap}><Search size={24} aria-hidden="true" /><Input ref={input} label="Search films" type="search" role="combobox" autoComplete="off" autoCapitalize="none" spellCheck={false} value={query} maxLength={120} placeholder="What are you in the mood for?" aria-autocomplete="list" aria-expanded={choices.length > 0} aria-controls={`${id}-suggestions`} aria-activedescendant={selected ? `${id}-option-${active}` : undefined} onKeyDown={keys} onChange={event => { setQuery(event.target.value); setActive(-1) }} /></div><Button type="submit" disabled={!validQuery(query)}>Search collection<ArrowUpRight size={18} /></Button></form>
    <p className={s.keyboardHint}>↑ ↓ to explore suggestions · Enter to open · Esc to close</p>
    <div className={s.suggestionHeading}><h3>{query.trim() ? 'Suggestions' : 'Recent searches'}</h3>{history.length > 0 && <Button size="sm" variant="ghost" onClick={() => { clearHistory(scope); setHistory([]); setActive(-1) }}>Clear search history</Button>}</div>
    {!query.trim() && !history.length && <p className={s.muted}>Your searches will appear here. Saved only in this browser tab.</p>}
    <div role="listbox" id={`${id}-suggestions`} aria-label="Search suggestions">{choices.map((choice, index) => <div role="option" id={`${id}-option-${index}`} key={choice.key} aria-selected={active === index} className={s.option} onPointerMove={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>{choice.movie ? <><span className={s.thumbnail}><Artwork src={choice.movie.poster || choice.movie.backdrop} title={choice.text} /></span><div><strong><Highlight text={choice.text} query={query} /></strong><span>{choice.movie.releaseYear || 'Year unavailable'} · {choice.movie.genres.map(genre => genre.name).join(' · ') || (choice.movie.contentType === 'SERIES' ? 'TV series' : 'Movie')}</span></div></> : <><Clock3 size={18} aria-hidden="true" /><strong><Highlight text={choice.text} query={query} /></strong></>}<ArrowUpRight size={18} aria-hidden="true" /></div>)}</div>
    {search.loading && <div className={s.suggestionSkeleton} aria-label="Searching"><Skeleton height="4rem" /><Skeleton height="4rem" /><Skeleton height="4rem" /></div>}
    {search.error && <div className={s.inlineError} role="alert"><p>Could not load suggestions. You can retry or open the full search.</p><Button variant="secondary" size="sm" onClick={search.retry}>Try again</Button></div>}
    {search.valid && !search.loading && !search.error && !suggestions.length && <p className={s.muted}>No suggested films. Try a shorter title or another word.</p>}
    {query.trim().length === 1 && <p className={s.muted}>Type at least two characters to search.</p>}
    {!query.trim() && <CatalogSuggestions onChoose={submit} />}
  </Dialog>
}
function CatalogSuggestions({ onChoose }: { onChoose: (query: string) => void }) {
  const catalogFeed = useHomeResource(catalog.movies)
  return <section className={s.catalogSuggestions}><h3>Trending searches</h3><p className={s.muted}>Trending search data is not available yet.</p><h3>Explore the collection</h3>{catalogFeed.loading ? <Skeleton height="3rem" /> : catalogFeed.error ? <Button variant="secondary" size="sm" onClick={catalogFeed.retry}>Retry collection suggestions</Button> : catalogFeed.data?.items.length ? <div className={s.pills}>{catalogFeed.data.items.slice(0, 4).map(movie => <Button key={movie.id} size="sm" variant="secondary" onClick={() => onChoose(movie.title)}>{movie.title}<ArrowUpRight size={14} /></Button>)}</div> : <p className={s.muted}>Try a film title, genre word or a phrase from its story.</p>}</section>
}
