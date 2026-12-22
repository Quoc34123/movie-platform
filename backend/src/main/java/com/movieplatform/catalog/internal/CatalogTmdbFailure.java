package com.movieplatform.catalog.internal;

import java.io.IOException;
import java.time.Duration;

/** Safe classification; provider bodies and credentials never enter error text. */
class CatalogTmdbFailure extends IOException {
    private final boolean transientFailure;
    private final Duration retryAfter;
    private final Integer providerStatus;
    CatalogTmdbFailure(boolean transientFailure, Duration retryAfter) {
        this(transientFailure, retryAfter, null);
    }
    CatalogTmdbFailure(boolean transientFailure, Duration retryAfter, Integer providerStatus) {
        super(transientFailure ? "Transient TMDB failure" : "Invalid TMDB response");
        this.transientFailure=transientFailure; this.retryAfter=retryAfter; this.providerStatus=providerStatus;
    }
    Integer providerStatus() { return providerStatus; }
    boolean transientFailure() { return transientFailure; }
    Duration retryAfter() { return retryAfter; }
}
