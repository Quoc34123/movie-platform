package com.movieplatform.playback;

import java.util.UUID;

/** Published synchronously inside the successful start transaction, including reused starts. */
public record PlaybackStarted(UUID sessionId,UUID profileId,UUID movieId,UUID assetId,String manifestKey,UUID writeEpoch) { }
