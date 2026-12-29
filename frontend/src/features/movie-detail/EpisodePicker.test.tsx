// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { EpisodePicker } from './EpisodePicker'
import type { Episode } from '../../services/series'
afterEach(cleanup)
const episode: Episode = { id: 'ep', seriesId: 'show', seasonId: 's1', seasonNumber: 1, number: 1, title: 'Pilot', synopsis: '', releaseYear: 2026, published: true, poster: null }
it('opens the playing episode season and marks the current episode', () => {
  const seasons = [{ id: 's1', seriesId: 'show', number: 1, title: 'First', episodes: [episode] }, { id: 's2', seriesId: 'show', number: 2, title: 'Second', episodes: [{ ...episode, id: 'ep2', seasonId: 's2', seasonNumber: 2, title: 'Return' }] }]
  const view = render(<MemoryRouter><EpisodePicker seasons={seasons} profileId="p2" currentEpisodeId="ep2" /></MemoryRouter>)
  expect(screen.getByLabelText('Season')).toHaveValue('s2')
  expect(screen.getByRole('link', { name: /Return/ })).toHaveAttribute('aria-current', 'true')
  expect(screen.getByText('Now playing')).toBeVisible()
  view.rerender(<MemoryRouter><EpisodePicker seasons={seasons} profileId="p2" currentEpisodeId="ep" /></MemoryRouter>)
  expect(screen.getByLabelText('Season')).toHaveValue('s1')
  expect(screen.getByRole('link', { name: /Pilot/ })).toHaveAttribute('aria-current', 'true')
  fireEvent.change(screen.getByLabelText('Season'), { target: { value: 's2' } })
  view.rerender(<MemoryRouter><EpisodePicker seasons={seasons} profileId="p2" currentEpisodeId="ep2" /></MemoryRouter>)
  view.rerender(<MemoryRouter><EpisodePicker seasons={seasons} profileId="p2" currentEpisodeId="ep" /></MemoryRouter>)
  expect(screen.getByLabelText('Season')).toHaveValue('s1')
  expect(screen.getByRole('link', { name: /Pilot/ })).toHaveAttribute('aria-current', 'true')
})
it('switches seasons and retains the viewing profile in episode links', () => {
  render(<MemoryRouter><EpisodePicker seasons={[{ id: 's1', seriesId: 'show', number: 1, title: 'First', episodes: [episode] }, { id: 's2', seriesId: 'show', number: 2, title: 'Second', episodes: [{ ...episode, id: 'ep2', seasonId: 's2', seasonNumber: 2, title: 'Return' }] }]} profileId="p2" progress={[{ episodeId: 'ep', positionSeconds: 100, durationSeconds: 100, completed: true }]} /></MemoryRouter>)
  expect(screen.getByText('Watched')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Pilot/ })).toHaveAttribute('href', '/watch/ep?profile=p2')
  fireEvent.change(screen.getByLabelText('Season'), { target: { value: 's2' } })
  expect(screen.getByRole('link', { name: /Return/ })).toHaveAttribute('href', '/watch/ep2?profile=p2')
  expect(screen.queryByText('Pilot')).not.toBeInTheDocument()
})
