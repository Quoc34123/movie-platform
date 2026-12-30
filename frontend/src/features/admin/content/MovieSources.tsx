import { useMemo, useState } from 'react'
import type { AdminMovie } from '../../../services/admin'
import { Button } from '../../../ui'
import { SourceAvailability } from './SourceAvailability'
import { useSourceAvailability } from './useSourceAvailability'
import a from '../Admin.module.css'

export function MovieSources({ movie }: { movie: AdminMovie }) {
  const [revision, setRevision] = useState(0)
  const titles = useMemo(() => [movie], [movie])
  const sources = useSourceAvailability(titles, revision)
  return <section className={a.card} aria-label="Video source"><h2>Video source</h2>
    <SourceAvailability movie={movie} value={sources[movie.id]} />
    {movie.contentType === 'SERIES' && <p>Full videos belong to individual episodes. Check their sources below.</p>}
    <Button variant="secondary" onClick={() => setRevision(current => current + 1)}>Refresh source status</Button>
  </section>
}

