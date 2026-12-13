// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Dialog } from './overlays'
afterEach(() => { cleanup(); vi.restoreAllMocks() })
it('makes a closing dialog inert and hidden from assistive technology during its visual exit', () => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function () { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function () { this.removeAttribute('open') } })
  const { rerender, container } = render(<Dialog open onOpenChange={() => {}} title="Confirmation"><button>Cancel</button></Dialog>)
  expect(screen.getByRole('dialog')).not.toHaveAttribute('inert')
  rerender(<Dialog open={false} onOpenChange={() => {}} title="Confirmation"><button>Cancel</button></Dialog>)
  expect(container.querySelector('dialog')).toHaveAttribute('inert')
  expect(container.querySelector('dialog')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  rerender(<Dialog open onOpenChange={() => {}} title="Confirmation"><button>Cancel</button></Dialog>)
  expect(screen.getByRole('dialog')).not.toHaveAttribute('inert')
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
})
