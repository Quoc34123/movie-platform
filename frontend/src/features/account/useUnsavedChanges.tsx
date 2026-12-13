import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ConfirmDialog } from '../../ui'
import { subscribeAccountHistory } from './accountHistoryEvents'
import { beforeApplicationNavigation } from '../../layouts/guardedNavigation'

/** BrowserRouter-compatible guard for user navigation; never stores drafts or passwords. */
export function useUnsavedChanges() {
  const [dirty, updateDirty] = useState(false)
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState<null | (() => void)>(null)
  const isDirty = useRef(dirty)
  const index = useRef<number | undefined>(window.history.state?.idx)
  const restoring = useRef(false)
  const location = useLocation(), navigate = useNavigate()
  const setDirty = useCallback((value: boolean) => { isDirty.current = value; updateDirty(value) }, [])
  useLayoutEffect(() => { index.current = window.history.state?.idx }, [location.key])
  const request = useCallback((action: () => void) => { if (isDirty.current) setPending(() => action); else action() }, [])
  useEffect(() => {
    function unload(event: BeforeUnloadEvent) { if (isDirty.current) { event.preventDefault(); event.returnValue = '' } }
    function applicationNavigation(event: Event) {
      if (!isDirty.current) return
      event.preventDefault()
      const proceed = (event as CustomEvent<() => void>).detail
      setPending(() => proceed)
    }
    function click(event: MouseEvent) {
      if (!isDirty.current || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return
      const url = new URL(anchor.href)
      if (!['http:', 'https:'].includes(url.protocol) || url.href === window.location.href) return
      if (url.origin === window.location.origin && url.pathname === window.location.pathname && url.search === window.location.search && url.hash) {
        // Keep skip links usable without adding an unmanaged hash-history entry.
        event.preventDefault(); event.stopPropagation()
        const target = document.getElementById(decodeURIComponent(url.hash.slice(1)))
        target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'start' })
        return
      }
      event.preventDefault(); event.stopPropagation()
      setPending(() => () => { if (url.origin === window.location.origin) navigate(url.pathname + url.search + url.hash); else window.location.assign(url.href) })
    }
    function pop(event: PopStateEvent) {
      if (restoring.current) { restoring.current = false; event.stopImmediatePropagation(); return }
      const target = event.state?.idx
      if (!isDirty.current || typeof target !== 'number' || typeof index.current !== 'number' || target === index.current) return
      event.stopImmediatePropagation()
      const delta = index.current - target
      restoring.current = true
      window.history.go(delta)
      setPending(() => () => window.history.go(-delta))
    }
    window.addEventListener('beforeunload', unload)
    window.addEventListener(beforeApplicationNavigation, applicationNavigation)
    document.addEventListener('click', click, true)
    const unsubscribe = subscribeAccountHistory(pop)
    return () => { window.removeEventListener('beforeunload', unload); window.removeEventListener(beforeApplicationNavigation, applicationNavigation); document.removeEventListener('click', click, true); unsubscribe() }
  }, [navigate])
  const dialog = <ConfirmDialog open={!!pending} onOpenChange={open => { if (!open) setPending(null) }} title="Discard unsaved changes?" description="Unsaved edits will be discarded. Changes already submitted may still be saved. Stay here to keep editing, or discard your edits to continue." confirmLabel="Discard changes" onConfirm={() => { const action = pending; isDirty.current = false; setDirty(false); setRevision(value => value + 1); setPending(null); action?.() }} />
  return { dirty, setDirty, revision, request, dialog }
}
