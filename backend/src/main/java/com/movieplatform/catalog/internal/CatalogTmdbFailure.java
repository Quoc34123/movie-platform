package com.movieplatform.catalog.internal;

import java.io.IOException;
import java.time.Duration;

/** Safe classification; provider bodies and credentials never enter error text. */
class CatalogTmdbFailure extends IOException {
    private final boolean transientFailure;
    private final Duration retryAfter;
    CatalogTmdbFailure(boolean transientFailure, Duration retryAfter) {
        super(transientFailure ? "Transient TMDB failure" : "Invalid TMDB response");
        this.transientFailure=transientFailure; this.retryAfter=retryAfter;
    }
    boolean transientFailure() { return transientFailure; }
    Duration retryAfter() { return retryAfter; }
}
