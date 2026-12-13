import { useEffect, useState } from 'react'
import { useAdminData } from '../useAdminData'
import { contentError } from './movieModel'
export function useAdminResource<T>(key: string, read: (signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0)
  const requestKey = `${key}:${revision}`
  const [result, setResult] = useState<{ key: string; data?: T; error?: string } | null>(null)
  const { reportFailure } = useAdminData()
  useEffect(() => {
    const controller = new AbortController()
    void read(controller.signal).then(data => { if (!controller.signal.aborted) setResult({ key: requestKey, data }) }).catch(failure => {
      if (!controller.signal.aborted) { setResult({ key: requestKey, error: contentError(failure) }); reportFailure(failure) }
    })
    return () => controller.abort()
  }, [requestKey, read, reportFailure])
  return { data: result?.key === requestKey ? result.data : undefined, error: result?.key === requestKey ? result.error : undefined, loading: result?.key !== requestKey, reload: () => setRevision(value => value + 1) }
}
