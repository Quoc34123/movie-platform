import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { EpisodeProgress, Season } from '../../services/series'
import { Select } from '../../ui'
import { watchHref } from '../home/homeModel'
import s from './EpisodePicker.module.css'
export function EpisodePicker({ seasons, profileId, progress = [], currentEpisodeId }: { seasons: Season[]; profileId?: string; progress?: EpisodeProgress[]; currentEpisodeId?: string }) {
  const currentSeason = seasons.find(item => item.episodes.some(episode => episode.id === currentEpisodeId))
  const [selection, setSelection] = useState({ episode: currentEpisodeId, season: currentSeason?.id || seasons[0]?.id || '' })
  if (selection.episode !== currentEpisodeId) setSelection({ episode: currentEpisodeId, season: currentSeason?.id || seasons[0]?.id || '' })
  const selected = selection.episode === currentEpisodeId ? selection.season : currentSeason?.id || seasons[0]?.id || ''
  const season = seasons.find(item => item.id === selected) || seasons[0]
  return <section className={s.episodes} aria-label="Episodes">
    <h2>Episodes</h2>
    {seasons.length ? <>
      <Select label="Season" value={season?.id || ''} onChange={event => setSelection({ episode: currentEpisodeId, season: event.target.value })}>
        {seasons.map(item => <option key={item.id} value={item.id}>Season {item.number}{item.title ? ` - ${item.title}` : ''}</option>)}
      </Select>
      {season?.episodes.length ? <ol className={s.list}>{season.episodes.map(episode => {
        const saved = progress.find(item => item.episodeId === episode.id)
        return <li key={episode.id} data-current={episode.id === currentEpisodeId}>
          <div className={s.heading}><Link aria-current={episode.id === currentEpisodeId ? 'true' : undefined} to={watchHref(episode.id, profileId)}>Episode {episode.number}: {episode.title}</Link>
            {episode.id === currentEpisodeId && <span>Now playing</span>}
            {saved && <span>{saved.completed ? 'Watched' : saved.positionSeconds > 0 ? 'In progress' : 'Not started'}</span>}
          </div>
          <p>{episode.synopsis}</p>
        </li>
      })}</ol> : <p>No published episodes in this season.</p>}
    </> : <p>No episodes are available yet.</p>}
  </section>
}
