import { validateSource } from '../../../services/media'
import type { MediaAsset } from '../../../services/media'
export interface MediaTitle { id: string; title: string }
export function mediaName(asset: MediaAsset, content?: MediaTitle) { return content?.title.trim() || asset.fileName?.trim() || `Video ${asset.id}` }
export const mediaStates: Record<string, string> = { pending_upload: 'Awaiting upload', uploaded: 'Queued', processing: 'Processing', ready: 'Ready', failed: 'Failed', abandoned: 'Abandoned' }
export const stateLabel = (state: string) => mediaStates[state] || 'Unknown'
export function fileSize(bytes: number) { return bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(2)} GiB` : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MiB` : `${(bytes / 1024).toFixed(1)} KiB` }
export function validFile(file: File) { validateSource(file); if (!file.name.trim() || Array.from(file.name).length > 255 || /[\\/\p{Cc}]/u.test(file.name) || Array.from(file.name).some(char => { const code = char.codePointAt(0)!; return code >= 0xd800 && code <= 0xdfff })) throw new Error('Use a file name of 1 to 255 characters without path separators or control characters.') }
export const dateLabel = (date?: string | null) => date && Number.isFinite(Date.parse(date)) ? new Date(date).toLocaleString() : 'Not confirmed'
