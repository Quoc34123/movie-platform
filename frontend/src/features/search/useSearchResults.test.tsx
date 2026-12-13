// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { catalog, type Page, type Movie } from '../../services/catalog'
import { useSearchResults } from './useSearchResults'
const movie: Movie = { id: 'one', title: 'Signal', synopsis: '', releaseYear: 2026, genres: [], createdAt: '' }
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })
it('debounces fast input, suppresses short queries, aborts and ignores late results', async () => {
  vi.useFakeTimers()
  let old!: (page: Page<Movie>) => void
  const search = vi.spyOn(catalog, 'search').mockImplementation(query => query === 'old-signal' ? new Promise(resolve => { old = resolve }) : Promise.resolve({ items: [movie], nextCursor: null }))
  const { result, rerender } = renderHook(({ query }) => useSearchResults(query), { initialProps: { query: 'x' } })
  await act(async () => { await vi.advanceTimersByTimeAsync(400) }); expect(search).not.toHaveBeenCalled()
  rerender({ query: 'old' }); await act(async () => { await vi.advanceTimersByTimeAsync(100) }); rerender({ query: 'old-signal' })
  await act(async () => { await vi.advanceTimersByTimeAsync(300) }); expect(search).toHaveBeenCalledTimes(1)
  const signal = search.mock.calls[0][1]
  rerender({ query: 'new-signal' }); expect(signal.aborted).toBe(true)
  await act(async () => { await vi.advanceTimersByTimeAsync(300) }); expect(result.current.items).toEqual([movie])
  await act(async () => { old({ items: [{ ...movie, title: 'Stale' }], nextCursor: null }) }); expect(result.current.items[0].title).toBe('Signal')
})
it('retries page failures without losing records and deduplicates cursor pages', async () => {
  vi.useFakeTimers()
  const search = vi.spyOn(catalog, 'search').mockResolvedValueOnce({ items: [movie], nextCursor: 'next' }).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ items: [movie, { ...movie, id: 'two' }], nextCursor: null })
  const { result } = renderHook(() => useSearchResults('pagination-signal'))
  await act(async () => { await vi.advanceTimersByTimeAsync(300) })
  await act(async () => { await result.current.loadMore() }); expect(result.current.error).toBe(true); expect(result.current.items).toHaveLength(1)
  await act(async () => { result.current.retry() }); expect(result.current.items).toHaveLength(2)
  expect(search.mock.calls[2][2]).toBe('next')
})

it('expires search responses from the network timestamp even after cache hits', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-14T00:00:00Z'))
  const search = vi.spyOn(catalog, 'search').mockResolvedValue({ items: [movie], nextCursor: null })
  const first = renderHook(() => useSearchResults('fixed-expiry-signal'))
  await act(async () => { await vi.advanceTimersByTimeAsync(300) })
  first.unmount()
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
  const cached = renderHook(() => useSearchResults('fixed-expiry-signal'))
  await act(async () => { await vi.advanceTimersByTimeAsync(300) })
  expect(search).toHaveBeenCalledTimes(1)
  expect(cached.result.current.items).toEqual([movie])
  cached.unmount()
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
  renderHook(() => useSearchResults('fixed-expiry-signal'))
  await act(async () => { await vi.advanceTimersByTimeAsync(300) })
  expect(search).toHaveBeenCalledTimes(2)
})
