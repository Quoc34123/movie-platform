package com.movieplatform.jobs.internal;

import com.movieplatform.jobs.JobExecution;

import java.util.UUID;

record ClaimedJob(UUID id, String type, String payload, int attempt, UUID claimToken) {
    JobExecution execution() {
        return new JobExecution(id, type, payload, attempt);
    }
}
