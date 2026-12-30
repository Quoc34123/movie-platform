package com.movieplatform.catalog.internal;

import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import com.movieplatform.jobs.JobRetry;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;
import java.time.Duration;

@Component
@Profile("worker")
class CatalogTmdbSeriesJobHandler implements JobHandler {
    private final CatalogTmdbSeriesImports imports;
    private final CatalogTmdbSeriesClient client;
    private final CatalogTmdbBreaker breaker;
    private final MeterRegistry metrics;
    CatalogTmdbSeriesJobHandler(CatalogTmdbSeriesImports imports, CatalogTmdbSeriesClient client,
                                CatalogTmdbBreaker breaker, MeterRegistry metrics) {
        this.imports=imports; this.client=client; this.breaker=breaker; this.metrics=metrics;
    }
    @Override public String type() { return "catalog.tmdb-series-import"; }
    @Override public void handle(JobExecution execution) throws Exception {
        var payload=JsonMapper.builder().build().readTree(execution.payload());
        var source=payload==null?null:payload.get("tmdbId");
        if(source==null || !source.isIntegralNumber() || !source.canConvertToInt() || source.intValue()<=0)
            throw new IllegalArgumentException("Invalid TMDB series job payload");
        int id=source.intValue();
        if(!imports.current(id,execution.id())) return;
        client.validate(id);
        var ticket=breaker.acquire();
        TmdbSeriesBundle bundle;
        try {
            bundle=client.load(id);
            breaker.succeeded(ticket);
        } catch(CatalogTmdbFailure failure) {
            if(!failure.transientFailure()) { breaker.succeeded(ticket); throw failure; }
            breaker.failed(ticket); throw retry(execution.attempt(),failure.retryAfter());
        } catch(java.io.IOException failure) {
            breaker.failed(ticket); throw retry(execution.attempt(),Duration.ZERO);
        } catch(InterruptedException interrupted) {
            breaker.failed(ticket); Thread.currentThread().interrupt(); throw interrupted;
        } catch(Exception failure) {
            breaker.succeeded(ticket); throw failure;
        }
        imports.complete(id,execution.id(),bundle);
    }
    private JobRetry retry(int attempt,Duration minimum) {
        metrics.counter("movie.catalog.tmdb","event","retry").increment();
        return new JobRetry(CatalogTmdbRetry.delay(attempt,minimum));
    }
}
