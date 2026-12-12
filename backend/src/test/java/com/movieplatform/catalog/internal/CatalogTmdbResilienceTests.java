package com.movieplatform.catalog.internal;

import com.movieplatform.jobs.JobDeferred;
import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicLong;
import static org.assertj.core.api.Assertions.*;

class CatalogTmdbResilienceTests {
    @Test void opensAfterFiveFailuresAndAllowsOnlyOneProbe() {
        AtomicLong time = new AtomicLong();
        var breaker = new CatalogTmdbBreaker(time::get);
        for (int i=0; i<5; i++) breaker.failed(breaker.acquire());
        assertThatThrownBy(breaker::acquire).isInstanceOf(JobDeferred.class);
        time.set(Duration.ofSeconds(30).toNanos());
        var probe = breaker.acquire();
        assertThatThrownBy(breaker::acquire).isInstanceOf(JobDeferred.class);
        breaker.succeeded(probe);
        assertThatCode(breaker::acquire).doesNotThrowAnyException();
    }

    @Test void staleCallbackCannotCloseANewerOpenGeneration() {
        AtomicLong time = new AtomicLong();
        var breaker = new CatalogTmdbBreaker(time::get);
        var old = breaker.acquire();
        for (int i=0; i<5; i++) breaker.failed(breaker.acquire());
        breaker.succeeded(old);
        assertThatThrownBy(breaker::acquire).isInstanceOf(JobDeferred.class);
        time.set(Duration.ofSeconds(30).toNanos());
        breaker.failed(breaker.acquire());
        assertThatThrownBy(breaker::acquire).isInstanceOf(JobDeferred.class);
    }

    @Test void nontransientOutcomeResetsConsecutiveFailures() {
        var breaker = new CatalogTmdbBreaker(System::nanoTime);
        for (int i=0; i<4; i++) breaker.failed(breaker.acquire());
        breaker.succeeded(breaker.acquire());
        breaker.failed(breaker.acquire());
        assertThatCode(breaker::acquire).doesNotThrowAnyException();
    }

    @Test void retryGuidanceAndExponentialJitterStayBounded() {
        Instant now = Instant.parse("2026-12-11T00:00:00Z");
        assertThat(CatalogTmdbRetry.retryAfter("60", now)).isEqualTo(Duration.ofSeconds(60));
        assertThat(CatalogTmdbRetry.retryAfter("Fri, 11 Dec 2026 00:02:00 GMT", now)).isEqualTo(Duration.ofSeconds(120));
        assertThat(CatalogTmdbRetry.retryAfter("9999999999999999999999999999", now)).isEqualTo(Duration.ofMinutes(15));
        assertThat(CatalogTmdbRetry.retryAfter("-1", now)).isEqualTo(Duration.ZERO);
        assertThat(CatalogTmdbRetry.retryAfter("invalid", now)).isEqualTo(Duration.ZERO);
        assertThat(CatalogTmdbRetry.delay(1, Duration.ZERO)).isBetween(Duration.ofSeconds(1), Duration.ofSeconds(2));
        assertThat(CatalogTmdbRetry.delay(1000, Duration.ZERO)).isBetween(Duration.ofSeconds(150), Duration.ofMinutes(5));
        assertThat(CatalogTmdbRetry.delay(1, Duration.ofMinutes(15))).isEqualTo(Duration.ofMinutes(15));
    }
}
