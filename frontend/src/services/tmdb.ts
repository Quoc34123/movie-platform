export interface TmdbDetails {
  tmdbId: number; title: string; synopsis: string; releaseYear: number | null
  releaseDate: string | null; runtimeMinutes: number | null
  genres: { tmdbId: number; name: string }[]; poster: string | null; backdrop: string | null; voteAverage: number | null
}
export interface TmdbPage { items: TmdbDetails[]; page: number; totalPages: number }
export interface TmdbPreview { movie: TmdbDetails; importedMovieId: string | null }
