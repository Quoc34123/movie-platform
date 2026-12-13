/** Keep automatically positioned native WebVTT captions above the control overlay.
 * Authored cue positions are preserved, and every change is restored on cleanup. */
export function positionSubtitles(video: HTMLVideoElement | null, controlsHeight: () => number, visible: boolean) {
  if (!video || typeof VTTCue === 'undefined') return
  const originals = new Map<VTTCue, { line: LineAndPositionSetting; snap: boolean }>()
  const tracks = new Set<TextTrack>()
  function position() {
    if (!video) return
    for (const track of Array.from(video.textTracks)) {
      if (!tracks.has(track)) { tracks.add(track); track.addEventListener('cuechange', position) }
      for (const cue of Array.from(track.activeCues || [])) {
        if (!(cue instanceof VTTCue)) continue
        if (!originals.has(cue)) { if (cue.line !== 'auto') continue; originals.set(cue, { line: cue.line, snap: cue.snapToLines }) }
        const original = originals.get(cue)!
        if (visible) { cue.snapToLines = false; cue.line = Math.max(5, 100 - controlsHeight() / Math.max(1, video.clientHeight) * 100 - 12) }
        else { cue.line = original.line; cue.snapToLines = original.snap }
      }
    }
  }
  position(); video.textTracks.addEventListener?.('addtrack', position); video.textTracks.addEventListener?.('change', position); window.addEventListener('resize', position)
  return () => { video.textTracks.removeEventListener?.('addtrack', position); video.textTracks.removeEventListener?.('change', position); window.removeEventListener('resize', position); for (const track of tracks) track.removeEventListener('cuechange', position); for (const [cue, original] of originals) { cue.line = original.line; cue.snapToLines = original.snap } }
}
