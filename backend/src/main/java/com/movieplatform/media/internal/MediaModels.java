package com.movieplatform.media.internal;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

record UploadInput(UUID movieId, Long bytes, String contentType) { }
record MediaAsset(UUID id, UUID movieId, String state, long bytes, String contentType, Instant expiresAt, Instant createdAt) { }
record UploadGrant(MediaAsset asset, String uploadUrl, Map<String,String> headers) { }
record SignedUpload(String url, Map<String,String> headers) { }
record StoredObject(long bytes, String contentType, String etag) { }
record CleanupUpload(UUID id, String objectKey) { }

class MediaProblem extends RuntimeException {
    private final int status;
    MediaProblem(int status) { this.status = status; }
    int status() { return status; }
}
