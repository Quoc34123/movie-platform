import { expect, it } from 'vitest'
import { bufferedRanges, mediaTime, seekPosition } from './playerModel'
it('formats finite time and clamps seeks to real media duration', () => {
  expect(mediaTime(3661)).toBe('1:01:01'); expect(mediaTime(125)).toBe('2:05'); expect(mediaTime(Infinity)).toBe('0:00')
  expect(seekPosition(-5, 100)).toBe(0); expect(seekPosition(150, 100)).toBe(100); expect(seekPosition(20, NaN)).toBe(0)
})
it('retains disjoint buffered regions without claiming unbuffered gaps', () => {
  expect(bufferedRanges({ length: 2, start: index => [0, 60][index], end: index => [20, 80][index] }, 100)).toEqual([{ start: 0, width: 20 }, { start: 60, width: 20 }])
})
