package com.movieplatform.catalog.internal;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.JdbcTransactionManager;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/** Local admission; no database connection is held during Redis coordination. */
@Component
class CatalogCacheCoordination {
    private final Semaphore revisions=new Semaphore(16,true);
    private final Semaphore loads=new Semaphore(8,true);
    private final JdbcTemplate revisionJdbc;
    private final TransactionTemplate read;
    private final MeterRegistry metrics;

    @Autowired CatalogCacheCoordination(JdbcTemplate jdbc, PlatformTransactionManager manager, MeterRegistry metrics) {
        this.metrics=metrics;
        revisionJdbc=new JdbcTemplate(java.util.Objects.requireNonNull(jdbc.getDataSource()));
        revisionJdbc.setQueryTimeout(1);
        read=new TransactionTemplate(manager);
        read.setReadOnly(true);
        read.setTimeout(1);
    }
    CatalogCacheCoordination(JdbcTemplate jdbc) {
        this(jdbc,new JdbcTransactionManager(java.util.Objects.requireNonNull(jdbc.getDataSource())),new SimpleMeterRegistry());
    }
    long revision(long deadline) {
        return admitted(revisions,deadline,() -> revisionJdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1",Long.class));
    }
    <T> T load(long deadline,Supplier<T> supplier) {
        return admitted(loads,deadline,() -> {
            event("load");
            return read.execute(status -> supplier.get());
        });
    }
    void event(String event) { metrics.counter("movie.catalog.cache", "event",event).increment(); }
    private <T> T admitted(Semaphore semaphore,long deadline,Supplier<T> work) {
        boolean acquired=false;
        try {
            long remaining=Math.min(TimeUnit.MILLISECONDS.toNanos(100),deadline-System.nanoTime());
            if(remaining<=0 || !(acquired=semaphore.tryAcquire(remaining,TimeUnit.NANOSECONDS))) {
                event("rejected"); throw new CatalogProblem(503);
            }
            return work.get();
        } catch(InterruptedException interrupted) {
            Thread.currentThread().interrupt(); throw new CatalogProblem(503);
        } finally { if(acquired) semaphore.release(); }
    }
}
