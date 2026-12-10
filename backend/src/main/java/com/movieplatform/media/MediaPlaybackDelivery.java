package com.movieplatform.media;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
/** Scoped private capability issuance for a caller that has authorized a playback session. */
public interface MediaPlaybackDelivery {
    Optional<MediaPlaybackGrant> issueViewer(UUID assetId,UUID playbackSession,Instant expiresAt);
}
