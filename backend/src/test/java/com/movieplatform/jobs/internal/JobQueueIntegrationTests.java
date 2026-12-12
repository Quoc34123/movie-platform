package com.movieplatform.jobs.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class JobQueueIntegrationTests {
    @Autowired JobQueue queue;
    @Autowired JobStore store;
    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager transactions;
    @Autowired ApplicationContext context;

    @BeforeEach
    void cleanDatabase() {
        jdbc.execute("CREATE TABLE IF NOT EXISTS queue_test_business_rows (id UUID PRIMARY KEY)");
        jdbc.execute("TRUNCATE platform_jobs, queue_test_business_rows");
    }

    private JobRequest request(String key) {
        return new JobRequest("foundation.noop", "{\"source\":\"test\"}", key);
    }

    private UUID enqueue(String key) {
        return new TransactionTemplate(transactions).execute(status -> queue.enqueue(request(key)));
    }

    @Test void breakerDeferralPreservesFinalAttemptAndRejectsStaleClaim() {
        UUID id = enqueue("defer-final");
        jdbc.update("UPDATE platform_jobs SET attempts=max_attempts-1 WHERE id=?", id);
        ClaimedJob last = store.claim(Duration.ofSeconds(10)).orElseThrow();
        assertThat(store.defer(last, Duration.ofSeconds(30))).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM platform_jobs WHERE id=?", String.class, id)).isEqualTo("queued");
        assertThat(jdbc.queryForObject("SELECT attempts=max_attempts-1 FROM platform_jobs WHERE id=?", Boolean.class, id)).isTrue();
        assertThat(store.defer(last, Duration.ofSeconds(30))).isFalse();
        jdbc.update("UPDATE platform_jobs SET available_at=clock_timestamp() WHERE id=?", id);
        ClaimedJob next = store.claim(Duration.ofSeconds(10)).orElseThrow();
        assertThat(next.attempt()).isEqualTo(last.attempt());
        assertThat(store.complete(last)).isFalse();
        assertThat(store.complete(next)).isTrue();
    }

    @Test
    void apiDoesNotCreateAJobPollingWorker() {
        assertThat(context.getBeanNamesForType(JobWorker.class)).isEmpty();
    }

    @Test
    void enqueueRequiresTheBusinessTransaction() {
        assertThatThrownBy(() -> queue.enqueue(request("outside-tx")))
                .isInstanceOf(IllegalTransactionStateException.class);
    }

    @Test
    void businessRollbackAlsoRollsBackTheQueuedJob() {
        assertThatThrownBy(() -> new TransactionTemplate(transactions).execute(status -> {
            jdbc.update("INSERT INTO queue_test_business_rows VALUES (?)", UUID.randomUUID());
            queue.enqueue(request("rollback"));
            throw new IllegalStateException("rollback business operation");
        })).isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM queue_test_business_rows", Integer.class)).isZero();
    }

    @Test
    void concurrentDuplicateSubmissionsCreateOnlyOneJob() throws Exception {
        var start = new CountDownLatch(1);
        var ids = new HashSet<UUID>();
        try (var executor = Executors.newFixedThreadPool(8)) {
            var results = new ArrayList<Future<UUID>>();
            for (int i = 0; i < 8; i++) {
                results.add(executor.submit(() -> {
                    start.await();
                    return enqueue("same-business-action");
                }));
            }
            start.countDown();
            for (var result : results) ids.add(result.get(15, TimeUnit.SECONDS));
        }
        assertThat(ids).hasSize(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs", Integer.class)).isEqualTo(1);
    }

    @Test
    void competingWorkersCannotClaimTheSameActiveJob() throws Exception {
        enqueue("competing");
        var start = new CountDownLatch(1);
        int winners = 0;
        try (var executor = Executors.newFixedThreadPool(8)) {
            var results = new ArrayList<Future<Boolean>>();
            for (int i = 0; i < 8; i++) {
                results.add(executor.submit(() -> {
                    start.await();
                    return store.claim(Duration.ofSeconds(30)).isPresent();
                }));
            }
            start.countDown();
            for (var result : results) if (result.get(15, TimeUnit.SECONDS)) winners++;
        }
        assertThat(winners).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT attempts FROM platform_jobs", Integer.class)).isEqualTo(1);
    }

    @Test
    void reclaimedLeaseRejectsEveryWriteFromTheOldWorker() {
        enqueue("crashed-worker");
        var first = store.claim(Duration.ofSeconds(30)).orElseThrow();
        jdbc.update("UPDATE platform_jobs SET lease_until = clock_timestamp() - interval '1 second'");
        var second = store.claim(Duration.ofSeconds(30)).orElseThrow();
        assertThat(second.id()).isEqualTo(first.id());
        assertThat(second.claimToken()).isNotEqualTo(first.claimToken());
        assertThat(second.attempt()).isEqualTo(2);
        assertThat(store.complete(first)).isFalse();
        assertThat(store.fail(first, Duration.ZERO, "old worker")).isFalse();
        assertThat(store.renew(first, Duration.ofSeconds(30))).isFalse();
        assertThat(store.complete(second)).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM platform_jobs", String.class)).isEqualTo("succeeded");
    }

    @Test
    void heartbeatExtendsTheLeaseAndAnExpiredClaimCannotComplete() {
        enqueue("heartbeat");
        var job = store.claim(Duration.ofSeconds(1)).orElseThrow();
        assertThat(store.renew(job, Duration.ofSeconds(30))).isTrue();
        assertThat(jdbc.queryForObject("SELECT lease_until > clock_timestamp() + interval '20 seconds' FROM platform_jobs", Boolean.class)).isTrue();
        jdbc.update("UPDATE platform_jobs SET lease_until = clock_timestamp() - interval '1 second'");
        assertThat(store.complete(job)).isFalse();
        assertThat(store.renew(job, Duration.ofSeconds(30))).isFalse();
    }

    @Test
    void failedJobsStopAfterThreeAttempts() {
        enqueue("retry");
        for (int attempt = 1; attempt <= 3; attempt++) {
            var job = store.claim(Duration.ofSeconds(30)).orElseThrow();
            assertThat(job.attempt()).isEqualTo(attempt);
            assertThat(store.fail(job, Duration.ZERO, "test failure")).isTrue();
        }
        assertThat(store.claim(Duration.ofSeconds(30))).isEmpty();
        assertThat(jdbc.queryForObject("SELECT status FROM platform_jobs", String.class)).isEqualTo("failed");
    }

    @Test
    void crashOnTheFinalAttemptBecomesFailedInsteadOfRemainingStuck() {
        enqueue("crash-every-time");
        for (int i = 0; i < 3; i++) {
            assertThat(store.claim(Duration.ofSeconds(30))).isPresent();
            jdbc.update("UPDATE platform_jobs SET lease_until = clock_timestamp() - interval '1 second'");
        }
        assertThat(store.claim(Duration.ofSeconds(30))).isEmpty();
        assertThat(jdbc.queryForObject("SELECT status FROM platform_jobs", String.class)).isEqualTo("failed");
    }
}
