package com.movieplatform.identity.internal;

import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;

@Component
@Profile("worker")
class IdentityDeletionJobHandler implements JobHandler {
    private final IdentityDeletion deletion;
    private final JsonMapper json;
    IdentityDeletionJobHandler(IdentityDeletion deletion,JsonMapper json) { this.deletion=deletion; this.json=json; }
    @Override public String type() { return "identity.delete-account"; }
    @Override public void handle(JobExecution job) { deletion.complete(UUID.fromString(json.readTree(job.payload()).path("accountId").asText())); }
}
