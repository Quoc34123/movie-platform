import { expect, it } from 'vitest'
import { liveFeeds, remainingTime } from './homeModel'
it('separates upcoming films and does not invent popularity or rating data', () => {
  const films = [{ id: 'future', releaseYear: 2028 }, { id: 'recent', releaseYear: 2026 }, { id: 'old', releaseYear: 2020 }].map(film => ({ ...film, title: film.id, synopsis: '', genres: [], createdAt: '' }))
  const feeds = liveFeeds(films, 2026)
  expect(feeds.latest.map(movie => movie.id)).toEqual(['recent', 'old'])
  expect(feeds.upcoming.map(movie => movie.id)).toEqual(['future'])
  expect(feeds.featured.map(movie => movie.id)).not.toContain('future')
  expect(feeds.trending).toEqual([])
  expect(feeds.popular).toEqual([])
  expect(feeds.movies[0].rating).toBeUndefined()
})
it('never shows negative remaining duration and preserves subminute progress', () => {
  expect(remainingTime(120, 90)).toBe('Finished')
  expect(remainingTime(60, 90)).toBe('Less than a minute left')
  expect(remainingTime(60, 181)).toBe('3 min left')
})

it('preserves live series kind in home feeds', () => {
  const show = { id: 'show', title: 'Series', contentType: 'SERIES' as const, synopsis: '', releaseYear: 2026, genres: [], createdAt: '' }
  expect(liveFeeds([show], 2026).series[0]).toMatchObject({ id: 'show', kind: 'series' })
})
