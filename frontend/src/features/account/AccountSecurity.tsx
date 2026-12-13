import { startTransition, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { Button, ConfirmDialog, IconButton, Input } from '../../ui'
import { ApiError, identity } from '../../services/identity'
import { passwordError } from '../auth/authModel'
import { accountError, useAccountAction } from './accountFeedback'
import s from './Account.module.css'
import { useAccountSession } from './accountSession'

function Password({ label, value, onChange, disabled, error, autoComplete }: { label: string; value: string; onChange: (value: string) => void; disabled: boolean; error?: string; autoComplete: string }) {
  const [shown, setShown] = useState(false)
  return <div className={s.password}><Input label={label} name={label} type={shown ? 'text' : 'password'} value={value} onChange={event => onChange(event.target.value)} required maxLength={72} disabled={disabled} error={error} autoComplete={autoComplete} /><IconButton className={s.reveal} label={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={shown} variant="ghost" disabled={disabled} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={18} /> : <Eye size={18} />}</IconButton></div>
}
export function AccountSecurity({ onLogout, setDirty }: { onLogout: () => void; setDirty: (dirty: boolean) => void }) {
  const [current, setCurrent] = useState(''), [password, setPassword] = useState(''), [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [signOut, setSignOut] = useState<'current' | 'all' | null>(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const pending = useRef(false), form = useRef<HTMLFormElement>(null)
  const navigate = useNavigate(), action = useAccountAction()
  const expired = useAccountSession()
  useLayoutEffect(() => { setDirty(!!(current || password || confirm)); return () => setDirty(false) }, [current, password, confirm, setDirty])
  useEffect(() => { if (Object.keys(errors).length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus() }, [errors])
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending.current) return
    const invalid: Record<string, string> = {}
    if (!current) invalid.current = 'Enter your current password.'
    if (passwordError(password)) invalid.password = passwordError(password)
    else if (password === current) invalid.password = 'Choose a different password.'
    if (password !== confirm) invalid.confirm = 'Passwords do not match.'
    setErrors(invalid); setError(''); if (Object.keys(invalid).length) return
    pending.current = true; setBusy(true)
    try {
      await identity.changePassword(current, password)
      if (!mounted.current) return
      setCurrent(''); setPassword(''); setConfirm(''); setDirty(false)
      startTransition(() => { onLogout(); navigate('/login?password=changed', { replace: true }) })
    } catch (failure) {
      if (!mounted.current) return
      if (failure instanceof ApiError && failure.status === 401 && expired) { expired(); return }
      setError(failure instanceof ApiError && failure.status === 400 ? 'Check your current password and choose a different valid new password.' : failure instanceof ApiError && failure.status >= 500 || !(failure instanceof ApiError) ? 'We could not confirm the change. It may have succeeded. Try signing in with your new password before submitting again.' : accountError(failure))
    } finally { setBusy(false); pending.current = false }
  }
  async function logout() {
    await action.run(async () => { await identity.logout(signOut === 'all'); if (!mounted.current) return; setDirty(false); startTransition(() => { onLogout(); navigate('/login', { replace: true }) }) })
    if (mounted.current) setSignOut(null)
  }
  return <><section className={s.card}><h3>Change password</h3><p>Confirm your current password. A successful change signs out every device, including this one.</p><form ref={form} className={s.form} noValidate onSubmit={event => void change(event)}><Password label="Current password" value={current} onChange={setCurrent} disabled={busy} error={errors.current} autoComplete="current-password" /><div className={s.fields}><Password label="New password" value={password} onChange={setPassword} disabled={busy} error={errors.password} autoComplete="new-password" /><Password label="Confirm new password" value={confirm} onChange={setConfirm} disabled={busy} error={errors.confirm} autoComplete="new-password" /></div><span className={s.hint}>At least 12 characters and at most 72 UTF-8 bytes. A long, unique passphrase works well.</span>{error && <p className={s.error} role="alert">{error} <Link to="/login">Go to sign in</Link></p>}<div className={s.actions}><Button type="submit" loading={busy}>Update password</Button><Link to="/forgot-password">Forgot your current password?</Link></div></form></section>
    <section className={s.card}><div className={s.unavailable}><ShieldCheck size={24} /><div><h3>Device access</h3><p>This browser has an active session. A device list and signing out only other devices are not supported by the API.</p><p>You can sign out here, or revoke every session. Signing out everywhere also ends this browser session.</p></div></div><div className={s.actions}><Button variant="secondary" onClick={() => setSignOut('current')}>Sign out</Button><Button variant="secondary" onClick={() => setSignOut('all')}>Sign out everywhere</Button></div>{action.error && <p className={s.error} role="alert">{action.error}</p>}</section>
    <ConfirmDialog open={!!signOut} onOpenChange={open => { if (!open) setSignOut(null) }} title={signOut === 'all' ? 'Sign out everywhere?' : 'Sign out of this browser?'} description={signOut === 'all' ? 'Every device will need to sign in again, including this one. Unsaved password changes will be discarded.' : 'You can sign in again whenever you are ready. Unsaved password changes will be discarded.'} confirmLabel={signOut === 'all' ? 'Sign out all devices' : 'Sign out now'} loading={action.busy} onConfirm={() => void logout()} />
  </>
}
