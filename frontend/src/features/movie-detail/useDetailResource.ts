import { useEffect, useState } from 'react'
export function useDetailResource<T>(key: string, load: ((signal: AbortSignal) => Promise<T>) | null, refreshOnFocus = false) {
  const [attempt, setAttempt] = useState(0); const current = `${key}:${attempt}`
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown }>({ key: '' })
  useEffect(() => {
    if (!load) return
    const request = new AbortController()
    void load(request.signal).then(data => { if (!request.signal.aborted) setState({ key: current, data }) }).catch(error => { if (!request.signal.aborted) setState({ key: current, error }) })
    return () => request.abort()
  }, [current, load])
  useEffect(() => { if (!refreshOnFocus) return; const refresh = () => setAttempt(value => value + 1); window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh) }, [refreshOnFocus])
  const data = state.key === current ? state.data : undefined
  const error = state.key === current ? state.error : undefined
  return { data, error, loading: !!load && state.key !== current, retry: () => setAttempt(value => value + 1) }
}
