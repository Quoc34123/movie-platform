package com.movieplatform.jobs;

import java.time.Duration;

/** No external attempt was made: return the claim's attempt and schedule later. */
public final class JobDeferred extends RuntimeException {
    private final Duration delay;
    public JobDeferred(Duration delay) {
        super("Job deferred before external attempt");
        this.delay = JobRetry.checkedDelay(delay);
    }
    public Duration delay() { return delay; }
}
