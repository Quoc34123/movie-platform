package com.movieplatform.jobs;

import java.time.Duration;

/** Retry a failed attempt after a safe, bounded provider-specific delay. */
public final class JobRetry extends RuntimeException {
    private final Duration delay;
    public JobRetry(Duration delay) {
        super("Retryable job failure");
        this.delay = checkedDelay(delay);
    }
    public Duration delay() { return delay; }
    static Duration checkedDelay(Duration delay) {
        if (delay == null || delay.isNegative() || delay.isZero() || delay.compareTo(Duration.ofMinutes(15)) > 0)
            throw new IllegalArgumentException("Job delay must be positive and at most fifteen minutes");
        return delay;
    }
}
