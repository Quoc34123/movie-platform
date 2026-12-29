import { useSyncExternalStore } from 'react'
import type { Account } from '../../services/identity'

const listeners = new Set<() => void>()
const fallback = new Map<string, string>()
const key = (accountId: string) => `movie:viewing-profile:${accountId}`
function read(accountId: string) {
  if (!accountId) return ''
  if (fallback.has(accountId)) return fallback.get(accountId)!
  try { return sessionStorage.getItem(key(accountId)) || '' } catch { return fallback.get(accountId) || '' }
}
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } }

/** Keep the viewing identity across navigation/reload, separately for each account and tab. */
export function useViewingProfile(account: Account | null, requestedId?: string | null) {
  const savedId = useSyncExternalStore(subscribe, () => read(account?.id || ''), () => '')
  const profile = account?.profiles.find(item => item.id === (requestedId ?? savedId)) || account?.profiles[0]
  function selectProfile(id: string) {
    if (!account?.profiles.some(item => item.id === id)) return
    try { sessionStorage.setItem(key(account.id), id); fallback.delete(account.id) } catch { fallback.set(account.id, id) }
    listeners.forEach(listener => listener())
  }
  return { profile, selectProfile }
}
