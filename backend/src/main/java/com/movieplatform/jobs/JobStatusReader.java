package com.movieplatform.jobs;

import java.util.UUID;

/** Read only execution state, without exposing job payloads or internal diagnostics. */
public interface JobStatusReader {
    /** queued, processing, succeeded, failed; null when no job exists. */
    String status(UUID jobId);
}
