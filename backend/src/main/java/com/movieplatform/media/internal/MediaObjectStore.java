package com.movieplatform.media.internal;

import java.time.Duration;

/** Private storage boundary. Never log grants, credentials or provider responses. */
interface MediaObjectStore {
    SignedUpload grant(String key, long bytes, String contentType, Duration ttl);
    String beginMultipart(String key, String contentType, String identity);
    java.util.List<ProviderPart> listParts(String key, String uploadId);
    SignedUpload grantPart(String key, String uploadId, int number, long bytes, Duration ttl);
    void completeMultipart(String key, String uploadId, java.util.List<ProviderPart> parts);
    void abortMultipart(String key, String uploadId);
    StoredObject head(String key);
    void delete(String key);
}
