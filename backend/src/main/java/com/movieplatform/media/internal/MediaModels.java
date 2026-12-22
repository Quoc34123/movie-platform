package com.movieplatform.media.internal;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

record UploadInput(UUID movieId, Long bytes, String contentType, String kind, String fileName) {
    UploadInput(UUID movieId,Long bytes,String contentType,String kind) { this(movieId,bytes,contentType,kind,null); }
    UploadInput(UUID movieId,Long bytes,String contentType) { this(movieId,bytes,contentType,"FULL",null); }
}
record MediaAsset(UUID id, UUID movieId, String state, long bytes, String contentType, Instant expiresAt, Instant createdAt,String kind,String fileName,Instant uploadedAt,String uploadMode) {
    MediaAsset(UUID id,UUID movieId,String state,long bytes,String contentType,Instant expiresAt,Instant createdAt,String kind) { this(id,movieId,state,bytes,contentType,expiresAt,createdAt,kind,null,null,"SINGLE"); }
    MediaAsset(UUID id,UUID movieId,String state,long bytes,String contentType,Instant expiresAt,Instant createdAt) { this(id,movieId,state,bytes,contentType,expiresAt,createdAt,"FULL",null,null,"SINGLE"); }
}
record MultipartInput(UUID movieId, Long bytes, String contentType, String kind, String fileName, String sourceFingerprint) {
    UploadInput upload() { return new UploadInput(movieId,bytes,contentType,kind,fileName); }
}
record MultipartFingerprint(String sourceFingerprint) { }
record MultipartPart(int partNumber, long bytes, boolean uploaded, String uploadUrl, Map<String,String> headers) { }
record MultipartGrant(MediaAsset asset, long partSize, java.util.List<MultipartPart> parts) { }
record ProviderPart(int partNumber, long bytes, String etag) { }
record MediaAssetPage(java.util.List<MediaAsset> items, UUID nextCursor) { }
record UploadGrant(MediaAsset asset, String uploadUrl, Map<String,String> headers) { }
record SignedUpload(String url, Map<String,String> headers) { }
record StoredObject(long bytes, String contentType, String etag, String identity) { StoredObject(long bytes,String contentType,String etag) { this(bytes,contentType,etag,null); } }
record CleanupUpload(UUID id, String objectKey, boolean deletion, String uploadId) { CleanupUpload(UUID id,String key,boolean deletion) { this(id,key,deletion,null); } }

class MediaProblem extends RuntimeException {
    private final int status;
    MediaProblem(int status) { this.status = status; }
    int status() { return status; }
}
