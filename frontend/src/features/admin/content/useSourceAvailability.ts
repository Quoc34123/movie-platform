import { useEffect, useState } from 'react'
import { identity } from '../../../services/identity'
import type { AdminMovie } from '../../../services/admin'
import type { MediaAsset } from '../../../services/media'
import { useAdminData } from '../useAdminData'

export type Availability = { latest?: MediaAsset; ready: boolean; error?: boolean }
export type SourceMovie = Pick<AdminMovie, 'id' | 'contentType'>

/** Read exact title filters with bounded concurrency; a trailer never counts as a full source. */
export function useSourceAvailability(movies: readonly SourceMovie[] | undefined, revision = 0) {
  const { reportFailure } = useAdminData()
  const [result, setResult] = useState<{ source: readonly SourceMovie[]; values: Record<string, Availability> } | null>(null)
  useEffect(() => {
    if (!movies?.length) return
    const source = movies, controller = new AbortController(), values: Record<string, Availability> = {}
    let next = 0
    async function read() {
      while (!controller.signal.aborted && next < source.length) {
        const movie = source[next++], kind = movie.contentType === 'SERIES' ? 'TRAILER' : 'FULL'
        try {
          const page = await identity.mediaAssets({ movieId: movie.id, kind, limit: 1 }, controller.signal)
          const latest = page.items[0]
          const ready = latest?.state === 'ready' || (!!latest && (await identity.mediaAssets({ movieId: movie.id, kind, state: 'ready', limit: 1 }, controller.signal)).items.length > 0)
          if (!controller.signal.aborted) { values[movie.id] = { latest, ready }; setResult({ source, values: { ...values } }) }
        } catch (error) {
          if (!controller.signal.aborted) { reportFailure(error); values[movie.id] = { ready: false, error: true }; setResult({ source, values: { ...values } }) }
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, source.length) }, () => read()))
    return () => controller.abort()
  }, [movies, reportFailure, revision])
  return result && result.source === movies ? result.values : {}
}

