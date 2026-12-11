package com.movieplatform.media.internal;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

record UploadInput(UUID movieId, Long bytes, String contentType, String kind) {
    UploadInput(UUID movieId,Long bytes,String contentType) { this(movieId,bytes,contentType,"FULL"); }
}
record MediaAsset(UUID id, UUID movieId, String state, long bytes, String contentType, Instant expiresAt, Instant createdAt,String kind) {
    MediaAsset(UUID id,UUID movieId,String state,long bytes,String contentType,Instant expiresAt,Instant createdAt) { this(id,movieId,state,bytes,contentType,expiresAt,createdAt,"FULL"); }
}
record UploadGrant(MediaAsset asset, String uploadUrl, Map<String,String> headers) { }
record SignedUpload(String url, Map<String,String> headers) { }
record StoredObject(long bytes, String contentType, String etag) { }
record CleanupUpload(UUID id, String objectKey) { }

class MediaProblem extends RuntimeException {
    private final int status;
    MediaProblem(int status) { this.status = status; }
    int status() { return status; }
}
