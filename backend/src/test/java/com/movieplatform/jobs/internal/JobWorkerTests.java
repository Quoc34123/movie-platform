package com.movieplatform.jobs.internal;

import com.movieplatform.jobs.*;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Executors;
import static org.mockito.Mockito.*;

class JobWorkerTests {
    @Test void routesRetryAndDeferWithoutCompletingTheJob() {
        for (boolean defer : List.of(false, true)) {
            JobStore store = mock(JobStore.class);
            ClaimedJob job = new ClaimedJob(UUID.randomUUID(), "test", "{}", 5, UUID.randomUUID());
            when(store.claim(any())).thenReturn(Optional.of(job));
            Duration delay = Duration.ofSeconds(42);
            JobHandler handler = new JobHandler() {
                public String type() { return "test"; }
                public void handle(JobExecution execution) {
                    if (defer) throw new JobDeferred(delay);
                    throw new JobRetry(delay);
                }
            };
            try (var scheduler = Executors.newSingleThreadScheduledExecutor()) {
                new JobWorker(store, new JobSettings(Duration.ofSeconds(30), Duration.ofSeconds(1)), scheduler, List.of(handler)).poll();
            }
            if (defer) verify(store).defer(job, delay);
            else verify(store).fail(job, delay, "JobRetry");
            verify(store, never()).complete(any());
        }
    }
}
