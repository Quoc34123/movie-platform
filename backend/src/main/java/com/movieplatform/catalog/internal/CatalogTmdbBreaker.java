package com.movieplatform.catalog.internal;

import com.movieplatform.jobs.JobDeferred;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import java.time.Duration;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.LongSupplier;

/** Worker-local protection, not a distributed provider quota. */
@Component
@Profile("worker")
class CatalogTmdbBreaker {
    record Ticket(long generation, boolean probe) {}
    private final LongSupplier time;
    private final MeterRegistry metrics;
    private int failures;
    private long generation;
    private long openUntil;
    private boolean probing;

    @Autowired CatalogTmdbBreaker(MeterRegistry metrics) { this(System::nanoTime, metrics); }
    CatalogTmdbBreaker(LongSupplier time) { this(time, new SimpleMeterRegistry()); }
    private CatalogTmdbBreaker(LongSupplier time, MeterRegistry metrics) { this.time=time; this.metrics=metrics; }

    synchronized Ticket acquire() {
        if (failures >= 5) {
            long remaining = openUntil - time.getAsLong();
            if (remaining > 0 || probing) {
                metrics.counter("movie.catalog.tmdb", "event", "deferred").increment();
                long millis = probing ? 1000 : Math.max(1, Duration.ofNanos(remaining).toMillis());
                throw new JobDeferred(Duration.ofMillis(millis + ThreadLocalRandom.current().nextLong(25, 76)));
            }
            probing = true;
            return new Ticket(generation, true);
        }
        return new Ticket(generation, false);
    }

    synchronized void succeeded(Ticket ticket) {
        if (ticket.generation()!=generation) return;
        failures=0;
        probing=false;
        if (ticket.probe()) generation++;
    }

    synchronized void failed(Ticket ticket) {
        if (ticket.generation()!=generation) return;
        if (++failures >= 5) {
            failures=5;
            probing=false;
            openUntil=time.getAsLong()+Duration.ofSeconds(30).toNanos();
            generation++;
            metrics.counter("movie.catalog.tmdb", "event", "opened").increment();
        }
    }
}
