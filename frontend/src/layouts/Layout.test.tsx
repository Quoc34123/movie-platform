// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { PublicLayout, PlayerLayout, AdminLayout } from './Layouts'
afterEach(cleanup)
it('exposes public navigation and footer destinations', () => {
  render(<MemoryRouter><PublicLayout account={null}><main>Catalog</main></PublicLayout></MemoryRouter>)
  expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open search' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/terms')
})
it('keeps player chrome minimal and guards admin content', () => {
  const { unmount } = render(<MemoryRouter><PlayerLayout><main>Player</main></PlayerLayout></MemoryRouter>)
  expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument(); unmount()
  render(<MemoryRouter><AdminLayout account={null}><p>Private admin content</p></AdminLayout></MemoryRouter>)
  expect(screen.queryByText('Private admin content')).not.toBeInTheDocument()
})
