import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ApiError } from '../../services/identity'
import { loadAdminSnapshot, type AdminSnapshot } from '../../services/admin'
import { AdminContext } from './useAdminData'
export function AdminDataProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [denied, setDenied] = useState(false), [expired, setExpired] = useState(false)
  const [revision, setRevision] = useState(0)
  const [requested, setRequested] = useState(false)
  const ensureSnapshot = useCallback(() => { setRequested(true) }, [])
  const reportFailure = useCallback((failure: unknown) => {
    if (failure instanceof ApiError && [401, 403].includes(failure.status)) {
      setSnapshot(null); setDenied(failure.status === 403); setExpired(failure.status === 401)
    }
  }, [])
  useEffect(() => {
    if (!requested) return
    const controller = new AbortController()
    void loadAdminSnapshot(controller.signal).then(value => { if (!controller.signal.aborted) setSnapshot(value) }).catch(failure => {
      if (controller.signal.aborted) return
      setSnapshot(null)
      setDenied(failure instanceof ApiError && failure.status === 403)
      setExpired(failure instanceof ApiError && failure.status === 401)
      setError('Could not load the administration catalog. No statistics have been estimated.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [revision, requested])
  function refresh() { if (!requested) return; setSnapshot(null); setLoading(true); setError(''); setDenied(false); setExpired(false); setRevision(value => value + 1) }
  return <AdminContext value={{ snapshot, loading: requested && loading, error, denied, expired, ensureSnapshot, refresh, reportFailure }}>{children}</AdminContext>
}
