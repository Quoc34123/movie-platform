// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Account } from '../../services/identity'
import { useViewingProfile } from './useViewingProfile'

const account: Account = { id: 'selection-owner', email: 'a@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'main', name: 'Main' }, { id: 'family', name: 'Family' }] }
afterEach(() => { cleanup(); sessionStorage.clear(); vi.restoreAllMocks() })

it('shares an owned selection across consumers and restores it on remount', () => {
  const first = renderHook(() => useViewingProfile(account))
  const second = renderHook(() => useViewingProfile(account))
  act(() => first.result.current.selectProfile('family'))
  expect(second.result.current.profile?.id).toBe('family')
  first.unmount(); second.unmount()
  const restored = renderHook(() => useViewingProfile(account))
  expect(restored.result.current.profile?.id).toBe('family')
})

it('ignores unowned selections and falls back when the selected profile is deleted or account changes', () => {
  const view = renderHook(({ viewer }: { viewer: Account | null }) => useViewingProfile(viewer), { initialProps: { viewer: account as Account | null } })
  act(() => view.result.current.selectProfile('foreign'))
  expect(view.result.current.profile?.id).toBe('main')
  act(() => view.result.current.selectProfile('family'))
  view.rerender({ viewer: { ...account, profiles: [account.profiles[0]] } })
  expect(view.result.current.profile?.id).toBe('main')
  view.rerender({ viewer: { ...account, id: 'another-account' } })
  expect(view.result.current.profile?.id).toBe('main')
  view.rerender({ viewer: null })
  expect(view.result.current.profile).toBeUndefined()
})

it('honors an explicit owned deep link without losing the saved default', () => {
  const view = renderHook(({ requested }: { requested: string | null }) => useViewingProfile(account, requested), { initialProps: { requested: null as string | null } })
  act(() => view.result.current.selectProfile('family'))
  view.rerender({ requested: 'main' })
  expect(view.result.current.profile?.id).toBe('main')
  view.rerender({ requested: null })
  expect(view.result.current.profile?.id).toBe('family')
})

it('keeps selection usable when browser storage is blocked', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked') })
  const view = renderHook(() => useViewingProfile({ ...account, id: 'storage-blocked' }))
  act(() => view.result.current.selectProfile('family'))
  expect(view.result.current.profile?.id).toBe('family')
})

it('keeps an in-memory selection if storage can be read but is full', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota exceeded') })
  const view = renderHook(() => useViewingProfile({ ...account, id: 'storage-full' }))
  act(() => view.result.current.selectProfile('family'))
  expect(view.result.current.profile?.id).toBe('family')
})
