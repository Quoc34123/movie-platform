import { useEffect, useRef, useState } from 'react'
import type Hls from 'hls.js'
import type { MediaPreviewGrant } from '../../services/media'
import styles from './AdminUploads.module.css'

export function MediaPreview({ grant }: { grant: MediaPreviewGrant }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = video.current!
    let active = true
    let player: Hls | undefined
    let timer: number | undefined
    function dispose() {
      player?.destroy(); player = undefined
      element.pause(); element.removeAttribute('src'); element.load()
    }
    function fail(message: string) {
      if (!active) return
      dispose(); setError(message)
    }
    async function start() {
      const remaining = Date.parse(grant.expiresAt) - Date.now()
      if (!(remaining > 0 && remaining <= 125_000) || !/^\/media\/hls\/[0-9a-f-]+\/[0-9a-f-]+\/master\.m3u8$/.test(grant.manifestUrl)) {
        setError('Preview grant is invalid or expired. Open preview again.'); return
      }
      timer = window.setTimeout(() => fail('Preview expired. Open preview again to continue.'), remaining)
      if (element.canPlayType('application/vnd.apple.mpegurl')) { element.src = grant.manifestUrl; return }
      try {
        const { default: HlsPlayer } = await import('hls.js')
        if (!active || Date.parse(grant.expiresAt) <= Date.now()) return
        if (!HlsPlayer.isSupported()) { fail('HLS playback is not supported in this browser.'); return }
        player = new HlsPlayer({ maxBufferLength: 20, maxMaxBufferLength: 30 })
        player.on(HlsPlayer.Events.ERROR, (_event, data) => { if (data.fatal) fail('Preview unavailable. Open preview again or check the asset.') })
        player.loadSource(grant.manifestUrl); player.attachMedia(element)
      } catch { fail('Could not load the preview player. Please try again.') }
    }
    void start()
    return () => { active = false; window.clearTimeout(timer); dispose() }
  }, [grant])
  return <div className={styles.preview}><h3>Private Admin preview</h3><p>This preview expires at {new Date(grant.expiresAt).toLocaleTimeString()}. Open preview again for a new grant.</p>
    <video ref={video} controls playsInline preload="none" aria-label="Private Admin preview" onError={() => setError('Preview unavailable. Open preview again or check the asset.')} />
    {error && <p role="alert">{error}</p>}
  </div>
}
