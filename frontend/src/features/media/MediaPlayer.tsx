import { useEffect, useRef, useState } from 'react'
import type Hls from 'hls.js'
import type { MediaPreviewGrant } from '../../services/media'
import type { Position } from '../playback/progressRecorder'
import { PlayerControls, type StreamSettings } from '../playback/PlayerControls'
import styles from '../playback/Player.module.css'
import { applyPlaybackDefaults, defaultPreferences, preferredTrack, type PlaybackPreferences } from '../account/playbackPreferences'

export function MediaPlayer({ grant, label, expiredText, failureText = 'Playback unavailable. Please try again.', onFailure, resumePosition = 0, onPosition, onCheckpoint, preferences, onEnded, autoPlay = false }: {
  grant: MediaPreviewGrant; label: string; expiredText: string; failureText?: string; onFailure?: () => void
  resumePosition?: number; onPosition?: (position: Position) => void; onCheckpoint?: () => void; onEnded?: () => void; autoPlay?: boolean
  preferences?: PlaybackPreferences
}) {
  const video = useRef<HTMLVideoElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const engine = useRef<Hls | null>(null)
  const failed = useRef(false)
  const [stream, setStream] = useState<StreamSettings>({ qualities: [], audio: [], subtitles: [], quality: -1, audioId: -1, subtitleId: -1 })
  const deadline = useRef(Date.parse(grant.expiresAt))
  const stop = useRef<() => void>(() => {})
  const failure = useRef(onFailure)
  const [error, setError] = useState('')
  const restored = useRef(false)
  const defaults = useRef(preferences || defaultPreferences)
  const audioConfigured = useRef(false), subtitlesConfigured = useRef(false)
  useEffect(() => { failure.current = onFailure }, [onFailure])
  useEffect(() => {
    deadline.current = Date.parse(grant.expiresAt)
    const timer = window.setTimeout(() => { stop.current(); setError(expiredText); failure.current?.() }, Math.max(0, deadline.current - Date.now()))
    return () => window.clearTimeout(timer)
  }, [grant.expiresAt, expiredText])
  useEffect(() => {
    restored.current = false; failed.current = false; audioConfigured.current = false; subtitlesConfigured.current = false
    const element = video.current!
    let active = true
    let player: Hls | undefined
    function dispose() { engine.current = null; player?.destroy(); player = undefined; element.pause(); element.removeAttribute('src'); element.load() }
    stop.current = dispose
    function fail(message: string) { if (active && !failed.current) { failed.current = true; dispose(); setError(message); failure.current?.() } }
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
        engine.current = player
        player.on(HlsPlayer.Events.ERROR, (_event, data) => { if (data.fatal) fail(failureText) })
        for (const event of [HlsPlayer.Events.MANIFEST_PARSED, HlsPlayer.Events.LEVEL_SWITCHED, HlsPlayer.Events.LEVELS_UPDATED, HlsPlayer.Events.AUDIO_TRACKS_UPDATED, HlsPlayer.Events.AUDIO_TRACK_SWITCHED, HlsPlayer.Events.SUBTITLE_TRACKS_UPDATED, HlsPlayer.Events.SUBTITLE_TRACK_SWITCH]) player.on(event, syncStream)
        player.loadSource(grant.manifestUrl); player.attachMedia(element)
      } catch { fail('Could not load the player. Please try again.') }
    }
    function syncStream() {
      if (!active) return
      const subtitles = Array.from(element.textTracks || []).filter(track => track.kind === 'subtitles' || track.kind === 'captions')
      // HLS publishes track lists before its controllers finish choosing the
      // initial tracks. Apply account defaults once media metadata is ready.
      if (element.readyState >= HTMLMediaElement.HAVE_METADATA && !audioConfigured.current) {
        const index = preferredTrack(player ? player.audioTracks : nativeAudio(element), defaults.current.audio)
        if (index >= 0) { audioConfigured.current = true; if (player) player.audioTrack = index; else nativeAudio(element).forEach((track, id) => { track.enabled = id === index }) }
      }
      if (element.readyState >= HTMLMediaElement.HAVE_METADATA && !subtitlesConfigured.current) {
        const tracks = player?.subtitleTracks.length ? player.subtitleTracks : subtitles
        const index = preferredTrack(tracks, defaults.current.subtitle)
        if (tracks.length && (index >= 0 || defaults.current.subtitle === 'off')) {
          subtitlesConfigured.current = true
          if (player?.subtitleTracks.length) { player.subtitleTrack = index; player.subtitleDisplay = index >= 0 }
          else subtitles.forEach((track, id) => { track.mode = id === index ? 'showing' : 'disabled' })
        }
      }
      setStream({ qualities: (player?.levels || []).map((level, id) => ({ id, label: level.height ? `${level.height}p${level.bitrate ? ` / ${(level.bitrate / 1_000_000).toFixed(1)} Mbps` : ''}` : `${Math.round(level.bitrate / 1000)} kbps` })), quality: player?.autoLevelEnabled === false ? player.manualLevel : -1, height: player?.levels?.[player.currentLevel]?.height || element.videoHeight || undefined,
        audio: player ? (player.audioTracks || []).map((track, id) => ({ id, label: track.name || track.lang || `Audio ${id + 1}` })) : nativeAudio(element).map((track, id) => ({ id, label: track.label || track.language || `Audio ${id + 1}` })), audioId: player ? (player.audioTrack ?? -1) : nativeAudio(element).findIndex(track => track.enabled),
        subtitles: player?.subtitleTracks?.length ? player.subtitleTracks.map((track, id) => ({ id, label: track.name || track.lang || `Subtitles ${id + 1}` })) : subtitles.map((track, id) => ({ id, label: track.label || track.language || `Subtitles ${id + 1}` })), subtitleId: player?.subtitleTracks?.length ? player.subtitleTrack : subtitles.findIndex(track => track.mode === 'showing') })
    }
    element.addEventListener('loadedmetadata', syncStream)
    element.textTracks?.addEventListener?.('addtrack', syncStream); element.textTracks?.addEventListener?.('change', syncStream)
    const audioList = (element as VideoWithAudio).audioTracks
    audioList?.addEventListener?.('addtrack', syncStream); audioList?.addEventListener?.('change', syncStream)
    void start()
    return () => { element.removeEventListener('loadedmetadata', syncStream); element.textTracks?.removeEventListener?.('addtrack', syncStream); element.textTracks?.removeEventListener?.('change', syncStream); audioList?.removeEventListener?.('addtrack', syncStream); audioList?.removeEventListener?.('change', syncStream); active = false; if (stop.current === dispose) stop.current = () => {}; dispose() }
  }, [grant.manifestUrl, failureText])
  function sample() {
    const element = video.current
    if (element && restored.current) onPosition?.({ positionSeconds: element.currentTime, durationSeconds: element.duration })
  }
  function checkpoint() { sample(); onCheckpoint?.() }
  return <div ref={root} className={styles.player}>
    <video ref={video} playsInline preload="metadata" aria-label={label}
      onLoadedMetadata={() => {
        const element = video.current!
        if (!restored.current && Number.isFinite(element.duration) && element.duration > 0) {
          restored.current = true
          if (Number.isFinite(resumePosition) && resumePosition > 0) element.currentTime = Math.min(resumePosition, Math.max(0, element.duration - 0.1))
          applyPlaybackDefaults(element, defaults.current)
          sample()
          if (autoPlay) void element.play().catch(() => { /* Browser policy requires a fresh Play gesture. */ })
        }
      }} onTimeUpdate={sample} onPause={checkpoint} onSeeked={checkpoint} onEnded={() => { checkpoint(); onEnded?.() }}
      onError={() => { if (!failed.current) { failed.current = true; stop.current(); setError(failureText); failure.current?.() } }} />
    <PlayerControls video={video} root={root} onSeek={value => { if (video.current) video.current.currentTime = value }} onVolume={value => { if (video.current) video.current.volume = value }} onMute={value => { if (video.current) video.current.muted = value }} onRate={value => { if (video.current) video.current.playbackRate = value }} label={label} stream={stream} error={!!error}
      onQuality={id => { if (engine.current) { engine.current.currentLevel = id; setStream(previous => ({ ...previous, quality: id })) } }}
      onAudio={id => { audioConfigured.current = true; if (engine.current) engine.current.audioTrack = id; else nativeAudio(video.current!).forEach((track, index) => { track.enabled = index === id }); setStream(previous => ({ ...previous, audioId: id })) }}
      onSubtitle={id => { subtitlesConfigured.current = true; if (engine.current?.subtitleTracks.length) { engine.current.subtitleTrack = id; engine.current.subtitleDisplay = id >= 0 } else Array.from(video.current?.textTracks || []).filter(track => track.kind === 'subtitles' || track.kind === 'captions').forEach((track, index) => { track.mode = index === id ? 'showing' : 'disabled' }); setStream(previous => ({ ...previous, subtitleId: id })) }} />
    {error && <div role="alert" className={styles.error}><h3>Playback unavailable</h3><p>{error}</p></div>}
  </div>
}

type NativeAudioTrack = { label: string; language: string; enabled: boolean }
interface NativeAudioList extends EventTarget { readonly length: number; [index: number]: NativeAudioTrack }
type VideoWithAudio = HTMLVideoElement & { audioTracks?: NativeAudioList }
function nativeAudio(video: HTMLVideoElement) { return Array.from((video as VideoWithAudio).audioTracks || []) }
