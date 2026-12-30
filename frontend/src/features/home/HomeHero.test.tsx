// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HomeHero } from './HomeHero'
import type { HomeMovie } from './homeModel'

const movies: HomeMovie[] = ['First', 'Second'].map((title, index) => ({ id: String(index), title, kind: 'movie', synopsis: '', releaseYear: 2026, genres: [], createdAt: '' }))
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })
function setup(reduced = false) {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  render(<HomeHero movies={movies} demo={false} save={() => null} action={() => null} />)
}
it('keeps autoplay opt-in and pauses it while keyboard focus remains inside', () => {
  setup()
  act(() => vi.advanceTimersByTime(14000))
  expect(screen.getByRole('heading', { name: 'First' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Play featured carousel' }))
  act(() => vi.advanceTimersByTime(7000))
  expect(screen.getByRole('heading', { name: 'Second' })).toBeInTheDocument()
  const region = screen.getByRole('region', { name: 'Featured films' })
  fireEvent.focus(region); fireEvent.mouseLeave(region)
  act(() => vi.advanceTimersByTime(14000))
  expect(screen.getByRole('heading', { name: 'Second' })).toBeInTheDocument()
  fireEvent.blur(region, { relatedTarget: document.body })
  act(() => vi.advanceTimersByTime(7000))
  expect(screen.getByRole('heading', { name: 'First' })).toBeInTheDocument()
})
it('never automatically advances when reduced motion is preferred', () => {
  setup(true)
  fireEvent.click(screen.getByRole('button', { name: 'Play featured carousel' }))
  act(() => vi.advanceTimersByTime(21000))
  expect(screen.getByRole('heading', { name: 'First' })).toBeInTheDocument()
})
it('starts rotation when Play is clicked while the carousel is hovered and focused', () => {
  setup()
  const region = screen.getByRole('region', { name: 'Featured films' })
  const play = screen.getByRole('button', { name: 'Play featured carousel' })
  fireEvent.mouseEnter(region)
  fireEvent.focus(play)
  fireEvent.click(play)
  act(() => vi.advanceTimersByTime(7000))
  expect(screen.getByRole('heading', { name: 'Second' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Pause featured carousel' }))
  act(() => vi.advanceTimersByTime(7000))
  expect(screen.getByRole('heading', { name: 'Second' })).toBeInTheDocument()
})
it('reuses the fallback image across slides and replaces its responsive source for supplied artwork', () => {
  const { container, rerender } = render(<HomeHero movies={movies} demo={false} save={() => null} action={() => null} />)
  const image = container.querySelector('picture img')
  expect(container.querySelector('source')).toHaveAttribute('type', 'image/webp')
  fireEvent.click(screen.getByRole('button', { name: 'Next featured film' }))
  expect(container.querySelector('picture img')).toBe(image)
  rerender(<HomeHero movies={movies.map(movie => ({ ...movie, backdrop: '/real-backdrop.jpg' }))} demo={false} save={() => null} action={() => null} />)
  expect(container.querySelector('source')).not.toBeInTheDocument()
  expect(container.querySelector('picture img')).toHaveAttribute('src', '/real-backdrop.jpg')
})
