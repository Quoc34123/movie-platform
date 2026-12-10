import { useEffect, useRef, useState } from 'react'
import type Hls from 'hls.js'
import type { MediaPreviewGrant } from '../../services/media'
import type { Position } from '../playback/progressRecorder'
import styles from './AdminUploads.module.css'

export function MediaPlayer({ grant, label, expiredText, failureText = 'Playback unavailable. Please try again.', onFailure, resumePosition = 0, onPosition, onCheckpoint }: {
  grant: MediaPreviewGrant; label: string; expiredText: string; failureText?: string; onFailure?: () => void
  resumePosition?: number; onPosition?: (position: Position) => void; onCheckpoint?: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const deadline = useRef(Date.parse(grant.expiresAt))
  const stop = useRef<() => void>(() => {})
  const failure = useRef(onFailure)
  const [error, setError] = useState('')
  const restored = useRef(false)
  useEffect(() => { failure.current = onFailure }, [onFailure])
  useEffect(() => {
    deadline.current = Date.parse(grant.expiresAt)
    const timer = window.setTimeout(() => { stop.current(); setError(expiredText); failure.current?.() }, Math.max(0, deadline.current - Date.now()))
    return () => window.clearTimeout(timer)
  }, [grant.expiresAt, expiredText])
  useEffect(() => {
    restored.current = false
    const element = video.current!
    let active = true
    let player: Hls | undefined
    function dispose() { player?.destroy(); player = undefined; element.pause(); element.removeAttribute('src'); element.load() }
    stop.current = dispose
    function fail(message: string) { if (active) { dispose(); setError(message); failure.current?.() } }
    async function start() {
      const remaining = deadline.current - Date.now()
      if (!(remaining > 0 && remaining <= 125_000) || !/^\/media\/hls\/[0-9a-f-]+\/[0-9a-f-]+\/master\.m3u8$/.test(grant.manifestUrl)) {
        fail('Preview grant is invalid or expired. Open preview again.'); return
      }
      if (element.canPlayType('application/vnd.apple.mpegurl')) { element.src = grant.manifestUrl; return }
      try {
        const { default: HlsPlayer } = await import('hls.js')
        if (!active || deadline.current <= Date.now()) return
        if (!HlsPlayer.isSupported()) { fail('HLS playback is not supported in this browser.'); return }
        player = new HlsPlayer({ maxBufferLength: 20, maxMaxBufferLength: 30 })
        player.on(HlsPlayer.Events.ERROR, (_event, data) => { if (data.fatal) fail(failureText) })
        player.loadSource(grant.manifestUrl); player.attachMedia(element)
      } catch { fail('Could not load the player. Please try again.') }
    }
    void start()
    return () => { active = false; if (stop.current === dispose) stop.current = () => {}; dispose() }
  }, [grant.manifestUrl, failureText])
  function sample() {
    const element = video.current
    if (element && restored.current) onPosition?.({ positionSeconds: element.currentTime, durationSeconds: element.duration })
  }
  function checkpoint() { sample(); onCheckpoint?.() }
  return <div className={styles.preview}><h3>{label}</h3><p>Access expires at {new Date(grant.expiresAt).toLocaleTimeString()}.</p>
    <video ref={video} controls playsInline preload="metadata" aria-label={label}
      onLoadedMetadata={() => {
        const element = video.current!
        if (!restored.current && Number.isFinite(element.duration) && element.duration > 0) {
          restored.current = true
          if (Number.isFinite(resumePosition) && resumePosition > 0) element.currentTime = Math.min(resumePosition, Math.max(0, element.duration - 0.1))
          sample()
        }
      }} onTimeUpdate={sample} onPause={checkpoint} onSeeked={checkpoint} onEnded={checkpoint}
      onError={() => { stop.current(); setError(failureText); failure.current?.() }} />
    {error && <p role="alert">{error}</p>}
  </div>
}
