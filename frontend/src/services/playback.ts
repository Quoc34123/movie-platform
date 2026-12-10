export type PlaybackMode = 'FULL' | 'TRAILER'
export type PlaybackSession = { id: string; movieId: string; assetId: string; manifestUrl: string; expiresAt: string; writeEpoch?: string | null; mode?: PlaybackMode }
