// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { identity } from '../../services/identity'
import { AdminContext } from './useAdminData'
import { SettingsPage } from './SettingsPage'
afterEach(() => { cleanup(); vi.restoreAllMocks() })
function mount() { return render(<MemoryRouter><AdminContext value={{ snapshot: null, loading: false, error: '', denied: false, expired: false, refresh: vi.fn(), reportFailure: vi.fn() }}><SettingsPage /></AdminContext></MemoryRouter>) }
it('provides nine settings tabs without unsupported save controls or background private reads', () => {
  const read = vi.spyOn(identity, 'adminUser'); mount()
  expect(screen.getAllByRole('tab')).toHaveLength(9)
  expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()
  expect(read).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('tab', { name: 'Branding' }))
  expect(screen.getByRole('tabpanel')).toHaveTextContent('Backend implementation required')
})
it('validates account identifiers before reading account-scoped audit events', async () => {
  const read = vi.spyOn(identity, 'adminUser'); mount()
  fireEvent.click(screen.getByRole('tab', { name: 'Audit logs' }))
  fireEvent.change(screen.getByLabelText('Account ID'), { target: { value: 'invalid' } })
  fireEvent.click(screen.getByRole('button', { name: 'Load activity' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('valid account UUID')
  expect(read).not.toHaveBeenCalled()
})
it('loads retained events and clears private results when leaving the audit tab', async () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const read = vi.spyOn(identity, 'adminUser').mockResolvedValue({ id, email: 'private@example.test', name: null, role: 'VIEWER', emailVerified: true, createdAt: '2026-12-13T00:00:00Z', profiles: [], recentActivity: [{ event: 'ACCOUNT_CREATED', createdAt: '2026-12-13T00:00:00Z' }] })
  mount(); fireEvent.click(screen.getByRole('tab', { name: 'Audit logs' }))
  fireEvent.change(screen.getByLabelText('Account ID'), { target: { value: id } })
  fireEvent.click(screen.getByRole('button', { name: 'Load activity' }))
  expect(await screen.findByText('ACCOUNT CREATED')).toBeInTheDocument()
  expect(read).toHaveBeenCalledWith(id, expect.any(AbortSignal))
  expect(screen.queryByText('private@example.test')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'General' }))
  fireEvent.click(screen.getByRole('tab', { name: 'Audit logs' }))
  expect(screen.queryByText('ACCOUNT CREATED')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Account ID')).toHaveValue('')
})
