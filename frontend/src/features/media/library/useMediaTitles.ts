import { useEffect, useState } from 'react'
import { identity } from '../../../services/identity'
import { UUID_PATTERN, type MediaAsset } from '../../../services/media'
import { useAdminData } from '../../admin/useAdminData'
import type { MediaTitle } from './mediaLibraryModel'

/** Resolve private catalog names for this page only; never persist names across sessions. */
export function useMediaTitles(assets: readonly Pick<MediaAsset, 'movieId'>[] | undefined): Record<string, MediaTitle> {
  const { reportFailure } = useAdminData()
  const [result, setResult] = useState<{ source: readonly Pick<MediaAsset, 'movieId'>[]; titles: Record<string, MediaTitle> } | null>(null)
  useEffect(() => {
    if (!assets?.length) return
    const source = assets, controller = new AbortController()
    const ids = [...new Set(source.map(asset => asset.movieId))].filter(id => UUID_PATTERN.test(id))
    const titles: Record<string, MediaTitle> = {}
    let next = 0
    async function read() {
      while (!controller.signal.aborted && next < ids.length) {
        const id = ids[next++]
        try {
          const movie = await identity.adminMovie(id, controller.signal)
          if (!controller.signal.aborted && movie.id === id && movie.title.trim()) {
            titles[id] = { id, title: movie.title }
            setResult({ source, titles: { ...titles } })
            if (movie.contentType === 'EPISODE') {
              const context = await identity.adminEpisodeContext(id, controller.signal)
              if (!controller.signal.aborted && context.episode.id === id && context.series.title.trim()) {
                titles[id] = { id, title: `${context.series.title} (${context.episode.number})` }
                setResult({ source, titles: { ...titles } })
              }
            }
          }
        } catch (error) {
          // Missing names must not hide sources or prevent inspection/deletion.
          if (!controller.signal.aborted) reportFailure(error)
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(4, ids.length) }, () => read()))
    return () => controller.abort()
  }, [assets, reportFailure])
  return result && result.source === assets ? result.titles : {}
}
