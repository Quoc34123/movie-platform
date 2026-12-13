import { useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/** Start a new billing route at its landmark; status refreshes never move focus or scroll. */
export function useBillingEntry() {
  const root = useRef<HTMLElement>(null)
  const location = useLocation()
  useLayoutEffect(() => {
    root.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [location.key])
  return root
}
