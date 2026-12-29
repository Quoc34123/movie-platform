import { Link } from 'react-router-dom'
import { Badge } from '../../../ui'
import { stateLabel } from '../../media/library/mediaLibraryModel'
import type { Availability, SourceMovie } from './useSourceAvailability'

export function SourceAvailability({ movie, value }: { movie: SourceMovie; value?: Availability }) {
  const trailer = movie.contentType === 'SERIES'
  const label = !value ? 'Checking source…' : value.error ? 'Source status unavailable' : value.ready ? 'Source ready' : !value.latest ? 'No source' : stateLabel(value.latest.state)
  return <div><Badge tone={value?.ready ? 'success' : value?.error || value?.latest?.state === 'failed' ? 'warning' : 'neutral'}>{label}</Badge>
    {trailer && <small>Series trailer</small>}
    {value?.ready && value.latest && value.latest.state !== 'ready' && <small>New upload: {stateLabel(value.latest.state)}</small>}
    <div><Link to={`/admin/media?movieId=${encodeURIComponent(movie.id)}&kind=${trailer ? 'TRAILER' : 'FULL'}`}>View sources</Link></div>
  </div>
}
