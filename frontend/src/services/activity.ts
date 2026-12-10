export type SavedMovie = { movieId: string; title: string; releaseYear: number | null; savedAt: string }
export type SavedMoviePage = { items: SavedMovie[]; nextCursor: string | null }
export type WatchProgress = { movieId: string; sessionId: string; writeEpoch: string; positionSeconds: number; durationSeconds: number; completed: boolean; updatedAt: string }
export type ProgressInput = { sessionId: string; writeEpoch: string; sequence: number; positionSeconds: number; durationSeconds: number }
export type ContinueMovie = { movieId: string; title: string; releaseYear: number | null; positionSeconds: number; durationSeconds: number; updatedAt: string }
export type ContinuePage = { items: ContinueMovie[]; nextCursor: string | null }
