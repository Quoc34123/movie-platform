import { expect, it } from 'vitest'
import { passwordError, safeDestination, nameError } from './authModel'

it('accepts internal destinations and rejects redirects and auth loops', () => {
  expect(safeDestination('/watch/film?profile=main')).toBe('/watch/film?profile=main')
  expect(safeDestination('/LOGIN')).toBe('/profiles')
  expect(safeDestination('/%6cogin')).toBe('/profiles')
  for (const value of ['https://evil.test', '//evil.test', '/\\evil.test', '/login?next=/login', '/reset#token=secret', '/%2f%2fevil.test', '/movies\n']) expect(safeDestination(value)).toBe('/profiles')
})
it('matches the backend Unicode and UTF-8 password limits', () => {
  expect(passwordError('long-password-42')).toBe('')
  expect(passwordError('short')).toMatch(/12/)
  expect(passwordError('界'.repeat(25))).toMatch(/72/)
  expect(passwordError('😀'.repeat(12))).toBe('')
  expect(passwordError('x'.repeat(12) + '\0')).not.toBe('')
})
it('validates the existing first profile name contract', () => {
  expect(nameError('  Viewer  ')).toBe('')
  expect(nameError(' ')).not.toBe('')
  expect(nameError('a'.repeat(51))).not.toBe('')
})
