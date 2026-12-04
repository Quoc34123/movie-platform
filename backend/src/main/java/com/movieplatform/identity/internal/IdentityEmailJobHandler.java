package com.movieplatform.identity.internal;

import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;

@Component
@Profile("worker")
class IdentityEmailJobHandler implements JobHandler {
    private final IdentityEmailDelivery delivery;
    IdentityEmailJobHandler(IdentityEmailDelivery delivery) { this.delivery=delivery; }
    @Override public String type() { return "identity.email"; }
    @Override public void handle(JobExecution execution) {
        var id=JsonMapper.builder().build().readTree(execution.payload()).get("tokenId").asText();
        delivery.deliver(UUID.fromString(id));
    }
}
