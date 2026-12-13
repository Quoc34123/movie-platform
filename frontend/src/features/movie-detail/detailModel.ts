import type { HomeMovie } from '../home/homeModel'
import type { Account } from '../../services/identity'
import type { WatchProgress } from '../../services/activity'
export interface Credit { id: string; name: string; role: string; image?: string }
export interface GalleryImage { src: string; caption: string }
export interface MovieDetails extends HomeMovie {
  originalTitle?: string; storyline?: string; country?: string; language?: string
  credits?: Credit[]; directors?: string[]; productionCompanies?: string[]
  gallery?: GalleryImage[]; reviews?: { id: string; author: string; text: string; rating?: number }[]
}
export type Access = 'signin' | 'verify' | 'profile' | 'checking' | 'unavailable' | 'upgrade' | 'allowed'
export function movieAccess(account: Account | null, profileId: string | undefined, premium: boolean | undefined, error = false): Access {
  if (!account) return 'signin'
  if (!account.emailVerified) return 'verify'
  if (!profileId || !account.profiles.some(profile => profile.id === profileId)) return 'profile'
  if (error) return 'unavailable'
  if (premium === undefined) return 'checking'
  return premium ? 'allowed' : 'upgrade'
}
export function resumeAvailable(progress?: WatchProgress | null) { return !!progress && !progress.completed && progress.positionSeconds > 0 && progress.durationSeconds > progress.positionSeconds }
export function movieUrl(id: string) { return `${window.location.origin}/movies/${encodeURIComponent(id)}` }
