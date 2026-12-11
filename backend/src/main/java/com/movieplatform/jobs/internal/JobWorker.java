package com.movieplatform.jobs.internal;

import com.movieplatform.jobs.JobHandler;
import com.movieplatform.jobs.JobDeferred;
import com.movieplatform.jobs.JobRetry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.stream.Collectors;

@Component
@Profile("worker")
class JobWorker {
    private static final Logger log = LoggerFactory.getLogger(JobWorker.class);
    private final JobStore store;
    private final JobSettings settings;
    private final ScheduledExecutorService heartbeats;
    private final Map<String, JobHandler> handlers;

    JobWorker(JobStore store, JobSettings settings, ScheduledExecutorService jobHeartbeatExecutor,
              List<JobHandler> handlers) {
        this.store = store;
        this.settings = settings;
        this.heartbeats = jobHeartbeatExecutor;
        this.handlers = handlers.stream().collect(Collectors.toUnmodifiableMap(JobHandler::type, Function.identity()));
    }

    @Scheduled(fixedDelayString = "${movie.jobs.poll-interval:1000}", initialDelayString = "${movie.jobs.poll-interval:1000}")
    void poll() {
        store.claim(settings.lease()).ifPresent(this::process);
    }

    private void process(ClaimedJob job) {
        long interval = settings.lease().toMillis() / 3;
        var heartbeat = heartbeats.scheduleAtFixedRate(() -> {
            try {
                if (!store.renew(job, settings.lease())) log.warn("Lease lost for job {}", job.id());
            } catch (Exception exception) {
                log.warn("Heartbeat failed for job {} ({})", job.id(), exception.getClass().getSimpleName());
            }
        }, interval, interval, TimeUnit.MILLISECONDS);
        try {
            var handler = handlers.get(job.type());
            if (handler == null) throw new IllegalStateException("No handler registered for job type");
            handler.handle(job.execution());
            if (store.complete(job)) log.info("Job {} succeeded", job.id());
            else log.warn("Discarded completion for expired job {}", job.id());
        } catch (JobDeferred deferred) {
            if (store.defer(job, deferred.delay())) log.info("Job {} deferred before provider attempt", job.id());
            else log.warn("Discarded deferral for expired job {}", job.id());
        } catch (JobRetry retry) {
            store.fail(job, retry.delay(), "JobRetry");
            log.warn("Job {} attempt {} scheduled for retry", job.id(), job.attempt());
        } catch (Exception exception) {
            store.fail(job, settings.retryDelay(), exception.getClass().getSimpleName());
            log.warn("Job {} attempt {} failed ({})", job.id(), job.attempt(), exception.getClass().getSimpleName());
        } finally {
            heartbeat.cancel(false);
        }
    }
}
