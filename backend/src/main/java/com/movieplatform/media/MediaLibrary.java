package com.movieplatform.media;

import java.util.Optional;
import java.util.UUID;

/** Internal module contract for authorized delivery; never exposes a public storage URL. */
public interface MediaLibrary {
    Optional<PlayableAsset> findPlayable(UUID assetId);
    /** Latest ready source explicitly classified as a full film. Never returns a trailer. */
    Optional<PlayableAsset> findLatestFullMovie(UUID movieId);
    Optional<PlayableAsset> findLatestTrailer(UUID movieId);
}
