// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { HelpPage } from './HelpPage'
import { NotificationInbox, NotificationCenter } from './NotificationCenter'
import { OfflineNotice, SystemBoundary } from './SystemPage'

afterEach(cleanup)
describe('customer support', () => {
  it('searches answers and categories, and clears an empty search', () => {
    render(<MemoryRouter><HelpPage /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('Search help topics'), { target: { value: 'verification' } })
    expect(screen.getByText('Where is my verification email?')).toBeInTheDocument()
    expect(screen.queryByText('How do I cancel Premium?')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search help topics'), { target: { value: 'no-such-topic' } })
    expect(screen.getByText('No matching answers')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }))
    expect(screen.getByText('How do I cancel Premium?')).toBeInTheDocument()
  })
  it('does not invent a production inbox or unread count', () => {
    render(<MemoryRouter><NotificationCenter /></MemoryRouter>)
    expect(screen.getByText('Inbox not connected')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument()
  })
  it('filters unread messages and only updates after a successful read', async () => {
    const markRead = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined)
    render(<MemoryRouter><NotificationInbox initialItems={[{ id: 'one', title: 'Test message', body: 'Test body', category: 'account', createdAt: '2026-12-13T00:00:00Z', read: false }]} markRead={markRead} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('tab', { name: 'Unread (1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }))
    await screen.findByRole('alert')
    expect(screen.getByText('Test message')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }))
    await waitFor(() => expect(screen.queryByText('Test message')).not.toBeInTheDocument())
    expect(screen.getByRole('tab', { name: 'Unread (0)' })).toBeInTheDocument()
  })
  it('recovers rendering failures with a real error page', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    function Broken(): never { throw new Error('test failure') }
    render(<MemoryRouter><SystemBoundary><Broken /></SystemBoundary></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'An unexpected interruption' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
    log.mockRestore()
  })
  it('marks all categories read together and shows category empty states', async () => {
    const markRead = vi.fn().mockResolvedValue(undefined)
    render(<MemoryRouter><NotificationInbox initialItems={['account', 'billing'].map((category, i) => ({ id: String(i), title: `Message ${i}`, body: 'Body', category: category as 'account' | 'billing', createdAt: '2026-12-13T00:00:00Z', read: false }))} markRead={markRead} /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('Notification category'), { target: { value: 'playback' } })
    expect(screen.getByText('No notifications here')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }))
    await waitFor(() => expect(screen.getByText('0 unread notifications')).toBeInTheDocument())
    expect(markRead).toHaveBeenCalledWith(['0', '1'])
  })
  it('only announces an offline connection while the browser reports offline', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<MemoryRouter><OfflineNotice /></MemoryRouter>)
    expect(screen.getByRole('status')).toHaveTextContent('offline')
    online.mockRestore()
  })
})
