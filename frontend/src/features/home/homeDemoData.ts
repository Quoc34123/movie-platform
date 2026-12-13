/** Development-only fictional content. Never import from live modules. */
import type { GenreArtwork, HomeCollection, HomeFeeds, HomeMovie } from './homeModel'
import type { HomeProgress } from './HomeContinue'
import observatory from '../../assets/home-observatory.jpg'
import rain from '../../assets/home-rain.jpg'
import horizon from '../../assets/home-horizon.jpg'

export const genres: GenreArtwork[] = [
  { id: 'preview-sci-fi', name: 'Science Fiction', description: 'Beyond what we know', artwork: observatory },
  { id: 'preview-thriller', name: 'Thriller', description: 'Stay on the edge', artwork: rain },
  { id: 'preview-drama', name: 'Drama', description: 'Stories that stay', artwork: horizon },
  { id: 'preview-adventure', name: 'Adventure', description: 'Take the long way home', artwork: observatory },
  { id: 'preview-mystery', name: 'Mystery', description: 'Look a little closer', artwork: rain },
  { id: 'preview-independent', name: 'Independent', description: 'A different point of view', artwork: horizon },
]
const specs = [
  ['The Quiet Signal', 'At the edge of the world, an abandoned observatory receives a transmission that should not exist. One researcher must decide how far she will go to answer it.', observatory, 0],
  ['After the Rain', 'A missed train. A familiar stranger. One night in a city of a million stories changes the course of two lives.', rain, 1],
  ['The Last Light', 'Returning to the coast he once called home, a photographer discovers that some things are worth finding your way back to.', horizon, 2],
  ['Zero Meridian', 'A small team follows a fading signal across an uncharted frontier.', observatory, 3],
  ['Night Passenger', 'Every passenger has a destination. Tonight, one of them has a secret.', rain, 4],
  ['The Long Return', 'Two estranged siblings take the road they promised never to travel again.', horizon, 2],
  ['Beyond the Static', 'The silence between two stars holds an extraordinary discovery.', observatory, 0],
  ['City of Echoes', 'A sound engineer begins to hear a city’s forgotten stories.', rain, 4],
  ['Stillwater', 'An ordinary summer becomes a season no one will forget.', horizon, 5],
  ['A Place Between', 'Far from everything familiar, a lost traveler finds unexpected belonging.', observatory, 3],
  ['The Blue Hour', 'Three lives converge in the hours before sunrise.', rain, 1],
  ['North of Here', 'An intimate story of family, distance and the courage to begin again.', horizon, 2],
] as const
const year = new Date().getFullYear()
export const movies: HomeMovie[] = specs.map(([title, synopsis, artwork, genre], index) => ({ id: `preview-film-${index}`, title, synopsis, releaseYear: year - index % 3, genres: [genres[genre]], createdAt: '', kind: 'movie', backdrop: artwork, poster: artwork, runtimeMinutes: [122, 108, 116][index % 3], ageRating: index % 3 === 1 ? '16+' : '13+', rating: { value: 8.8 - index % 5 * .3, source: 'Demo' } }))
export const series: HomeMovie[] = [movies[7], movies[3], movies[10], movies[6], movies[8]].map((movie, index) => ({ ...movie, id: `preview-series-${index}`, title: ['City of Echoes', 'The Observatory', 'Before Sunrise', 'Deep Field', 'Small Hours'][index], kind: 'series' }))
const upcoming = [movies[2], movies[0], movies[4], movies[11]].map((movie, index) => ({ ...movie, id: `preview-upcoming-${index}`, title: ['Where the Light Goes', 'A New Horizon', 'Tomorrow, After Dark', 'The Way Forward'][index], releaseYear: year + 1, rating: undefined }))
export const feeds: HomeFeeds = { movies, featured: movies.slice(0, 3), trending: movies.slice(0, 10), popular: [movies[4], movies[1], movies[7], movies[3], movies[8], movies[2], movies[10]], latest: [movies[0], movies[3], movies[6], movies[9], movies[1], movies[4]], series, recommended: [movies[2], movies[5], movies[0], movies[8], movies[7], movies[9]], upcoming }
export const collections: HomeCollection[] = [
  { id: 'preview-collection-0', slug: 'beyond-the-horizon', name: 'Beyond the Horizon', description: 'For the curious. For the dreamers. For everyone who looks up.', artwork: observatory },
  { id: 'preview-collection-1', slug: 'after-hours', name: 'After Hours', description: 'When the city sleeps, the best stories begin.', artwork: rain },
  { id: 'preview-collection-2', slug: 'closer-to-home', name: 'Closer to Home', description: 'Small moments. Extraordinary stories.', artwork: horizon },
]
export const progress: HomeProgress[] = movies.slice(0, 3).map((movie, index) => ({ movieId: movie.id, title: movie.title, releaseYear: movie.releaseYear, positionSeconds: [42, 65, 18][index] * 60, durationSeconds: (movie.runtimeMinutes || 120) * 60, updatedAt: '', artwork: movie.backdrop }))
