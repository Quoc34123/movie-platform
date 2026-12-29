// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { identity } from '../../../services/identity'
import { AdminContext } from '../useAdminData'
import { SeriesManager } from './SeriesManager'
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const episode = { id: 'episode-id', seriesId: 'series-id', seasonId: 'season-id', seasonNumber: 1, number: 1, title: 'Pilot', synopsis: '', releaseYear: null, published: false, poster: null }
const hierarchy = { seriesId: 'series-id', seasons: [{ id: 'season-id', seriesId: 'series-id', number: 1, title: 'First season', episodes: [episode] }] }
function show() { render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><SeriesManager seriesId="series-id" /></AdminContext></MemoryRouter>) }
it('shows the episode upload action before expanding episode editing', async () => {
  vi.spyOn(identity, 'adminSeasons').mockResolvedValue(hierarchy)
  show()
  const upload = await screen.findByRole('link', { name: 'Upload episode 1' })
  expect(upload).toBeVisible()
  expect(upload).toHaveAttribute('href', '/admin/uploads?movieId=episode-id&kind=FULL')
})
it('links episode uploads to the backing episode ID and publishes the current episode metadata', async () => {
  vi.spyOn(identity, 'adminSeasons').mockResolvedValue(hierarchy)
  const replace = vi.spyOn(identity, 'adminReplaceEpisode').mockResolvedValue({ ...episode, published: true })
  show()
  fireEvent.click(await screen.findByText('Episode 1: Pilot — Draft'))
  expect(await screen.findByRole('link', { name: 'Upload episode 1' })).toHaveAttribute('href', '/admin/uploads?movieId=episode-id&kind=FULL')
  fireEvent.click(screen.getByRole('button', { name: 'Publish Pilot' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('episode-id', { number: 1, title: 'Pilot', synopsis: '', releaseYear: null, published: true, poster: null }))
})
it('blocks duplicate writes after an ambiguous season creation until reload', async () => {
  vi.spyOn(identity, 'adminSeasons').mockResolvedValue({ seriesId: 'series-id', seasons: [] })
  const create = vi.spyOn(identity, 'adminCreateSeason').mockRejectedValue(new Error('Network lost'))
  show()
  fireEvent.change(await screen.findByLabelText('Season number'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Season title'), { target: { value: 'First season' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create season' }))
  await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: 'Create season' })).toBeDisabled()
  expect(create).toHaveBeenCalledTimes(1)
})
it('does not overwrite newer episode metadata and requires a hierarchy reload', async () => {
  vi.spyOn(identity, 'adminSeasons').mockResolvedValueOnce(hierarchy).mockResolvedValue({ ...hierarchy, seasons: [{ ...hierarchy.seasons[0], episodes: [{ ...episode, title: 'Newer title' }] }] })
  const replace = vi.spyOn(identity, 'adminReplaceEpisode')
  show()
  fireEvent.click(await screen.findByText('Episode 1: Pilot — Draft'))
  fireEvent.click(screen.getByRole('button', { name: 'Publish Pilot' }))
  await screen.findByText('This season or episode changed. Reload seasons before saving.')
  expect(replace).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Publish Pilot' })).toBeDisabled()
})
