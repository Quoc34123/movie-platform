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
    enum Stage { REDIS_READ, REDIS_ACQUIRE, REDIS_PUBLISH, REDIS_RELEASE, REVISION_ADMISSION, PAYLOAD_ADMISSION,
        REVISION_DATABASE, REVISION_WAIT, PAYLOAD_DATABASE, COORDINATION_WAIT, FALLBACK }
    enum Cause { TIMEOUT, CONNECTION, COMMAND, OTHER, CAPACITY, DEADLINE, INTERRUPTED }
    private final CatalogRevisionReads revisions;
    private final Semaphore loads=new Semaphore(8,true);
    private final JdbcTemplate revisionJdbc;
    private final TransactionTemplate read;
    private final MeterRegistry metrics;

    @Autowired CatalogCacheCoordination(JdbcTemplate jdbc, PlatformTransactionManager manager, MeterRegistry metrics) {
        this.metrics=metrics;
        revisionJdbc=new JdbcTemplate(java.util.Objects.requireNonNull(jdbc.getDataSource()));
        revisionJdbc.setQueryTimeout(1);
        revisions=new CatalogRevisionReads(() -> {
            event("revision_query");
            return revisionJdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1",Long.class);
        },count -> metrics.counter("movie.catalog.cache","event","revision_shared").increment(count),1024,java.time.Duration.ofMillis(100));
        read=new TransactionTemplate(manager);
        read.setReadOnly(true);
        read.setTimeout(1);
    }
    CatalogCacheCoordination(JdbcTemplate jdbc) {
        this(jdbc,new JdbcTransactionManager(java.util.Objects.requireNonNull(jdbc.getDataSource())),new SimpleMeterRegistry());
    }
    long revision(long deadline) {
        try {
            return revisions.read(deadline);
        } catch(CatalogRevisionReads.Rejected rejected) {
            switch(rejected.failure()) {
                case CAPACITY -> { event("rejected"); failure(Stage.REVISION_ADMISSION,Cause.CAPACITY); }
                case ADMISSION_DEADLINE -> { event("rejected"); failure(Stage.REVISION_ADMISSION,Cause.DEADLINE); }
                case ADMISSION_INTERRUPTED -> failure(Stage.REVISION_ADMISSION,Cause.INTERRUPTED);
                case QUERY_DEADLINE -> failure(Stage.REVISION_WAIT,Cause.DEADLINE);
                case QUERY_INTERRUPTED -> failure(Stage.REVISION_WAIT,Cause.INTERRUPTED);
            }
            throw new CatalogProblem(503);
        } catch(org.springframework.dao.DataAccessException failure) {
            failure(Stage.REVISION_DATABASE,failure); throw failure;
        }
    }
    <T> T load(long deadline,Supplier<T> supplier) {
        try {
            return admitted(loads,Stage.PAYLOAD_ADMISSION,deadline,() -> {
                event("load");
                return read.execute(status -> supplier.get());
            });
        } catch(org.springframework.dao.DataAccessException | org.springframework.transaction.TransactionException failure) {
            failure(Stage.PAYLOAD_DATABASE,failure); throw failure;
        }
    }
    void event(String event) { metrics.counter("movie.catalog.cache", "event",event).increment(); }
    void redisFailure(Stage stage,org.springframework.dao.DataAccessException failure) {
        // Release errors were deliberately absent from the legacy counter.
        if(stage!=Stage.REDIS_RELEASE) event("redis_unavailable");
        failure(stage,failure);
    }
    void failure(Stage stage,Cause cause) {
        metrics.counter("movie.catalog.cache.failure","stage",stage.name().toLowerCase(java.util.Locale.ROOT),
                "cause",cause.name().toLowerCase(java.util.Locale.ROOT)).increment();
    }
    private void failure(Stage stage,Throwable failure) {
        Cause cause=Cause.OTHER;
        // Bounded traversal also handles malformed cyclic cause chains without logging details.
        for(int depth=0;failure!=null && depth<16;depth++,failure=failure.getCause()) {
            if(failure instanceof org.springframework.dao.QueryTimeoutException
                    || failure instanceof io.lettuce.core.RedisCommandTimeoutException
                    || failure instanceof java.util.concurrent.TimeoutException
                    || failure instanceof java.sql.SQLTimeoutException
                    || failure instanceof org.springframework.transaction.TransactionTimedOutException) {
                cause=Cause.TIMEOUT; break;
            }
            if(failure instanceof org.springframework.data.redis.RedisConnectionFailureException
                    || failure instanceof org.springframework.jdbc.CannotGetJdbcConnectionException
                    || failure instanceof java.sql.SQLTransientConnectionException
                    || failure instanceof java.sql.SQLNonTransientConnectionException
                    || failure instanceof java.net.ConnectException) cause=Cause.CONNECTION;
            else if(failure instanceof io.lettuce.core.RedisCommandExecutionException && cause==Cause.OTHER) cause=Cause.COMMAND;
        }
        failure(stage,cause);
    }
    private <T> T admitted(Semaphore semaphore,Stage stage,long deadline,Supplier<T> work) {
        boolean acquired=false;
        try {
            long remaining=Math.min(TimeUnit.MILLISECONDS.toNanos(100),deadline-System.nanoTime());
            if(remaining<=0 || !(acquired=semaphore.tryAcquire(remaining,TimeUnit.NANOSECONDS))) {
                event("rejected");
                failure(stage,System.nanoTime()>=deadline ? Cause.DEADLINE : Cause.CAPACITY);
                throw new CatalogProblem(503);
            }
            return work.get();
        } catch(InterruptedException interrupted) {
            failure(stage,Cause.INTERRUPTED);
            Thread.currentThread().interrupt(); throw new CatalogProblem(503);
        } finally { if(acquired) semaphore.release(); }
    }
}
