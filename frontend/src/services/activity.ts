export type SavedMovie = { movieId: string; title: string; releaseYear: number | null; savedAt: string }
export type SavedMoviePage = { items: SavedMovie[]; nextCursor: string | null }
