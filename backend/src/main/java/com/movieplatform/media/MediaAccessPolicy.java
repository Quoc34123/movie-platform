package com.movieplatform.media;
import java.util.UUID;
/** Extension used before viewer cache/origin delivery; false denies access, failures fail closed. */
public interface MediaAccessPolicy { boolean permits(UUID playbackSession,UUID assetId); }
