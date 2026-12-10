package com.movieplatform.playback;

import java.util.UUID;

/** Live checkpoint authorization; caller must have an existing transaction. Does not renew playback. */
public interface PlaybackProgressAccess {
    ProgressSource authorize(UUID account,UUID login,UUID session,UUID profile,UUID movie);
    record ProgressSource(UUID assetId,String manifestKey) { }
}
