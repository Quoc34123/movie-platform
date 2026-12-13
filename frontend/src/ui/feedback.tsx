import { useState, type CSSProperties, type ReactNode } from 'react'
import { AlertCircle, Film, LoaderCircle } from 'lucide-react'
import { Button } from './controls'
import s from './ui.module.css'

export function Skeleton({ width = '100%', height = '1rem', label = 'Loading content', className = '' }: { width?: CSSProperties['width']; height?: CSSProperties['height']; label?: string; className?: string }) { return <span role="status" aria-label={label} className={`${s.skeleton} ${className}`} style={{ width, height }} /> }
export function Spinner({ label = 'Loading' }: { label?: string }) { return <span role="status" className={s.row}><LoaderCircle size={20} className={s.spin} aria-hidden="true" /><span className={s.srOnly}>{label}</span></span> }
export function ProgressBar({ value, max = 100, label }: { value: number; max?: number; label: string }) {
  const maximum = Number.isFinite(max) && max > 0 ? max : 100
  const current = Math.max(0, Math.min(maximum, Number.isFinite(value) ? value : 0))
  return <div className={s.field}><span>{label} <span className={s.muted}>{Math.round(current / maximum * 100)}%</span></span><div className={s.progress} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={maximum} aria-valuenow={current}><span style={{ width: `${current / maximum * 100}%` }} /></div></div>
}
export function Avatar({ name, src, size = 'md' }: { name: string; src?: string; size?: 'sm' | 'md' | 'lg' }) {
  const [failedSrc, setFailedSrc] = useState<string>()
  return <span className={s.avatar} data-size={size} role="img" aria-label={name}>{src && failedSrc !== src ? <img src={src} alt="" onError={() => setFailedSrc(src)} width="64" height="64" loading="lazy" /> : name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?'}</span>
}
export function EmptyState({ title, description, action, icon = <Film aria-hidden="true" /> }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) { return <div className={s.state}>{icon}<h2>{title}</h2>{description && <p>{description}</p>}{action}</div> }
export function ErrorState({ title = 'Something went wrong', description = 'Please try again.', onRetry }: { title?: string; description?: string; onRetry?: () => void }) { return <div role="alert"><EmptyState title={title} description={description} icon={<AlertCircle aria-hidden="true" /> } action={onRetry && <Button onClick={onRetry} variant="secondary">Try again</Button>} /></div> }
export function Pagination({ page, totalPages, onPageChange, disabled = false }: { page: number; totalPages: number; onPageChange: (page: number) => void; disabled?: boolean }) {
  const total = Math.max(1, Math.floor(totalPages) || 1); const current = Math.max(1, Math.min(total, Math.floor(page) || 1))
  return <nav className={s.row} aria-label="Pagination"><Button variant="secondary" disabled={disabled || current === 1} aria-label="Previous page" onClick={() => onPageChange(current - 1)}>Previous</Button><span aria-live="polite">Page {current} of {total}</span><Button variant="secondary" disabled={disabled || current === total} aria-label="Next page" onClick={() => onPageChange(current + 1)}>Next</Button></nav>
}
