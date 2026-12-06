package com.movieplatform.billing.internal;

import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;

@Configuration(proxyBeanMethods=false) @Profile("worker")
class BillingWorkers {
    @Bean JobHandler billingSyncHandler(Billing billing,JsonMapper json) {
        return new JobHandler() {
            public String type() { return "billing.sync"; }
            public void handle(JobExecution job) { billing.sync(json.readTree(job.payload()).path("eventId").asText()); }
        };
    }
    @Bean JobHandler billingCancelHandler(Billing billing,JsonMapper json) {
        return new JobHandler() {
            public String type() { return "billing.cancel"; }
            public void handle(JobExecution job) { billing.performCancellation(UUID.fromString(json.readTree(job.payload()).path("accountId").asText())); }
        };
    }
}
