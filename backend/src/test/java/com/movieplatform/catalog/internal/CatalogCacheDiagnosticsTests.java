package com.movieplatform.catalog.internal;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.PlatformTransactionManager;
import javax.sql.DataSource;
import java.sql.SQLTransientConnectionException;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class CatalogCacheDiagnosticsTests {
    @Test void transactionConnectionFailureIsClassifiedWithoutExecutingTheSupplier() {
        checkTransactionFailure(new SQLTransientConnectionException("fixture acquisition"),"connection");
    }

    @Test void timeoutInsideATransactionConnectionWrapperTakesPrecedence() {
        checkTransactionFailure(new SQLTransientConnectionException("wrapper",new java.sql.SQLTimeoutException("fixture timeout")),"timeout");
    }

    private void checkTransactionFailure(Throwable cause,String expectedCause) {
        var metrics=new SimpleMeterRegistry();
        var manager=mock(PlatformTransactionManager.class);
        var failure=new CannotCreateTransactionException("fixture begin",cause);
        when(manager.getTransaction(any())).thenThrow(failure);
        var coordination=new CatalogCacheCoordination(new JdbcTemplate(mock(DataSource.class)),manager,metrics);
        assertThatThrownBy(() -> coordination.load(System.nanoTime()+TimeUnit.SECONDS.toNanos(5),() -> {
            throw new AssertionError("supplier must not execute");
        })).isSameAs(failure);
        var counter=metrics.find("movie.catalog.cache.failure").tags("stage","payload_database","cause",expectedCause).counter();
        assertThat(counter).isNotNull();
        assertThat(counter.count()).isEqualTo(1);
    }
}
