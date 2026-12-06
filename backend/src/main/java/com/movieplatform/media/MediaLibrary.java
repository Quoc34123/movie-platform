package com.movieplatform.media;

import java.util.Optional;
import java.util.UUID;

/** Internal module contract for authorized delivery; never exposes a public storage URL. */
public interface MediaLibrary {
    Optional<PlayableAsset> findPlayable(UUID assetId);
}
