import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Check, Eye, EyeOff, LockKeyhole } from 'lucide-react'
import { ApiError, identity, type Account } from '../../services/identity'
import { Button, Input, Checkbox, ProgressBar, type InputProps } from '../../ui'
import { nameError, passwordError, safeDestination } from './authModel'
import s from './AuthPages.module.css'

type Mode = 'login' | 'register' | 'forgot' | 'verify-request' | 'reset'
type Errors = Record<string, string>
function message(error: unknown) {
  if (!(error instanceof ApiError)) return 'Could not connect. Check your connection and try again.'
  if (error.status === 429) return 'Too many attempts. Please wait a minute and try again.'
  if (error.status === 503) return 'The service is temporarily unavailable. Please try again soon.'
  if (error.status === 401) return 'We could not sign you in. Check your email and password.'
  return error.message
}
function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  useEffect(() => { const previous = document.title; document.title = `${title} | Movie Platform`; return () => { document.title = previous } }, [title])
  return <main className={s.stage}><aside className={s.story} aria-label="Welcome to Movie Platform"><span className={s.eyebrow}>A WORLD WORTH WATCHING</span><h2>Great stories.<br />Your front-row seat.</h2><p>Discover your next favorite film. Build a collection that feels like you.</p><span className={s.caption}>Discover. Save. Keep watching.</span></aside><section className={s.panel} aria-labelledby="auth-title"><span className={s.mark}><LockKeyhole size={20} aria-hidden="true" /></span><h1 id="auth-title">{title}</h1><p className={s.subtitle}>{subtitle}</p>{children}</section></main>
}
function PasswordField({ label, ...props }: InputProps) {
  const [visible, setVisible] = useState(false)
  return <div className={s.password}><Input {...props} label={label} type={visible ? 'text' : 'password'} className={s.passwordInput} /><button className={s.reveal} type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
}
function useToken() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || '')
  // Keep initialization pure so StrictMode cannot lose the token on its second render.
  useEffect(() => { if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search) }, [])
  return token
}
export function Login({ account, onLogin }: { account: Account | null; onLogin: (account: Account) => void }) {
  const [params] = useSearchParams()
  if (account) return <Navigate to={safeDestination(params.get('next'))} replace />
  return <AuthForm key="login" mode="login" onLogin={onLogin} />
}
export function Register() { return <AuthForm mode="register" /> }
export function EmailRequest({ kind }: { kind: 'verify' | 'forgot' }) { return <AuthForm key={kind} mode={kind === 'verify' ? 'verify-request' : 'forgot'} /> }
export function Reset({ onReset }: { onReset: () => void }) { return <AuthForm mode="reset" onReset={onReset} /> }

function AuthForm({ mode, onLogin, onReset }: { mode: Mode; onLogin?: (account: Account) => void; onReset?: () => void }) {
  const token = useToken()
  const [params] = useSearchParams()
  const next = safeDestination(params.get('next'))
  const suffix = next === '/profiles' ? '' : `?next=${encodeURIComponent(next)}`
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const errorRef = useRef<HTMLParagraphElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const strengthId = useId()
  const creating = mode === 'register' || mode === 'reset'
  const titles = { login: 'Welcome back.', register: 'Your next story starts here.', forgot: 'Forgot your password?', 'verify-request': 'Verify your email.', reset: 'A fresh start.' }
  const subtitles = { login: 'Sign in to your collection and pick up where you left off.', register: 'Create an account and your first viewing profile.', forgot: 'Enter your email. We will send a link if your account is eligible.', 'verify-request': 'Request a new verification link for your account.', reset: 'Choose a new password to secure your account.' }
  const labels = { login: 'Sign in', register: 'Create account', forgot: 'Send reset link', 'verify-request': 'Send verification link', reset: 'Change password' }
  useEffect(() => { if (error) errorRef.current?.focus() }, [error])
  useEffect(() => { if (Object.keys(errors).length) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus() }, [errors])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const form = event.currentTarget
    const data = new FormData(form)
    const email = String(data.get('email') || '').trim()
    const secret = String(data.get('password') || '')
    const name = String(data.get('name') || '').trim()
    const invalid: Errors = {}
    if (mode !== 'reset' && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || /[^\x21-\x7e]/.test(email))) invalid.email = 'Enter a valid email address.'
    if (mode === 'register') { if (nameError(name)) invalid.name = nameError(name); if (!data.has('terms')) invalid.terms = 'Agree to the terms and privacy notice to continue.' }
    if (creating) {
      if (passwordError(secret)) invalid.password = passwordError(secret)
      if (secret !== String(data.get('confirm'))) invalid.confirm = 'Passwords do not match.'
    } else if (mode === 'login' && !secret) invalid.password = 'Enter your password.'
    setErrors(invalid); setError('')
    if (Object.keys(invalid).length) return
    pending.current = true; setBusy(true)
    void (async () => {
      try {
        if (mode === 'login') { await identity.login(email, secret); onLogin?.(await identity.me()) }
        else if (mode === 'register') { await identity.register(email, secret, name); setSuccess('If this address can be registered, a verification link is on its way. Check your inbox.'); form.reset(); setPassword('') }
        else if (mode === 'reset') { await identity.resetPassword(token, secret); onReset?.(); setSuccess('Password changed. All sessions were signed out. Sign in again.'); setPassword(''); form.reset() }
        else { if (mode === 'forgot') await identity.forgotPassword(email); else await identity.resendVerification(email); setSuccess('If the address is eligible, an email is on its way. Please check your inbox and spam folder.') }
      } catch (failure) { setError(message(failure)) }
      finally { pending.current = false; setBusy(false) }
    })()
  }
  const strength = !password ? 0 : passwordError(password) ? 1 : Array.from(password).length >= 20 ? 4 : Array.from(password).length >= 16 ? 3 : 2
  return <AuthFrame title={titles[mode]} subtitle={subtitles[mode]}>
    {mode === 'reset' && !token ? <><p role="alert" className={s.error}>This reset link is missing. Request a new link to continue.</p><Link to="/forgot-password">Request a new link</Link></> : success ? <div className={s.receipt}><Check size={28} aria-hidden="true" /><p role="status">{success}</p><Link to={`/login${suffix}`}>Back to sign in <ArrowRight size={16} aria-hidden="true" /></Link>{mode === 'register' && <Link to="/resend-verification">Resend verification</Link>}</div> : <form ref={formRef} noValidate className={s.form} onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy} className={s.fields}>
        {mode === 'register' && <Input label="Full name" name="name" autoComplete="name" required maxLength={100} hint="Used as your first viewing profile name. Up to 50 characters." error={errors.name} />}
        {mode !== 'reset' && <Input label="Email address" name="email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} required maxLength={254} error={errors.email} />}
        {(mode === 'login' || creating) && <PasswordField label={mode === 'reset' ? 'New password' : 'Password'} name="password" autoComplete={creating ? 'new-password' : 'current-password'} required maxLength={72} error={errors.password} value={password} onChange={event => setPassword(event.target.value)} hint={creating ? 'At least 12 characters. Maximum 72 UTF-8 bytes.' : undefined} aria-describedby={creating ? strengthId : undefined} />}
        {creating && <><div id={strengthId} className={s.strength}><ProgressBar label="Password strength" value={strength} max={4} /><span>{!password ? 'Make it memorable, keep it private.' : ['','Too short or over the limit','Meets minimum length','Long password','Very long password'][strength]} <small>Length guidance only.</small></span></div><PasswordField label="Confirm password" name="confirm" autoComplete="new-password" required maxLength={72} error={errors.confirm} /></>}
        {mode === 'login' && <Link className={s.forgot} to="/forgot-password">Forgot password?</Link>}
        {mode === 'register' && <div className={s.agreement}><Checkbox label="I agree to the terms and privacy notice" name="terms" required error={errors.terms} /><p><Link to="/terms" target="_blank" rel="noopener noreferrer">Terms of service (new tab)</Link><span aria-hidden="true"> · </span><Link to="/privacy" target="_blank" rel="noopener noreferrer">Privacy notice (new tab)</Link></p></div>}
      </fieldset>
      {error && <p ref={errorRef} tabIndex={-1} className={s.error} role="alert">{error}</p>}
      {mode === 'reset' && error && <Link to="/forgot-password">Request a new link</Link>}
      <Button className={s.submit} loading={busy} type="submit">{labels[mode]}<ArrowRight size={18} aria-hidden="true" /></Button>
    </form>}
    {mode === 'login' && params.get('session') === 'expired' && <p role="alert" className={s.error}>Your session has ended. Sign in again to continue.</p>}
    {mode === 'login' && params.get('password') === 'changed' && <p role="status" className={s.receipt}>Password changed. All devices were signed out. Sign in with your new password.</p>}
    <div className={s.links}>{mode === 'login' ? <><span>New to Movie Platform? <Link to={`/register${suffix}`}>Create an account</Link></span><Link to="/resend-verification">Need to verify your email?</Link></> : <span>Already have an account? <Link to={`/login${suffix}`}>Sign in</Link></span>}</div>
    <p className={s.secure}><LockKeyhole size={13} aria-hidden="true" />Your session is protected. Your stories stay yours.</p>
  </AuthFrame>
}
export function Verify({ onVerified }: { onVerified?: () => void }) {
  const token = useToken()
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    if (pending.current) return
    pending.current = true; setBusy(true); setError('')
    try { await identity.confirmEmail(token); setDone(true); onVerified?.() } catch (failure) { setError(message(failure)) } finally { setBusy(false); pending.current = false }
  }
  return <AuthFrame title={done ? 'Email verified' : 'Verify your email.'} subtitle="One final step to secure your account.">{done ? <div className={s.receipt}><Check size={28} /><p role="status">Your email is verified. You can sign in.</p><Link to="/login">Sign in</Link></div> : !token ? <p role="alert" className={s.error}>This link is missing, expired, or already used.</p> : <><p>Confirm below to verify the email address associated with this link.</p>{error && <p className={s.error} role="alert">{error}</p>}<Button loading={busy} onClick={() => void confirm()}>Verify email</Button></>}{!done && <div className={s.links}><Link to="/resend-verification">Request a new link</Link><Link to="/login">Back to sign in</Link></div>}</AuthFrame>
}
