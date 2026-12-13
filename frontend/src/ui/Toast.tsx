import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './controls'
import type { Tone } from './tokens'
import s from './ui.module.css'

export interface ToastProps { title: string; description?: string; tone?: Tone; onDismiss: () => void }
/** Persistent until dismissed so timed messages never interrupt reading. */
export function Toast({ title, description, tone = 'neutral', onDismiss }: ToastProps) {
  return <div className={s.toast} data-tone={tone} role={tone === 'error' ? 'alert' : 'status'} aria-atomic="true"><div><strong>{title}</strong>{description && <p>{description}</p>}</div><IconButton label={`Dismiss ${title}`} variant="ghost" onClick={onDismiss}><X size={16} /></IconButton></div>
}
export function ToastRegion({ children }: { children: ReactNode }) { return <section className={s.toastRegion} aria-label="Notifications">{children}</section> }
/** Optional document title announcement for a routed showcase. */
export function ShowcaseTitle() { useEffect(() => { const previous = document.title; document.title = 'Design system · Movie Platform'; return () => { document.title = previous } }, []); return null }
