// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Button, Input, RadioGroup, Switch, Tabs, Dropdown, Accordion, Pagination, ProgressBar } from './index'

afterEach(cleanup)
it('prevents loading actions and associates field errors', async () => {
  const click = vi.fn()
  render(<><Button loading onClick={click}>Save</Button><Input label="Email" error="Invalid email" /></>)
  await userEvent.click(screen.getByRole('button', { name: /Save/ }))
  expect(click).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Invalid email')
  expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
})
it('supports native radio and switch controls', async () => {
  const change = vi.fn()
  render(<><RadioGroup label="Quality" name="quality" options={[{ value: 'auto', label: 'Auto' }, { value: 'hd', label: 'HD' }]} defaultValue="auto" /><Switch label="Autoplay" onChange={change} /></>)
  await userEvent.click(screen.getByRole('radio', { name: 'HD' }))
  expect(screen.getByRole('radio', { name: 'HD' })).toBeChecked()
  await userEvent.click(screen.getByRole('switch'))
  expect(change).toHaveBeenCalled()
})
it('moves tab focus with arrows and activates the matching panel', async () => {
  render(<Tabs label="Film information" items={[{ id: 'overview', label: 'Overview', content: 'Synopsis' }, { id: 'cast', label: 'Cast', content: 'Actors' }]} />)
  screen.getByRole('tab', { name: 'Overview' }).focus()
  await userEvent.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', { name: 'Cast' })).toHaveFocus()
  expect(screen.getByRole('tabpanel')).toHaveTextContent('Actors')
})
it('opens menus by keyboard, selects an item and restores trigger focus', async () => {
  const select = vi.fn()
  render(<Dropdown label="Actions" items={[{ id: 'save', label: 'Save film', onSelect: select }, { id: 'remove', label: 'Remove', disabled: true }]} />)
  const trigger = screen.getByRole('button', { name: 'Actions' })
  trigger.focus(); await userEvent.keyboard('{ArrowDown}{Enter}')
  expect(select).toHaveBeenCalledOnce()
  expect(trigger).toHaveFocus()
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
})
it('exposes disclosure, pagination and progress semantics', async () => {
  const page = vi.fn()
  render(<><Accordion items={[{ id: 'faq', title: 'Can I cancel?', content: 'Yes, at period end.' }]} /><Pagination page={1} totalPages={3} onPageChange={page} /><ProgressBar label="Upload" value={25} /></>)
  await userEvent.click(screen.getByText('Can I cancel?'))
  expect(screen.getByText('Yes, at period end.')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
  expect(page).toHaveBeenCalledWith(2)
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')
})
