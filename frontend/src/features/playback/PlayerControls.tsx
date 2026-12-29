import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { FastForward, Maximize, Minimize, Pause, PictureInPicture2, Play, Rewind, Settings2, Volume2, VolumeX, X } from 'lucide-react'
import { IconButton, Select, Spinner } from '../../ui'
import { positionSubtitles } from './subtitlePosition'
import { bufferedRanges, mediaTime, seekPosition } from './playerModel'
import s from './Player.module.css'

export interface StreamSettings {
  qualities: { id: number; label: string }[]; audio: { id: number; label: string }[]; subtitles: { id: number; label: string }[]
  quality: number; audioId: number; subtitleId: number; height?: number
}
type SafariVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void
  webkitExitFullscreen?: () => void
  webkitDisplayingFullscreen?: boolean
}
export function PlayerControls({ video, root, label, stream, onQuality, onAudio, onSubtitle, onSeek, onVolume, onMute, onRate, error }: { video: RefObject<HTMLVideoElement | null>; root: RefObject<HTMLDivElement | null>; label: string; stream: StreamSettings; onQuality: (id: number) => void; onAudio: (id: number) => void; onSubtitle: (id: number) => void; onSeek: (position: number) => void; onVolume: (volume: number) => void; onMute: (muted: boolean) => void; onRate: (rate: number) => void; error: boolean }) {
  const [state, setState] = useState({ playing: false, waiting: true, duration: 0, position: 0, volume: 1, muted: false, rate: 1, ended: false, buffered: [] as { start: number; width: number }[] })
  const [visible, setVisible] = useState(true); const [settings, setSettings] = useState(false); const [fullscreen, setFullscreen] = useState(false); const [pip, setPip] = useState(false); const [notice, setNotice] = useState('')
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null); const hide = useRef<ReturnType<typeof setTimeout> | null>(null); const focusWithin = useRef(false); const pointerWithin = useRef(false)
  const controlsNode = useRef<HTMLDivElement>(null); const settingsButton = useRef<HTMLButtonElement>(null); const settingsPanel = useRef<HTMLDivElement>(null)
  const shown = visible || !state.playing || state.waiting || settings || error
  useEffect(() => positionSubtitles(video.current, () => controlsNode.current?.clientHeight || 0, shown), [shown, video])
  const fullscreenSupported = typeof document !== 'undefined' && (
    (document.fullscreenEnabled !== false && typeof root.current?.requestFullscreen === 'function') ||
    typeof (video.current as SafariVideo | null)?.webkitEnterFullscreen === 'function')
  const pipSupported = typeof document !== 'undefined' && !!document.pictureInPictureEnabled && !video.current?.disablePictureInPicture
  function delayHide() { if (hide.current) clearTimeout(hide.current); hide.current = setTimeout(() => { if (!focusWithin.current && !pointerWithin.current) setVisible(false) }, 3000) }
  function reveal() { setVisible(true); delayHide() }
  useEffect(() => {
    const element = video.current; if (!element) return
    function sync(event?: Event) { if (!element) return; setState(previous => ({ ...previous, waiting: element.paused || element.ended || (event?.type === 'timeupdate' && !element.seeking && element.currentTime > previous.position) ? false : previous.waiting, playing: !element.paused && !element.ended, duration: Number.isFinite(element.duration) ? element.duration : 0, position: element.currentTime, volume: element.volume, muted: element.muted, rate: element.playbackRate, ended: element.ended, buffered: bufferedRanges(element.buffered, element.duration) })) }
    function waiting() { setState(previous => ({ ...previous, waiting: true })) }
    // A stalled fetch can happen while buffered frames continue to play.
    function stalled() { if (element && !element.paused && element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) waiting() }
    function ready() { setState(previous => ({ ...previous, waiting: false })); sync() }
    const updates = ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'progress', 'volumechange', 'ratechange', 'seeked']
    for (const name of updates) element.addEventListener(name, sync)
    const waitingEvents = ['waiting', 'seeking', 'loadstart']
    for (const name of waitingEvents) element.addEventListener(name, waiting)
    element.addEventListener('stalled', stalled)
    for (const name of ['playing', 'canplay', 'loadedmetadata', 'seeked']) element.addEventListener(name, ready)
    const full = () => setFullscreen(document.fullscreenElement === root.current || !!(element as SafariVideo).webkitDisplayingFullscreen)
    const nativeEnter = () => setFullscreen(true), nativeLeave = () => setFullscreen(false)
    const enter = () => setPip(true); const leave = () => setPip(false)
    document.addEventListener('fullscreenchange', full); element.addEventListener('enterpictureinpicture', enter); element.addEventListener('leavepictureinpicture', leave)
    element.addEventListener('webkitbeginfullscreen', nativeEnter); element.addEventListener('webkitendfullscreen', nativeLeave)
    return () => { updates.forEach(name => element.removeEventListener(name, sync)); waitingEvents.forEach(name => element.removeEventListener(name, waiting)); element.removeEventListener('stalled', stalled); ['playing', 'canplay', 'loadedmetadata', 'seeked'].forEach(name => element.removeEventListener(name, ready)); document.removeEventListener('fullscreenchange', full); element.removeEventListener('webkitbeginfullscreen', nativeEnter); element.removeEventListener('webkitendfullscreen', nativeLeave); element.removeEventListener('enterpictureinpicture', enter); element.removeEventListener('leavepictureinpicture', leave); if (hide.current) clearTimeout(hide.current); if (clickTimer.current) clearTimeout(clickTimer.current) }
  }, [video, root])
  useEffect(() => { if (settings) settingsPanel.current?.querySelector<HTMLElement>('button, select:not(:disabled)')?.focus() }, [settings])
  async function togglePlay() { const element = video.current; if (!element) return; setNotice(''); try { if (element.paused) await element.play(); else element.pause() } catch { setNotice('Playback did not start. Try Play again, or restart the session.') } }
  function seek(value: number) { if (state.duration > 0) { onSeek(seekPosition(value, state.duration)); reveal() } }
  async function toggleFullscreen() {
    const element = video.current as SafariVideo | null
    try {
      if (document.fullscreenElement === root.current && document.fullscreenElement) await document.exitFullscreen()
      else if (fullscreen && element?.webkitExitFullscreen) element.webkitExitFullscreen()
      else if (document.fullscreenEnabled !== false && root.current?.requestFullscreen) await root.current.requestFullscreen()
      else if (element?.webkitEnterFullscreen) element.webkitEnterFullscreen()
      else setNotice('Fullscreen is unavailable in this browser or window.')
    } catch { setNotice('Fullscreen is unavailable in this browser or window.') }
  }
  async function togglePip() { try { if (document.pictureInPictureElement === video.current) await document.exitPictureInPicture(); else await video.current?.requestPictureInPicture() } catch { setNotice('Picture-in-picture is unavailable for this video.') } }
  function toggleMute() { if (!state.volume) { onVolume(.5); onMute(false) } else onMute(!state.muted); reveal() }
  function keys(event: KeyboardEvent) {
    if (error || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    const target = event.target as HTMLElement
    if (target.closest('input, select, textarea, button, a, [contenteditable="true"]') && !target.classList.contains(s.surface)) return
    const key = event.key.toLowerCase()
    if ([' ', 'k', 'arrowleft', 'arrowright', 'j', 'l', 'arrowup', 'arrowdown', 'm', 'f', 'i', 'home', 'end'].includes(key)) event.preventDefault(); else return
    reveal()
    if (key === ' ' || key === 'k') void togglePlay()
    else if (key === 'arrowleft' || key === 'j') seek(state.position - (key === 'j' ? 10 : 5))
    else if (key === 'arrowright' || key === 'l') seek(state.position + (key === 'l' ? 10 : 5))
    else if (key === 'arrowup' || key === 'arrowdown') { onVolume(Math.max(0, Math.min(1, state.volume + (key === 'arrowup' ? .05 : -.05)))) }
    else if (key === 'm') toggleMute()
    else if (key === 'f' && fullscreenSupported) void toggleFullscreen()
    else if (key === 'i' && pipSupported) void togglePip()
    else if (key === 'home') seek(0)
    else if (key === 'end') seek(state.duration)
  }
  return <div className={s.interaction} inert={error} tabIndex={0} role="group" aria-label={`${label} controls`} onKeyDown={keys} onPointerMove={reveal} onPointerDown={reveal} onFocus={event => { focusWithin.current = (event.target as HTMLElement).matches(':focus-visible'); reveal() }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { focusWithin.current = false; delayHide() } }} onDoubleClick={event => { if (clickTimer.current) clearTimeout(clickTimer.current); if (!settings && (!(event.target as HTMLElement).closest('button, input, select') || (event.target as HTMLElement).classList.contains(s.surface)) && fullscreenSupported) void toggleFullscreen() }}>
    <button className={s.surface} type="button" tabIndex={-1} aria-label={state.playing ? 'Pause video surface' : 'Play video surface'} disabled={error} onClick={event => { reveal(); if (clickTimer.current) clearTimeout(clickTimer.current); if (event.detail <= 1) clickTimer.current = setTimeout(() => void togglePlay(), 220) }} />
    <div className={s.topBar} data-visible={shown}><span>{label}</span><span>{state.playing ? 'NOW PLAYING' : state.ended ? 'FINISHED' : 'READY TO PLAY'}</span></div>
    {!error && state.waiting && <div className={s.buffering}><Spinner label={state.playing ? 'Buffering video' : 'Loading video'} /></div>}
    {!error && !state.playing && !state.waiting && <IconButton className={s.centerPlay} label={state.ended ? 'Replay video' : 'Play video'} size="lg" onClick={() => { reveal(); void togglePlay() }}><Play size={32} fill="currentColor" /></IconButton>}
    <div ref={controlsNode} className={s.controls} data-visible={shown} inert={!shown} onFocus={event => { focusWithin.current = (event.target as HTMLElement).matches(':focus-visible'); reveal() }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { focusWithin.current = false; delayHide() } }} onPointerEnter={() => { pointerWithin.current = true; reveal() }} onPointerLeave={() => { pointerWithin.current = false; reveal() }}>
      <div className={s.timeline}><div className={s.track} aria-hidden="true">{state.buffered.map((range, index) => <span className={s.buffered} key={index} style={{ left: `${range.start}%`, width: `${range.width}%` }} />)}<span className={s.elapsed} style={{ width: `${state.duration ? state.position / state.duration * 100 : 0}%` }} /></div><input aria-label="Seek video" type="range" min={0} max={state.duration || 1} step={.1} value={Math.min(state.position, state.duration || 1)} disabled={error || state.duration <= 0} aria-valuetext={`${mediaTime(state.position)} of ${mediaTime(state.duration)}`} onChange={event => seek(Number(event.target.value))} /></div>
      <div className={s.controlRow}><IconButton variant="ghost" label={state.playing ? 'Pause' : 'Play'} disabled={error} onClick={() => { reveal(); void togglePlay() }}>{state.playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</IconButton><IconButton variant="ghost" label="Skip back 10 seconds" disabled={error || !state.duration} onClick={() => seek(state.position - 10)}><Rewind size={20} /></IconButton><IconButton variant="ghost" label="Skip forward 10 seconds" disabled={error || !state.duration} onClick={() => seek(state.position + 10)}><FastForward size={20} /></IconButton><span className={s.time}>{mediaTime(state.position)} <span>/ {mediaTime(state.duration)}</span></span><div className={s.volume}><IconButton variant="ghost" label={state.muted || !state.volume ? 'Unmute' : 'Mute'} onClick={toggleMute}>{state.muted || !state.volume ? <VolumeX size={21} /> : <Volume2 size={21} />}</IconButton><input aria-label="Volume" type="range" min={0} max={1} step={.05} value={state.muted ? 0 : state.volume} onChange={event => { onVolume(Number(event.target.value)); onMute(false) }} /></div><div className={s.rightControls}><button ref={settingsButton} className={s.settingsTrigger} type="button" aria-expanded={settings} aria-label="Playback settings" onClick={() => setSettings(value => !value)}><Settings2 size={20} /><span>{state.rate === 1 ? 'Settings' : `${state.rate}×`}</span></button>{pipSupported && <IconButton variant="ghost" label={pip ? 'Exit picture-in-picture' : 'Picture-in-picture'} disabled={error || !state.duration} onClick={() => void togglePip()}><PictureInPicture2 size={20} /></IconButton>}{fullscreenSupported && <IconButton variant="ghost" label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => void toggleFullscreen()}>{fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}</IconButton>}</div></div>
    </div>
    {settings && <div className={s.settings} ref={settingsPanel} role="region" aria-label="Playback settings panel" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setSettings(false); settingsButton.current?.focus() } }}><header><h3>Playback settings</h3><IconButton variant="ghost" label="Close playback settings" onClick={() => { setSettings(false); settingsButton.current?.focus() }}><X size={18} /></IconButton></header><Select label="Playback speed" value={state.rate} onChange={event => { onRate(Number(event.target.value)) }}>{[.5, .75, 1, 1.25, 1.5, 1.75, 2].map(rate => <option key={rate} value={rate}>{rate === 1 ? 'Normal' : `${rate}×`}</option>)}</Select><Select label="Video quality" value={stream.quality} disabled={!stream.qualities.length} hint={!stream.qualities.length ? 'Managed automatically by the stream/browser' : undefined} onChange={event => onQuality(Number(event.target.value))}><option value={-1}>Auto{stream.height ? ` · ${stream.height}p` : ''}</option>{stream.qualities.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</Select><Select label="Audio language" value={stream.audioId} disabled={stream.audio.length < 2} hint={stream.audio.length < 2 ? stream.audio.length ? 'Only one audio track is supplied' : 'No alternate audio supplied' : undefined} onChange={event => onAudio(Number(event.target.value))}>{!stream.audio.length && <option value={-1}>Default audio</option>}{stream.audio.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</Select><Select label="Subtitles" value={stream.subtitleId} disabled={!stream.subtitles.length} hint={!stream.subtitles.length ? 'No subtitle tracks supplied' : undefined} onChange={event => onSubtitle(Number(event.target.value))}><option value={-1}>Off</option>{stream.subtitles.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</Select><p className={s.shortcutHint}>Space/K play · J/L ±10s · ←/→ ±5s · M mute · F fullscreen · I picture-in-picture</p></div>}
    {notice && <p role="status" className={s.notice}>{notice}</p>}
  </div>
}
