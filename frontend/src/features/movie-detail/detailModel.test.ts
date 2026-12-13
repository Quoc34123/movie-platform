import { expect, it } from 'vitest'
import { movieAccess, resumeAvailable } from './detailModel'
import type { Account } from '../../services/identity'
const account: Account = { id: 'a', email: 'a@example.test', role: 'VIEWER', emailVerified: true, profiles: [{ id: 'p', name: 'Main' }] }
it('requires verified identity, an owned profile and confirmed Premium for full playback', () => {
  expect(movieAccess(null, undefined, true)).toBe('signin')
  expect(movieAccess({ ...account, emailVerified: false }, 'p', true)).toBe('verify')
  expect(movieAccess(account, undefined, true)).toBe('profile')
  expect(movieAccess(account, 'p', undefined)).toBe('checking')
  expect(movieAccess(account, 'p', undefined, true)).toBe('unavailable')
  expect(movieAccess(account, 'p', false)).toBe('upgrade')
  expect(movieAccess(account, 'p', true)).toBe('allowed')
})
it('resumes only an unfinished position within the film duration', () => {
  const progress = { movieId: 'm', sessionId: 's', writeEpoch: 'e', positionSeconds: 60, durationSeconds: 120, completed: false, updatedAt: '' }
  expect(resumeAvailable(progress)).toBe(true)
  expect(resumeAvailable({ ...progress, completed: true })).toBe(false)
  expect(resumeAvailable({ ...progress, positionSeconds: 120 })).toBe(false)
})
