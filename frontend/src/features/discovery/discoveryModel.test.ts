import { expect, it } from 'vitest'
import { discover, readFilters, readSort, type DiscoveryMovie } from './discoveryModel'
const film: DiscoveryMovie = { id: 'a', title: 'Alpha', synopsis: '', releaseYear: 2024, createdAt: '', genres: [{ id: 'g', name: 'Drama' }], kind: 'movie', country: 'Japan', language: 'Japanese', popularity: 80, rating: { value: 8, source: 'Demo' } }
const items = [film, { ...film, id: 'b', title: 'Beta', kind: 'series' as const, releaseYear: 2025, rating: undefined, popularity: undefined }]
it('intersects all URL criteria and excludes unavailable metadata', () => {
  expect(discover(items, readFilters(new URLSearchParams('genre=g&year=2024&country=Japan&language=Japanese&rating=7&type=movie&popularity=70')), 'latest')).toEqual([film])
  expect(discover(items, readFilters(new URLSearchParams('rating=9')), 'latest')).toEqual([])
  expect(discover(items, readFilters(new URLSearchParams('year=invalid')), 'latest')).toEqual([])
})
it('sorts copies deterministically and respects page content type', () => {
  const filters = readFilters(new URLSearchParams())
  expect(discover(items, filters, 'latest')[0].id).toBe('b')
  expect(discover(items, filters, 'rating')[0].id).toBe('a')
  expect(discover(items, filters, 'popular')[0].id).toBe('a')
  expect(discover(items, filters, 'za')[0].id).toBe('b')
  expect(discover(items, filters, 'az', 'series')).toHaveLength(1)
  expect(items[0].id).toBe('a')
  expect(readSort(new URLSearchParams('sort=unknown'))).toBe('latest')
})
