import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './controls'
import { ConfirmActions } from './navigation'
import s from './ui.module.css'

export interface DialogProps { className?: string; open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children?: ReactNode; initialFocusRef?: { readonly current: HTMLElement | null }; closeDisabled?: boolean }
export function Dialog({ open, onOpenChange, title, description, children, initialFocusRef, closeDisabled = false, drawer = false, className = '' }: DialogProps & { drawer?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null); const id = useId(); const callback = useRef(onOpenChange)
  useEffect(() => { callback.current = onOpenChange }, [onOpenChange])
  useEffect(() => {
    const element = dialog.current; if (!element) return
    if (!open) { if (element.open) element.close(); return }
    const previous = document.activeElement as HTMLElement | null
    element.showModal(); (initialFocusRef?.current || element.querySelector<HTMLElement>('[data-autofocus]'))?.focus()
    const oldOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { element.close(); document.body.style.overflow = oldOverflow; if (previous?.isConnected) previous.focus() }
  }, [open, initialFocusRef])
  return <dialog ref={dialog} tabIndex={-1} inert={!open} aria-hidden={open ? undefined : true} className={`${s.dialog} ${drawer ? s.drawer : ''} ${className}`} aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-description` : undefined} onKeyDown={event => {
    if (event.key !== 'Tab') return
    const nodes = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')).filter(node => node.getClientRects().length > 0)
    const first = nodes[0], last = nodes.at(-1)
    if (!first) { event.preventDefault(); event.currentTarget.focus() }
    else if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }} onCancel={event => { event.preventDefault(); if (!closeDisabled) callback.current(false) }} onClick={event => { if (event.target === event.currentTarget && !closeDisabled) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) callback.current(false) } }}><header className={s.dialogHeader}><h2 id={`${id}-title`}>{title}</h2><IconButton label="Close dialog" variant="ghost" disabled={closeDisabled} onClick={() => onOpenChange(false)}><X size={20} /></IconButton></header>{description && <p id={`${id}-description`} className={s.muted}>{description}</p>}{children}</dialog>
}
export function Drawer(props: DialogProps) { return <Dialog {...props} drawer /> }
export function ConfirmDialog({ onConfirm, confirmLabel, loading = false, ...props }: Omit<DialogProps, 'children'> & { onConfirm: () => void; confirmLabel?: string; loading?: boolean }) { return <Dialog {...props} closeDisabled={loading}><ConfirmActions loading={loading} confirmLabel={confirmLabel} onCancel={() => props.onOpenChange(false)} onConfirm={onConfirm} /></Dialog> }
