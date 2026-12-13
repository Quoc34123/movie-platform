import { cloneElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from './controls'
import s from './ui.module.css'

export interface TabItem { id: string; label: string; content: ReactNode; disabled?: boolean }
export function Tabs({ items, label, defaultValue, value, onValueChange }: { items: TabItem[]; label: string; defaultValue?: string; value?: string; onValueChange?: (id: string) => void }) {
  const base = useId(); const [internal, setInternal] = useState(defaultValue || items.find(item => !item.disabled)?.id)
  const selected = value ?? internal
  function choose(id: string) { setInternal(id); onValueChange?.(id) }
  function keys(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    const available = items.filter(item => !item.disabled); const index = available.findIndex(item => item.id === id)
    let next: number
    if (event.key === 'ArrowRight') next = (index + 1) % available.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + available.length) % available.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = available.length - 1
    else return
    event.preventDefault(); const item = available[next]; if (!item) return
    choose(item.id); document.getElementById(`${base}-tab-${item.id}`)?.focus()
  }
  return <div><div className={s.tabs} role="tablist" aria-label={label}>{items.map(item => <button key={item.id} id={`${base}-tab-${item.id}`} type="button" role="tab" aria-selected={selected === item.id} aria-controls={`${base}-panel-${item.id}`} tabIndex={selected === item.id ? 0 : -1} disabled={item.disabled} onClick={() => choose(item.id)} onKeyDown={event => keys(event, item.id)}>{item.label}</button>)}</div>{items.map(item => <div key={item.id} id={`${base}-panel-${item.id}`} role="tabpanel" aria-labelledby={`${base}-tab-${item.id}`} hidden={selected !== item.id} tabIndex={0} className={s.panel}>{item.content}</div>)}</div>
}
export function Accordion({ items }: { items: { id: string; title: string; content: ReactNode }[] }) { return <div className={s.accordion}>{items.map(item => <details key={item.id}><summary>{item.title}<ChevronDown aria-hidden="true" size={16} /></summary><div>{item.content}</div></details>)}</div> }

export interface DropdownItem { id: string; label: string; onSelect?: () => void; disabled?: boolean }
export function Dropdown({ label, items }: { label: string; items: DropdownItem[] }) {
  const [open, setOpen] = useState(false); const root = useRef<HTMLDivElement>(null); const trigger = useRef<HTMLButtonElement>(null); const menu = useRef<HTMLDivElement>(null); const id = useId()
  function close() { setOpen(false); trigger.current?.focus() }
  useEffect(() => { if (!open) return; menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside) }, [open])
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []); const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (event.key === 'Tab') { setOpen(false); return }
    let next: number | undefined
    if (event.key === 'ArrowDown') next = (index + 1) % buttons.length
    else if (event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = buttons.length - 1
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) next = buttons.findIndex(button => button.textContent?.toLowerCase().startsWith(event.key.toLowerCase()))
    if (next !== undefined && next >= 0) { event.preventDefault(); buttons[next]?.focus() }
  }
  return <div ref={root} className={s.dropdown}><button ref={trigger} className={s.button} data-variant="secondary" type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true) } }}>{label}<ChevronDown size={16} aria-hidden="true" /></button>{open && <div ref={menu} role="menu" aria-label={label} id={id} className={s.menu} onKeyDown={navigate}>{items.map(item => <button key={item.id} role="menuitem" type="button" tabIndex={-1} disabled={item.disabled} onClick={() => { close(); item.onSelect?.() }}>{item.label}</button>)}</div>}</div>
}
export function Tooltip({ content, children }: { content: string; children: ReactElement<{ 'aria-describedby'?: string }> }) {
  const id = useId(); const [dismissed, setDismissed] = useState(false)
  return <span className={s.tooltipRoot} data-dismissed={dismissed} onPointerEnter={() => setDismissed(false)} onFocus={() => setDismissed(false)} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setDismissed(true) } }}>{cloneElement(children, { 'aria-describedby': [children.props['aria-describedby'], id].filter(Boolean).join(' ') })}<span role="tooltip" id={id} className={s.tooltip}>{content}</span></span>
}
export function ConfirmActions({ loading, onCancel, onConfirm, confirmLabel = 'Confirm' }: { loading?: boolean; onCancel: () => void; onConfirm: () => void; confirmLabel?: string }) { return <div className={s.row}><Button variant="secondary" disabled={loading} onClick={onCancel}>Cancel</Button><Button variant="danger" loading={loading} onClick={onConfirm}>{confirmLabel}</Button></div> }
