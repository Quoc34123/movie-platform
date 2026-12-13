/** Explicit DEV-only fixtures; never imported by a production route. */
import { Link } from 'react-router-dom'
import { movies, genres } from '../home/homeDemoData'
import { MovieDetailExperience } from './MovieDetailPage'
import type { MovieDetails } from './detailModel'
const credits = [
  { id: 'cast-1', name: 'Mara Ellis', role: 'Dr. Lena Vale' }, { id: 'cast-2', name: 'Theo Park', role: 'Eli Mercer' }, { id: 'cast-3', name: 'Amara Reed', role: 'Commander Sol' }, { id: 'cast-4', name: 'Luca Hart', role: 'Noah' }, { id: 'crew-1', name: 'Alex Rowan', role: 'Director & writer' }, { id: 'crew-2', name: 'Sam Rivers', role: 'Cinematography' },
]
const gallery = movies.slice(0, 3).map((movie, index) => ({ src: movie.backdrop!, caption: ['The observatory at the edge of the world', 'A city after the rain', 'The coast at the last light'][index] }))
export default function MovieDetailDemo({ id }: { id: string }) {
  const source = movies.find(movie => movie.id === id)
  if (!source) return <main><h1>Preview film not found</h1><Link to="/movies/preview-film-0?preview=cinema">Open the cinematic preview</Link></main>
  const movie: MovieDetails = { ...source, synopsis: `${source.synopsis} As the nights grow longer, the team must decide whether the signal is a promise, a warning, or an invitation to finally face what they left behind.`, originalTitle: `${source.title} — A Transmission`, country: 'United States', language: 'English', credits, directors: ['Alex Rowan'], productionCompanies: ['Northlight Pictures', 'Still Frame Studios'], gallery, storyline: `${source.synopsis}\n\nWhen a winter storm cuts the last road to the observatory, Lena and her small team have only each other — and the strange signal that returns every night. As the transmission becomes more personal, the line between discovery and memory begins to blur.\n\nAn intimate fictional story about connection, the things we leave unsaid, and the courage it takes to listen. All credits, characters and production details in this preview are invented.`, reviews: [{ id: 'review-demo', author: 'Fictional preview review', rating: 9, text: 'Quietly absorbing, with a world that feels bigger than the frame. A demonstration of the review layout, not a real published review.' }] }
  const similar = movies.filter(movie => movie.id !== id && movie.genres[0]?.id === source.genres[0]?.id)
  return <MovieDetailExperience movie={movie} account={null} demo similar={similar.length ? similar : movies.slice(3, 7)} recommendations={movies.filter(movie => movie.id !== id && movie.genres[0]?.id === genres[2].id).slice(0, 4)} />
}
