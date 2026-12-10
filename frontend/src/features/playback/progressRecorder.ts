import { ApiError, identity } from '../../services/identity'
import { playbackWrite } from './playbackLifecycle'

export type Position = { positionSeconds: number; durationSeconds: number }

export class ProgressRecorder {
  readonly resumePosition: number
  readonly initialWarning: string
  private snapshot: Position | null = null
  private saved: Position | null = null
  private sequence = 0
  private disabled: boolean
  private readonly profile: string
  private readonly movie: string
  private readonly session: string
  private readonly epoch: string | null
  private readonly onWarning: (message: string) => void
  constructor(profile: string, movie: string, session: string,
    epoch: string | null, resume: number, warning: string, onWarning: (message: string) => void) {
    this.profile = profile; this.movie = movie; this.session = session; this.epoch = epoch; this.onWarning = onWarning
    this.resumePosition = resume; this.initialWarning = warning; this.disabled = epoch === null
  }
  position = (value: Position) => {
    if (Number.isFinite(value.positionSeconds) && Number.isFinite(value.durationSeconds) && value.durationSeconds > 0 && value.durationSeconds <= 86400
      && value.positionSeconds >= 0 && value.positionSeconds <= value.durationSeconds) this.snapshot = value
  }
  flush = () => {
    const value = this.snapshot
    if (this.disabled || !value) return
    const sequence = ++this.sequence
    void playbackWrite(async () => {
      if (this.disabled || (this.saved?.positionSeconds === value.positionSeconds && this.saved.durationSeconds === value.durationSeconds)) return
      try {
        await identity.saveProgress(this.profile, this.movie, { sessionId: this.session, writeEpoch: this.epoch!, sequence, ...value })
        this.saved = value; this.onWarning('')
      } catch (error) {
        if (error instanceof ApiError && [403, 404, 409].includes(error.status)) {
          this.disabled = true
          this.onWarning('Your session changed or no longer has access. Start playback again to resume saving.')
        } else this.onWarning('Could not save your latest position. We will retry while you watch; your last saved position is retained.')
      }
    }).catch(() => { this.onWarning('Could not save your latest position. Please try starting playback again.') })
  }
}

export async function progressRecorder(profile: string, movie: string, session: string, startEpoch: string | null | undefined, onWarning: (message: string) => void): Promise<ProgressRecorder> {
  try {
    const progress = await identity.watchProgress(profile, movie)
    if (!startEpoch || progress.sessionId !== session || progress.writeEpoch !== startEpoch) return new ProgressRecorder(profile, movie, session, null, 0,
      'Another playback session is saving this film. Start again to save progress here.', onWarning)
    return new ProgressRecorder(profile, movie, session, progress.writeEpoch, progress.completed ? 0 : progress.positionSeconds, '', onWarning)
  } catch {
    return new ProgressRecorder(profile, movie, session, null, 0,
      'Could not restore your saved position. Playback starts from the beginning; start again to retry progress saving.', onWarning)
  }
}
