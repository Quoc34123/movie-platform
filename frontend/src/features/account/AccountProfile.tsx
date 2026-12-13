import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Badge, Button, Input, Select } from '../../ui'
import { identity, type Account, type Profile } from '../../services/identity'
import { nameError } from '../auth/authModel'
import { useAccountAction } from './accountFeedback'
import s from './Account.module.css'

export function AccountProfile({ account, onUpdate, setDirty, guard, revision }: { account: Account; onUpdate: (value: Account) => void; setDirty: (dirty: boolean) => void; guard: (action: () => void) => void; revision: number }) {
  const [profileId, setProfileId] = useState(account.profiles[0]?.id || '')
  const profile = account.profiles.find(item => item.id === profileId)
  return <>{account.profiles.length > 1 && <div className={s.card}><Select label="Viewing profile" value={profileId} onChange={event => { const id = event.target.value; guard(() => setProfileId(id)) }}>{account.profiles.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</Select></div>}{profile ? <ProfileEditor key={`${profile.id}-${revision}`} {...{ account, profile, onUpdate, setDirty }} /> : <div className={s.card}><h3>Create a viewing profile</h3><p>Your account does not currently have a profile to edit.</p><Link className={s.link} to="/profiles">Manage profiles</Link></div>}</>
}
function ProfileEditor({ account, profile, onUpdate, setDirty }: { account: Account; profile: Profile; onUpdate: (value: Account) => void; setDirty: (dirty: boolean) => void }) {
  const [name, setName] = useState(profile.name)
  const [saved, setSaved] = useState(profile.name)
  const [invalid, setInvalid] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const mounted = useRef(true), latest = useRef(account)
  useEffect(() => { latest.current = account }, [account])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const action = useAccountAction(), verification = useAccountAction()
  const dirty = name !== saved
  useLayoutEffect(() => { setDirty(dirty); return () => setDirty(false) }, [dirty, setDirty])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const error = nameError(name); setInvalid(error)
    if (error) { field.current?.focus(); return }
    void action.run(async () => {
      const updated = await identity.renameProfile(profile.id, name.trim())
      if (!mounted.current || latest.current.id !== account.id) return
      setName(updated.name); setSaved(updated.name); setDirty(false)
      onUpdate({ ...latest.current, profiles: latest.current.profiles.map(item => item.id === updated.id ? updated : item) })
    }, 'Profile saved. Your viewing profile is up to date.')
  }
  return <><section className={s.card}><div className={s.summary}><Avatar name={name || saved} size="lg" /><div><h3>Your viewing identity</h3><p>Your avatar uses your initials. Photo uploads are not available.</p></div></div><form noValidate className={s.form} onSubmit={submit}>
    <div className={s.fields}><Input ref={field} label="Full name" value={name} onChange={event => setName(event.target.value)} required maxLength={100} disabled={action.busy || verification.busy} error={invalid} hint="This is the name of the selected viewing profile (1–50 characters)." /><Input label="Email address" type="email" value={account.email} readOnly hint="Changing your sign-in email is not supported yet." /></div>
    {action.error && <p className={s.error} role="alert">{action.error}</p>}{action.success && <p className={s.success} role="status">{action.success}</p>}
    <div className={s.actions}><Button type="submit" loading={action.busy} disabled={!dirty || verification.busy}>Save changes</Button><Button variant="ghost" disabled={!dirty || action.busy} onClick={() => { setName(saved); setInvalid(''); action.setError('') }}>Reset changes</Button>{dirty && <span className={s.dirty}>Unsaved changes</span>}</div>
  </form></section><section className={s.card}><div className={s.row}><div><strong>Email verification</strong><p>{account.emailVerified ? 'Your email is verified and ready for playback.' : 'Verify your email to unlock checkout and playback.'}</p></div><Badge tone={account.emailVerified ? 'success' : 'warning'}>{account.emailVerified ? 'Verified' : 'Pending'}</Badge></div><div className={s.actions}>{!account.emailVerified && <Button variant="secondary" loading={verification.busy} disabled={action.busy} onClick={() => void verification.run(async () => { await identity.resendVerification(account.email) }, 'If eligible, a verification email is on its way.')}>Resend verification link</Button>}<Button variant="ghost" loading={verification.busy} disabled={action.busy} onClick={() => void verification.run(async () => { const value = await identity.me(); if (mounted.current && value.id === latest.current.id) onUpdate({ ...latest.current, emailVerified: value.emailVerified, email: value.email, role: value.role }) }, 'Account status updated.')}>Refresh account status</Button><Link to="/profiles">Manage all profiles</Link></div>{verification.error && <p className={s.error} role="alert">{verification.error}</p>}{verification.success && <p className={s.success} role="status">{verification.success}</p>}</section></>
}
