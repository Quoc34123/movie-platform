package com.movieplatform.media.internal;

import java.time.Duration;

/** Private storage boundary. Never log grants, credentials or provider responses. */
interface MediaObjectStore {
    SignedUpload grant(String key, long bytes, String contentType, Duration ttl);
    StoredObject head(String key);
    void delete(String key);
}
