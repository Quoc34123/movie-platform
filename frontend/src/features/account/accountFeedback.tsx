import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../services/identity'
import { useAccountSession } from './accountSession'

export function accountError(failure: unknown) {
  if (failure instanceof ApiError) {
    if (failure.status === 401) return 'Your session has ended. Sign in again to continue.'
    if (failure.status === 429) return 'Too many attempts. Please wait a minute and try again.'
    if (failure.status === 503) return 'The service is temporarily unavailable. Please try again.'
    return failure.message
  }
  return 'Could not connect. Check your connection and try again.'
}
export function useAccountAction() {
  const pending = useRef(false)
  const mounted = useRef(true), expired = useAccountSession()
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  async function run(work: () => Promise<void>, successMessage?: string) {
    if (pending.current) return
    pending.current = true; setBusy(true); setError(''); setSuccess('')
    try { await work(); if (mounted.current && successMessage) setSuccess(successMessage) }
    catch (failure) { if (mounted.current) { if (failure instanceof ApiError && failure.status === 401 && expired) expired(); else setError(accountError(failure)) } }
    finally { pending.current = false; if (mounted.current) setBusy(false) }
  }
  return { busy, error, success, setError, setSuccess, run }
}
