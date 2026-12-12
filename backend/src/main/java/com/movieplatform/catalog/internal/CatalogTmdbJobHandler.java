package com.movieplatform.catalog.internal;

import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import com.movieplatform.jobs.JobRetry;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.UUID;

@Component
@Profile("worker")
class CatalogTmdbJobHandler implements JobHandler {
    private final CatalogTmdbSync sync;
    private final CatalogTmdbClient client;
    private final CatalogTmdbBreaker breaker;
    private final MeterRegistry metrics;
    private final JsonMapper json = JsonMapper.builder().build();

    CatalogTmdbJobHandler(CatalogTmdbSync sync, CatalogTmdbClient client, CatalogTmdbBreaker breaker, MeterRegistry metrics) {
        this.sync = sync;
        this.client = client;
        this.breaker=breaker; this.metrics=metrics;
    }

    @Override public String type() { return "catalog.tmdb-sync"; }

    @Override public void handle(JobExecution execution) throws Exception {
        JsonNode payload = json.readTree(execution.payload());
        if (payload == null || payload.get("movieId") == null || payload.get("tmdbId") == null
                || payload.get("generation") == null) throw new IllegalArgumentException("Invalid TMDB job payload");
        UUID movieId = UUID.fromString(payload.get("movieId").asText());
        int tmdbId = payload.get("tmdbId").asInt();
        long generation = payload.get("generation").asLong();
        if (tmdbId <= 0 || generation <= 0) throw new IllegalArgumentException("Invalid TMDB job payload");
        if (!sync.isCurrent(movieId, generation)) return;
        client.validate(tmdbId);
        var ticket=breaker.acquire();
        TmdbDetails details;
        try {
            details=client.fetch(tmdbId);
            breaker.succeeded(ticket);
        } catch (CatalogTmdbFailure failure) {
            if (!failure.transientFailure()) { breaker.succeeded(ticket); throw failure; }
            breaker.failed(ticket);
            throw retry(execution.attempt(), failure.retryAfter());
        } catch (java.io.IOException failure) {
            breaker.failed(ticket);
            throw retry(execution.attempt(), java.time.Duration.ZERO);
        } catch (InterruptedException interrupted) {
            breaker.failed(ticket);
            Thread.currentThread().interrupt();
            throw interrupted;
        } catch (Exception failure) {
            breaker.succeeded(ticket);
            throw failure;
        }
        sync.apply(movieId, generation, details);
    }

    private JobRetry retry(int attempt, java.time.Duration minimum) {
        metrics.counter("movie.catalog.tmdb", "event", "retry").increment();
        return new JobRetry(CatalogTmdbRetry.delay(attempt, minimum));
    }
}
