package com.movieplatform.jobs.internal;

import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** A side-effect-free smoke-test handler; business handlers belong to their owning modules. */
@Component
@Profile("worker")
class NoopJobHandler implements JobHandler {
    @Override
    public String type() {
        return "foundation.noop";
    }

    @Override
    public void handle(JobExecution execution) {
        // Successful dispatch is recorded by the worker's fenced completion.
    }
}
