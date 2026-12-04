package com.movieplatform.jobs;

import java.util.Objects;

/** Payloads contain references, never secrets; a deduplication key identifies one business action. */
public record JobRequest(String type, String payload, String deduplicationKey) {
    public JobRequest {
        Objects.requireNonNull(type, "type");
        Objects.requireNonNull(payload, "payload");
        Objects.requireNonNull(deduplicationKey, "deduplicationKey");
        if (type.isBlank() || type.length() > 100 || deduplicationKey.isBlank()
                || deduplicationKey.length() > 200 || payload.isBlank() || payload.length() > 65536) {
            throw new IllegalArgumentException("Invalid job type, JSON payload or deduplication key");
        }
    }
}
