import { useLayoutEffect, useState, type FormEvent } from 'react'
import { Button, Select, Switch } from '../../ui'
import { playbackSpeeds, readPreferences, savePreferences, type PlaybackPreferences } from './playbackPreferences'
import s from './Account.module.css'

export function AccountPreferences({ accountId, setDirty }: { accountId: string; setDirty: (dirty: boolean) => void }) {
  const [saved, setSaved] = useState(() => readPreferences(accountId))
  const [draft, setDraft] = useState(saved)
  const [error, setError] = useState(''), [success, setSuccess] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  useLayoutEffect(() => { setDirty(dirty); return () => setDirty(false) }, [dirty, setDirty])
  function change<K extends keyof PlaybackPreferences>(key: K, value: PlaybackPreferences[K]) { setDraft(previous => ({ ...previous, [key]: value })); setSuccess(''); setError('') }
  function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setSuccess('')
    try { savePreferences(accountId, draft); setSaved(draft); setDirty(false); setSuccess('Preferences saved for this account in this browser. New playback sessions will use these defaults.') }
    catch { setError('Your browser could not save these preferences. Check storage permissions and try again.') }
  }
  return <><p className={s.note}>These preferences are saved only in this browser, for this account. They do not sync to other devices.</p><form onSubmit={submit} className={s.card}><h3>Language & playback</h3><div className={s.form}><Select label="Interface language" value="en" disabled hint="The application currently supports English only."><option value="en">English</option></Select><div className={s.fields}><Select label="Preferred audio language" value={draft.audio} onChange={event => change('audio', event.target.value as PlaybackPreferences['audio'])} hint="Applied only when the video supplies a matching track."><option value="default">Original / stream default</option><option value="en">English</option><option value="vi">Vietnamese</option></Select><Select label="Default subtitle language" value={draft.subtitle} onChange={event => change('subtitle', event.target.value as PlaybackPreferences['subtitle'])}><option value="off">Off</option><option value="en">English</option><option value="vi">Vietnamese</option></Select></div><Select label="Default playback speed" value={draft.speed} onChange={event => change('speed', Number(event.target.value))}>{playbackSpeeds.map(speed => <option key={speed} value={speed}>{speed === 1 ? 'Normal (1×)' : `${speed}×`}</option>)}</Select></div><div className={s.row}><div><strong>Start playback automatically</strong><p>Try to start new videos automatically. Your browser may still require pressing Play.</p></div><Switch label="Auto-play videos" checked={draft.autoplay} onChange={event => change('autoplay', event.target.checked)} /></div><div className={s.row}><div><strong>Start with sound muted</strong><p>You can turn sound back on in the player.</p></div><Switch label="Start muted" checked={draft.muted} onChange={event => change('muted', event.target.checked)} /></div><p className={s.hint}>Auto-playing the next episode is not available because the catalog does not provide episodes yet.</p>{error && <p role="alert" className={s.error}>{error}</p>}{success && <p role="status" className={s.success}>{success}</p>}<div className={s.actions}><Button type="submit" disabled={!dirty}>Save preferences</Button><Button variant="ghost" disabled={!dirty} onClick={() => { setDraft(saved); setError(''); setSuccess('') }}>Reset changes</Button>{dirty && <span className={s.dirty}>Unsaved changes</span>}</div></form></>
}
