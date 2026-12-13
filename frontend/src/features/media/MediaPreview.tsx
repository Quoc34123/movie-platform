import type { MediaPreviewGrant } from '../../services/media'
import { MediaPlayer } from './MediaPlayer'

export function MediaPreview({ grant }: { grant: MediaPreviewGrant }) {
  return <><MediaPlayer key={`${grant.manifestUrl}:${grant.expiresAt}`} grant={grant} label="Private Admin preview" expiredText="Preview expired. Open preview again to continue." failureText="Preview unavailable. Open preview again or check the asset." />
    <p>Open preview again for a new grant.</p></>
}
