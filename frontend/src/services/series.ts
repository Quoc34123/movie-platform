import { readCatalog } from './catalog'
export interface Episode { id: string; seriesId: string; seasonId: string; seasonNumber: number; number: number; title: string; synopsis: string; releaseYear: number | null; published: boolean; poster: string | null }
export interface Season { id: string; seriesId: string; number: number; title: string; episodes: Episode[] }
export interface SeriesSeasons { seriesId: string; seasons: Season[] }
export interface EpisodeContext { episode: Episode; series: { id: string; title: string; poster: string | null; backdrop: string | null }; previous: Episode | null; next: Episode | null }
export interface EpisodeProgress { episodeId: string; positionSeconds: number; durationSeconds: number; completed: boolean }
export interface SeriesResume { seriesId: string; episodeId: string | null; positionSeconds: number; progress: EpisodeProgress[] }
export const series = {
  seasons: (id: string, signal: AbortSignal) => readCatalog<SeriesSeasons>(`movies/${encodeURIComponent(id)}/seasons`, signal),
  context: (id: string, signal: AbortSignal) => readCatalog<EpisodeContext>(`movies/${encodeURIComponent(id)}/episode-context`, signal),
}
