// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { clearHistory, historyKey, matchParts, readHistory, rememberSearch, validQuery } from './searchModel'
afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks() })
it('stores bounded, deduplicated submitted history per account and clears it', () => {
  for (let i = 0; i < 12; i++) rememberSearch('one', `Film ${i}`)
  expect(rememberSearch('one', ' film 11 ')).toHaveLength(8)
  expect(readHistory('one')[0]).toBe('film 11')
  expect(readHistory('two')).toEqual([])
  clearHistory('one'); expect(readHistory('one')).toEqual([])
})
it('handles malformed and blocked storage without breaking search', () => {
  sessionStorage.setItem(historyKey('one'), '{bad'); expect(readHistory('one')).toEqual([])
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  expect(rememberSearch('one', 'Arrival')).toEqual(['Arrival'])
  expect(validQuery(' x ')).toBe(false); expect(validQuery('x'.repeat(121))).toBe(false)
})
it('highlights literal, case-insensitive repeated matches without interpreting HTML or regex', () => {
  expect(matchParts('Rain, rain.', 'rain').filter(part => part.match).map(part => part.text)).toEqual(['Rain', 'rain'])
  expect(matchParts('A [film] <script>', '[film]')).toEqual([{ text: 'A ', match: false }, { text: '[film]', match: true }, { text: ' <script>', match: false }])
})
