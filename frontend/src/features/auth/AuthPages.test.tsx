// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { StrictMode } from 'react'
import { Login, Register, Reset, Verify, EmailRequest } from './AuthPages'
import { ApiError, identity } from '../../services/identity'

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/') })
it('validates registration before sending and allows accessible password visibility', async () => {
  const register = vi.spyOn(identity, 'register').mockResolvedValue({ message: 'Processed' })
  render(<MemoryRouter><Register /></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(register).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Full name')).toHaveFocus()
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Viewer' } })
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: ' viewer@example.com ' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Long-password-42' } })
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different' } })
  await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
  expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text')
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(screen.getByText('Passwords do not match.')).toBeInTheDocument()
  expect(register).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Long-password-42' } })
  await userEvent.click(screen.getByRole('checkbox'))
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  await waitFor(() => expect(register).toHaveBeenCalledWith('viewer@example.com', 'Long-password-42', 'Viewer'))
  expect(await screen.findByRole('status')).toHaveTextContent('If this address can be registered')
})
it('blocks duplicate sign-ins and displays server errors without losing the intended destination', async () => {
  let reject!: (reason: Error) => void
  const login = vi.spyOn(identity, 'login').mockImplementation(() => new Promise<void>((_, fail) => { reject = fail }))
  render(<MemoryRouter initialEntries={['/login?next=%2Fwatch%2Ffilm']}><Login account={null} onLogin={vi.fn()} /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'viewer@example.com' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Long-password-42' } })
  const submit = screen.getByRole('button', { name: 'Sign in' })
  await userEvent.dblClick(submit)
  expect(login).toHaveBeenCalledTimes(1)
  expect(submit).toBeDisabled()
  expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register?next=%2Fwatch%2Ffilm')
  reject(new ApiError(401, 'Unauthorized'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Check your email and password')
  await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus())
})
it('scrubs verification fragments and only consumes tokens after explicit confirmation', async () => {
  window.history.replaceState(null, '', '/verify#token=secret')
  const confirm = vi.spyOn(identity, 'confirmEmail').mockRejectedValueOnce(new ApiError(400, 'This link has expired.')).mockResolvedValueOnce()
  const verified = vi.fn()
  render(<StrictMode><MemoryRouter><Verify onVerified={verified} /></MemoryRouter></StrictMode>)
  expect(window.location.hash).toBe('')
  expect(confirm).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Verify email' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('expired')
  await userEvent.click(screen.getByRole('button', { name: 'Verify email' }))
  expect(await screen.findByRole('heading', { name: 'Email verified' })).toBeInTheDocument()
  expect(confirm).toHaveBeenCalledWith('secret')
  expect(verified).toHaveBeenCalledOnce()
})
it('never submits a reset without a token', () => {
  const reset = vi.spyOn(identity, 'resetPassword')
  render(<MemoryRouter><Reset onReset={vi.fn()} /></MemoryRouter>)
  expect(screen.getByRole('alert')).toHaveTextContent('missing')
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()
  expect(reset).not.toHaveBeenCalled()
})
it('keeps recovery acknowledgement neutral', async () => {
  vi.spyOn(identity, 'forgotPassword').mockResolvedValue()
  render(<MemoryRouter><EmailRequest kind="forgot" /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'viewer@example.com' } })
  await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
  expect(await screen.findByRole('status')).toHaveTextContent('If the address is eligible')
})

it('validates reset confirmation and clears the session only after a successful reset', async () => {
  window.history.replaceState(null, '', '/reset#token=one-use-reset')
  const reset = vi.spyOn(identity, 'resetPassword').mockResolvedValue()
  const onReset = vi.fn()
  render(<MemoryRouter><Reset onReset={onReset} /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'Replacement-password-42' } })
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'wrong' } })
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
  expect(reset).not.toHaveBeenCalled()
  expect(onReset).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Replacement-password-42' } })
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
  expect(await screen.findByRole('status')).toHaveTextContent('All sessions were signed out')
  expect(reset).toHaveBeenCalledWith('one-use-reset', 'Replacement-password-42')
  expect(onReset).toHaveBeenCalledOnce()
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()
  expect(window.location.hash).toBe('')
})
