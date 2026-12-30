import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { MediaPlayer } from '../src/features/media/MediaPlayer'
import { MovieDetailExperience } from '../src/features/movie-detail/MovieDetailPage'
import '../src/index.css'

// Exercise real controls and CSS without loading a film or producing audio.
Object.defineProperties(HTMLMediaElement.prototype, {
  canPlayType: { configurable: true, value: () => 'probably' },
  src: { configurable: true, get: () => '', set: () => {} },
  load: { configurable: true, value: () => {} },
  pause: { configurable: true, value() {} },
})
const grant = { manifestUrl: '/media/hls/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/master.m3u8', expiresAt: new Date(Date.now() + 120000).toISOString() }

export function Fixture() {
  const [detail, setDetail] = useState(false)
  return <MemoryRouter>{detail
    ? <MovieDetailExperience movie={{ id: 'fixture', title: 'Regression film', synopsis: 'Test fixture', releaseYear: 2026, genres: [], kind: 'movie', createdAt: '' }} account={null} />
    : <><div style={{ maxWidth: 900, margin: '0 auto' }}><MediaPlayer grant={grant} label="Regression player" expiredText="Expired" /></div><div style={{ height: 2000 }} /><button onClick={() => setDetail(true)}>Open film details</button></>}
  </MemoryRouter>
}
createRoot(document.getElementById('fixture')!).render(<Fixture />)
