import { useEffect, useState } from 'react'

export interface HomeResource<T> { data?: T; loading: boolean; error: boolean; retry: () => void }
export function useHomeResource<T>(load: (signal: AbortSignal) => Promise<T>): HomeResource<T> {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ data?: T; loading: boolean; error: boolean }>({ loading: true, error: false })
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(data => { if (!controller.signal.aborted) setState({ data, loading: false, error: false }) })
      .catch(() => { if (!controller.signal.aborted) setState({ loading: false, error: true }) })
    return () => controller.abort()
  }, [load, attempt])
  return { ...state, retry: () => { setState({ loading: true, error: false }); setAttempt(value => value + 1) } }
}
