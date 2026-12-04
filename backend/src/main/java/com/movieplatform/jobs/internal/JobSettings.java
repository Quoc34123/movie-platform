package com.movieplatform.jobs.internal;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@ConfigurationProperties("movie.jobs")
record JobSettings(Duration lease, Duration retryDelay) {
    JobSettings {
        if (lease == null || lease.compareTo(Duration.ofSeconds(3)) < 0
                || retryDelay == null || retryDelay.isNegative()) {
            throw new IllegalArgumentException("Job lease must be at least 3s and retry-delay non-negative");
        }
    }
}
