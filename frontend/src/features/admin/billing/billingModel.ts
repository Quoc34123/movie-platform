import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { UUID_PATTERN } from '../../../services/media'
export const subscriptionStates = ['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'incomplete_expired', 'canceled', 'paused', 'unsupported', 'free']
export const timeLabel = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Unavailable'
export function useBillingFilters() {
  const [params, setParams] = useSearchParams(), q = Array.from(params.get('q') || '').slice(0, 100).join(''), [debounced, setDebounced] = useState(q.trim())
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(q.trim()), 300); return () => window.clearTimeout(timer) }, [q])
  const before = UUID_PATTERN.test(params.get('before') || '') ? params.get('before')! : '', status = subscriptionStates.includes(params.get('status') || '') ? params.get('status')! : '', from = params.get('from') || '', to = params.get('to') || ''
  function change(values: Record<string, string>) { const next = new URLSearchParams(params); next.delete('before'); for (const [key, value] of Object.entries(values)) if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: Object.hasOwn(values, 'q') }) }
  return { q, debounced, before, status, from, to, change, clear: () => setParams({}), waiting: q.trim() !== debounced }
}
export function pageRangeError(from: string, to: string, paired = false) {
  if (paired && !!from !== !!to) return 'Choose both dates, or clear both for the default range.'
  if ([from, to].some(value => value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value))) return 'Choose valid dates.'
  if (from && to && (from > to || (Date.parse(to) - Date.parse(from)) / 86400000 > 365)) return 'Choose an ordered date range of at most 366 days.'
  return ''
}
