package com.movieplatform.jobs;

import java.util.UUID;

/** Enqueue in the caller's existing business transaction. Delivery is at least once. */
public interface JobQueue {
    UUID enqueue(JobRequest request);
}
