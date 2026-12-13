import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, X } from 'lucide-react'
import { Button, Select, Skeleton } from '../../ui'
import { Artwork, HomeMovieCard, HomeRail } from '../home/HomeRail'
import type { GenreArtwork } from '../home/homeModel'
import { filterKeys, sorts, type DiscoveryMovie, type FilterKey, type Filters, type Sort } from './discoveryModel'
import s from './Discovery.module.css'

export const MovieCard = HomeMovieCard
export const MovieCarousel = HomeRail
export function MovieGrid({ children, view, loading }: { children: ReactNode; view: 'grid' | 'list'; loading?: boolean }) { return <div className={view === 'list' ? s.list : s.grid} aria-label="Catalog results" aria-busy={loading || undefined}>{children}{loading && Array.from({ length: 8 }, (_, index) => <div className={s.skeleton} key={index}><Skeleton height="100%" label="Loading film" /></div>)}</div> }
export function GenreCard({ genre, preview }: { genre: GenreArtwork; preview: boolean }) { const [params] = useSearchParams(); const next = new URLSearchParams(params); next.set('genre', genre.id); if (preview) next.set('preview', 'cinema'); return <Link className={s.genreCard} to={`/genres?${next}`}><Artwork src={genre.artwork} title={genre.name} /><span className={s.genreShade} /><strong>{genre.name}</strong><ArrowUpRight size={20} aria-hidden="true" /></Link> }
const labels: Record<FilterKey, string> = { genre: 'Genre', year: 'Release year', country: 'Country', language: 'Language', rating: 'Rating', type: 'Content type', popularity: 'Popularity' }
const allLabels: Record<FilterKey, string> = { genre: 'All genres', year: 'All years', country: 'All countries', language: 'All languages', rating: 'Any rating', type: 'All content', popularity: 'Any popularity' }
export function ContentFilter({ filters, update, genres, items, demo, fixedType }: { filters: Filters; update: (key: FilterKey, value: string) => void; genres: GenreArtwork[]; items: DiscoveryMovie[]; demo: boolean; fixedType?: string }) {
  const values = (key: 'country' | 'language') => [...new Set(items.map(movie => movie[key]).filter((value): value is string => !!value))].sort().map(value => [value, value])
  const options: Record<FilterKey, string[][]> = {
    genre: genres.map(genre => [genre.id, genre.name]), year: [...new Set(items.map(movie => movie.releaseYear).filter((year): year is number => year !== null))].sort((a, b) => b - a).map(year => [String(year), String(year)]),
    country: values('country'), language: values('language'), rating: [['9', '9+'], ['8', '8+'], ['7', '7+'], ['6', '6+']], type: [['movie', 'Movies'], ['series', 'TV series']], popularity: [['90', '90+ / 100'], ['75', '75+ / 100'], ['50', '50+ / 100']],
  }
  return <div className={s.filterFields}>{filterKeys.map(key => {
    const unavailable = !demo && ['country', 'language', 'rating', 'popularity'].includes(key)
    const value = key === 'type' && fixedType ? fixedType : filters[key]
    return <Select key={key} label={labels[key]} value={value} disabled={unavailable || (key === 'type' && !!fixedType)} hint={unavailable ? 'Not supplied by the catalog API' : key === 'year' ? 'Years in loaded results' : key === 'type' && fixedType ? 'Selected by this page' : undefined} onChange={event => update(key, event.target.value)}><option value="">{allLabels[key]}</option>{value && !options[key].some(option => option[0] === value) && <option value={value}>{value} (unavailable)</option>}{options[key].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
  })}</div>
}
export function SortDropdown({ value, onChange, demo }: { value: Sort; onChange: (value: string) => void; demo: boolean }) { return <Select label="Sort by" value={value} onChange={event => onChange(event.target.value)}>{Object.entries(sorts).map(([key, label]) => <option key={key} value={key} disabled={!demo && ['popular', 'rating'].includes(key)}>{label}{!demo && ['popular', 'rating'].includes(key) ? ' — metadata unavailable' : ''}</option>)}</Select> }
export function ActiveFilterChips({ filters, genres, remove, clear }: { filters: Filters; genres: GenreArtwork[]; remove: (key: FilterKey) => void; clear: () => void }) {
  const active = filterKeys.filter(key => filters[key])
  return active.length ? <div className={s.chips} aria-label="Active filters">{active.map(key => <Button size="sm" variant="secondary" key={key} aria-label={`Remove ${labels[key]} filter`} onClick={() => remove(key)}>{labels[key]}: {key === 'genre' ? genres.find(genre => genre.id === filters.genre)?.name || filters.genre : filters[key]}<X size={14} aria-hidden="true" /></Button>)}<Button size="sm" variant="ghost" onClick={clear}>Clear all filters</Button></div> : null
}
