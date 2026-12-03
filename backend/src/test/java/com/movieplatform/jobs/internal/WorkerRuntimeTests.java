package com.movieplatform.jobs.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobHandler;
import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = {
        "movie.jobs.lease=3s", "movie.jobs.poll-interval=100", "movie.jobs.retry-delay=100ms"
})
@ActiveProfiles("worker")
@Import({TestcontainersConfiguration.class, WorkerRuntimeTests.Handlers.class})
@DirtiesContext
class WorkerRuntimeTests {
    @Autowired ApplicationContext context;
    @Autowired JobQueue queue;
    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager transactions;
    @Autowired SlowHandler slowHandler;

    @Test
    void workerRunsWithoutAWebServerAndHeartbeatsLongRunningWork() throws Exception {
        assertThat(context).isNotInstanceOf(WebApplicationContext.class);
        UUID id = new TransactionTemplate(transactions).execute(status -> queue.enqueue(
                new JobRequest("test.slow", "{}", "heartbeat-runtime")));
        try {
            assertThat(slowHandler.started.await(10, TimeUnit.SECONDS)).isTrue();
            // Wait past the original 3s lease while a competing worker tries to reclaim the job.
            await().during(Duration.ofSeconds(4)).atMost(Duration.ofSeconds(7)).untilAsserted(() -> {
                assertThat(context.getBean(JobStore.class).claim(Duration.ofSeconds(3))).isEmpty();
                assertThat(jdbc.queryForObject("SELECT status FROM platform_jobs WHERE id = ?", String.class, id))
                        .isEqualTo("processing");
            });
        } finally {
            slowHandler.release.countDown();
        }
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> {
            assertThat(jdbc.queryForObject("SELECT status FROM platform_jobs WHERE id = ?", String.class, id))
                    .isEqualTo("succeeded");
            assertThat(jdbc.queryForObject("SELECT attempts FROM platform_jobs WHERE id = ?", Integer.class, id))
                    .isEqualTo(1);
        });
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class Handlers {
        @Bean SlowHandler slowHandler() { return new SlowHandler(); }
    }

    static class SlowHandler implements JobHandler {
        final CountDownLatch started = new CountDownLatch(1);
        final CountDownLatch release = new CountDownLatch(1);

        @Override public String type() { return "test.slow"; }

        @Override
        public void handle(JobExecution execution) throws Exception {
            started.countDown();
            if (!release.await(15, TimeUnit.SECONDS)) throw new IllegalStateException("Test handler timed out");
        }
    }
}
