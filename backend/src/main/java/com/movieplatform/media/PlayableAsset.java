package com.movieplatform.media;

import java.util.UUID;

public record PlayableAsset(UUID assetId, UUID movieId, String manifestKey,String kind) {
    public PlayableAsset(UUID assetId,UUID movieId,String manifestKey) { this(assetId,movieId,manifestKey,"FULL"); }
}
