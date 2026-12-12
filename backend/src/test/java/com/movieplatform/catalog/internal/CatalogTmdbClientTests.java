package com.movieplatform.catalog.internal;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CatalogTmdbClientTests {
    private HttpServer server;
    private String baseUrl;
    private final AtomicReference<String> response = new AtomicReference<>();
    private final AtomicReference<Integer> status = new AtomicReference<>(200);
    private final AtomicReference<String> authorization = new AtomicReference<>();
    private final AtomicReference<String> retryAfter = new AtomicReference<>();

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/3/movie/11", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            if(retryAfter.get()!=null) exchange.getResponseHeaders().set("Retry-After",retryAfter.get());
            byte[] data = response.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status.get(), data.length);
            try (var stream = exchange.getResponseBody()) { stream.write(data); }
        });
        server.start();
        baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/3";
        response.set("{\"id\":11,\"title\":\"Updated\",\"overview\":\"Plain text\",\"release_date\":\"2014-11-05\"}");
    }

    @AfterEach void stop() { server.stop(0); }

    @Test void fetchesBoundedDetailsWithServerSideBearer() throws Exception {
        TmdbDetails details = new CatalogTmdbClient(baseUrl, "test-token").fetch(11);
        assertThat(details).isEqualTo(new TmdbDetails("Updated", "Plain text", 2014));
        assertThat(authorization.get()).isEqualTo("Bearer test-token");
    }

    @Test void invalidAndOversizedResponsesNeverBecomeMovieFields() {
        CatalogTmdbClient client = new CatalogTmdbClient(baseUrl, "test-token");
        status.set(503);
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
        status.set(200);
        response.set("{\"id\":12,\"title\":\"Wrong movie\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
        response.set("{\"id\":11,\"title\":\"Updated\",\"overview\":\"" + "x".repeat(140_000) + "\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
    }

    @Test void missingTokenDoesNotMakeNetworkRequest() {
        assertThatThrownBy(() -> new CatalogTmdbClient(baseUrl, "").fetch(11)).isInstanceOf(IllegalStateException.class);
        assertThat(authorization.get()).isNull();
    }

    @Test void classifiesProviderFailuresWithoutRetryingInsideClient() {
        var client = new CatalogTmdbClient(baseUrl, "test-token");
        status.set(429);
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isTrue());
        status.set(401);
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isFalse());
        status.set(200);
        response.set("{}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isFalse());
        response.set("not-json");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> assertThat(failure.transientFailure()).isFalse());
    }

    @Test void slowBodyCannotHoldWorkerPastResponseTimeout() throws Exception {
        server.createContext("/3/movie/12", exchange -> {
            exchange.sendResponseHeaders(200, 0);
            try (var stream = exchange.getResponseBody()) {
                stream.write("{\"id\":12,".getBytes(StandardCharsets.UTF_8));
                stream.flush();
                Thread.sleep(800);
                stream.write("\"title\":\"Late\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}".getBytes(StandardCharsets.UTF_8));
            } catch (java.io.IOException ignored) { /* client timed out and closed its stream */ }
            catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
        });
        CatalogTmdbClient client = new CatalogTmdbClient(baseUrl, "test-token", Duration.ofMillis(200));
        assertThatThrownBy(() -> client.fetch(12)).isInstanceOf(java.net.http.HttpTimeoutException.class);
    }

    @Test void rejectsNonIntegralMovieIds() {
        CatalogTmdbClient client = new CatalogTmdbClient(baseUrl, "test-token");
        response.set("{\"id\":\"11\",\"title\":\"Wrong type\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
        response.set("{\"id\":11.5,\"title\":\"Fractional\",\"overview\":\"Text\",\"release_date\":\"2014-11-05\"}");
        assertThatThrownBy(() -> client.fetch(11)).isInstanceOf(Exception.class);
    }

    @Test void oversizedRateLimitBodyRetainsTransientStatusAndRetryGuidance() {
        status.set(429);
        retryAfter.set("60");
        response.set("x".repeat(140_000));
        assertThatThrownBy(() -> new CatalogTmdbClient(baseUrl,"test-token").fetch(11))
                .isInstanceOfSatisfying(CatalogTmdbFailure.class,failure -> {
                    assertThat(failure.transientFailure()).isTrue();
                    assertThat(failure.retryAfter()).isEqualTo(Duration.ofSeconds(60));
                });
    }
}
